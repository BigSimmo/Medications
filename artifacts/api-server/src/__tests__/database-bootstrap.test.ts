import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockClientQuery = vi.hoisted(() => vi.fn());
const mockClientRelease = vi.hoisted(() => vi.fn());
const mockPoolConnect = vi.hoisted(() => vi.fn());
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

vi.mock("../drug-schema.js", () => ({
  drugCreateSchema: {
    safeParse: vi.fn().mockReturnValue({ success: true }),
  },
}));

const mockExistsSync = vi.hoisted(() => vi.fn().mockReturnValue(false));
const mockReadFileSync = vi.hoisted(() => vi.fn().mockReturnValue("[]"));

vi.mock("node:fs", () => ({
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
}));

async function loadModule() {
  return import("../lib/database-bootstrap.js?t=" + Date.now());
}

describe("database runtime bootstrap", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DB_BOOTSTRAP_MAX_ATTEMPTS: "1",
      DB_BOOTSTRAP_INITIAL_DELAY_MS: "1",
      DB_BOOTSTRAP_MAX_DELAY_MS: "1",
    };

    mockClientQuery.mockReset();
    mockClientRelease.mockReset();
    mockPoolConnect.mockReset();
    mockDbTransaction.mockReset();

    mockClientQuery.mockResolvedValue({ rows: [{ count: "1" }] });
    mockPoolConnect.mockResolvedValue({
      query: mockClientQuery,
      release: mockClientRelease,
    });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("records not-required and does not connect when DATABASE_URL is absent", async () => {
    delete process.env["DATABASE_URL"];

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "not-required",
      required: false,
      attempts: 0,
    });
  });

  it("records not-required and does not connect when AUTO_ENSURE_DB_SCHEMA is disabled", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    process.env["AUTO_ENSURE_DB_SCHEMA"] = "false";

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "not-required",
      required: false,
      attempts: 0,
    });
  });

  it("acquires an advisory lock on a dedicated client and records ready on success", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    mockClientQuery.mockResolvedValue({ rows: [{ count: "5" }] });

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    const calls = mockClientQuery.mock.calls.map((c) => c[0] as string);
    const lockCall = calls.find((sql) => sql.includes("pg_advisory_lock"));
    const unlockCall = calls.find((sql) => sql.includes("pg_advisory_unlock"));

    expect(mockPoolConnect).toHaveBeenCalledOnce();
    expect(mockClientRelease).toHaveBeenCalledOnce();
    expect(lockCall).toBeDefined();
    expect(unlockCall).toBeDefined();
    expect(calls.indexOf(lockCall!)).toBeLessThan(calls.indexOf(unlockCall!));
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "ready",
      required: true,
      attempts: 1,
      lastError: null,
    });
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

    expect(mockDbTransaction).not.toHaveBeenCalled();
  });

  it("retries transient connection failures and records the eventual ready state", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    process.env["DB_BOOTSTRAP_MAX_ATTEMPTS"] = "2";

    mockPoolConnect
      .mockRejectedValueOnce(new Error("connect failed"))
      .mockResolvedValue({
        query: mockClientQuery,
        release: mockClientRelease,
      });

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await prepareDatabaseForRuntime();

    expect(mockPoolConnect).toHaveBeenCalledTimes(2);
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "ready",
      required: true,
      attempts: 2,
      lastError: null,
    });
  });

  it("records failed state and rethrows after exhausted retry attempts", async () => {
    process.env["DATABASE_URL"] = "postgres://test";
    process.env["DB_BOOTSTRAP_MAX_ATTEMPTS"] = "2";

    mockPoolConnect.mockRejectedValue(new Error("connect failed"));

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await expect(prepareDatabaseForRuntime()).rejects.toThrow("connect failed");

    expect(mockPoolConnect).toHaveBeenCalledTimes(2);
    expect(mockClientRelease).not.toHaveBeenCalled();
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "failed",
      required: true,
      attempts: 2,
      lastError: "Database bootstrap attempt failed.",
    });
  });

  it("releases the client even when schema DDL throws", async () => {
    process.env["DATABASE_URL"] = "postgres://test";

    mockClientQuery
      .mockResolvedValue({ rows: [{ count: "5" }] })
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("DDL error"));

    const { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } = await loadModule();
    await expect(prepareDatabaseForRuntime()).rejects.toThrow("DDL error");

    expect(mockClientRelease).toHaveBeenCalledOnce();
    expect(getDatabaseBootstrapStatus()).toMatchObject({
      status: "failed",
      attempts: 1,
      lastError: "Database bootstrap attempt failed.",
    });
  });
});
