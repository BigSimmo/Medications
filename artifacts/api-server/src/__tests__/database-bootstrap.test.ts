import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ─── Hoisted mocks ────────────────────────────────────────────────────────────

const mockClientQuery = vi.hoisted(() => vi.fn());
const mockClientRelease = vi.hoisted(() => vi.fn());
const mockPoolConnect = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    query: mockClientQuery,
    release: mockClientRelease,
  }),
);

const mockDbTransaction = vi.hoisted(() => vi.fn());

vi.mock("@workspace/db", () => ({
  pool: { connect: mockPoolConnect },
  db: { transaction: mockDbTransaction },
}));

vi.mock("@workspace/db/schema", () => ({
  drugs: {},
  drugStats: {},
  drugSections: {},
  drugQuick: {},
  schemaStatements: ["CREATE TABLE test (id int);", "CREATE INDEX idx_test_id ON test(id);"],
}));

// drug-schema is dynamically imported inside readSnapshot; mock it here.
vi.mock("../drug-schema.js", () => ({
  drugCreateSchema: {
    safeParse: vi.fn().mockReturnValue({ success: true }),
  },
}));

// node:fs — control snapshot presence without real files.
const mockExistsSync = vi.hoisted(() => vi.fn().mockReturnValue(false));
const mockReadFileSync = vi.hoisted(() => vi.fn().mockReturnValue("[]"));

vi.mock("node:fs", () => ({
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function loadModule() {
  // Re-import fresh each test so module-level state doesn't bleed between cases.
  const mod = await import("../lib/database-bootstrap.js?t=" + Date.now());
  return mod;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("prepareDatabaseForRuntime", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();

    // Default: client query resolves successfully (advisory lock, schema DDL, count).
    mockClientQuery.mockResolvedValue({ rows: [{ count: "1" }] });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("is a no-op when DATABASE_URL is absent", async () => {
    delete process.env["DATABASE_URL"];

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it("is a no-op when DATABASE_URL is blank whitespace", async () => {
    process.env["DATABASE_URL"] = "   ";

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it("is a no-op when AUTO_ENSURE_DB_SCHEMA is disabled", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    process.env["AUTO_ENSURE_DB_SCHEMA"] = "false";

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it("acquires a dedicated client and releases it after success", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    // Suppress seeding by reporting existing rows.
    mockClientQuery.mockResolvedValue({ rows: [{ count: "5" }] });

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).toHaveBeenCalledOnce();
    expect(mockClientRelease).toHaveBeenCalledOnce();
  });

  it("acquires an advisory lock on the dedicated client and unlocks in the finally block", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    mockClientQuery.mockResolvedValue({ rows: [{ count: "5" }] });

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    const calls = mockClientQuery.mock.calls.map((c) => c[0] as string);
    const lockCall = calls.find((sql) => sql.includes("pg_advisory_lock"));
    const unlockCall = calls.find((sql) => sql.includes("pg_advisory_unlock"));

    expect(lockCall).toBeDefined();
    expect(unlockCall).toBeDefined();

    // Lock must come before unlock.
    expect(calls.indexOf(lockCall!)).toBeLessThan(calls.indexOf(unlockCall!));
  });

  it("runs schema DDL statements via the dedicated client", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    mockClientQuery.mockResolvedValue({ rows: [{ count: "5" }] });

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    const ddlCalls = mockClientQuery.mock.calls.filter((c) =>
      /CREATE TABLE|CREATE INDEX|ALTER TABLE/i.test(c[0] as string),
    );
    expect(ddlCalls.length).toBeGreaterThan(0);
  });

  it("skips seeding when the drugs table is non-empty", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    mockClientQuery.mockResolvedValue({ rows: [{ count: "42" }] });

    const { prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    // Transaction (seeding) must NOT have been called.
    expect(mockDbTransaction).not.toHaveBeenCalled();
  });

  it("releases the client even when schema DDL throws", async () => {
    process.env["DATABASE_URL"] = "postgres://test";

    mockClientQuery
      .mockResolvedValueOnce({}) // advisory lock
      .mockRejectedValueOnce(new Error("DDL error")); // first schema statement

    const { prepareDatabaseForRuntime } = await loadModule();
    await expect(prepareDatabaseForRuntime()).rejects.toThrow("DDL error");

    expect(mockClientRelease).toHaveBeenCalledOnce();
  });

  it("releases the client and re-throws when pool.connect fails", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    mockPoolConnect.mockRejectedValueOnce(new Error("connect failed"));

    const { prepareDatabaseForRuntime } = await loadModule();
    await expect(prepareDatabaseForRuntime()).rejects.toThrow("connect failed");

    // No client was obtained, so release is never called.
    expect(mockClientRelease).not.toHaveBeenCalled();
  });
});
