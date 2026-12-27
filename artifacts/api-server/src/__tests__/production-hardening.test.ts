import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mockGetDatabaseBootstrapStatus = vi.hoisted(() => vi.fn());
const mockIsDatabaseBootstrapReadyForRequests = vi.hoisted(() => vi.fn());
const mockPoolQuery = vi.hoisted(() => vi.fn());

vi.mock("../lib/database-bootstrap.js", () => ({
  getDatabaseBootstrapStatus: mockGetDatabaseBootstrapStatus,
  isDatabaseBootstrapReadyForRequests: mockIsDatabaseBootstrapReadyForRequests,
}));

vi.mock("@workspace/db", () => ({
  pool: { query: mockPoolQuery },
}));

type BootstrapStatus = {
  status: "not-required" | "pending" | "retrying" | "ready" | "failed";
  required: boolean;
  attempts: number;
  maxAttempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  completedAt: string | null;
  lastError: string | null;
};

const readyStatus: BootstrapStatus = {
  status: "ready",
  required: true,
  attempts: 1,
  maxAttempts: 12,
  lastAttemptAt: "2026-06-23T00:00:00.000Z",
  nextRetryAt: null,
  completedAt: "2026-06-23T00:00:01.000Z",
  lastError: null,
};

function bootstrapStatus(overrides: Partial<BootstrapStatus>): BootstrapStatus {
  return {
    ...readyStatus,
    ...overrides,
  };
}

async function loadApp() {
  vi.resetModules();
  const mod = await import("../app.js");
  return mod.default;
}

describe("production hardening HTTP behavior", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, ADMIN_API_KEY: "test-secret" };
    mockGetDatabaseBootstrapStatus.mockReset();
    mockIsDatabaseBootstrapReadyForRequests.mockReset();
    mockPoolQuery.mockReset();

    mockGetDatabaseBootstrapStatus.mockReturnValue(readyStatus);
    mockIsDatabaseBootstrapReadyForRequests.mockReturnValue(true);
    mockPoolQuery.mockResolvedValue({ rows: [{ ok: 1 }] });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it.each([true, false])("reports admin key configuration consistently when enabled is %s", async (enabled) => {
    if (!enabled) delete process.env.ADMIN_API_KEY;
    const app = await loadApp();
    const res = await request(app).get("/api/readyz");
    const state = enabled ? "configured" : "not-configured";
    expect(res.body.checks).toMatchObject({ writeEnabled: enabled, adminApiKey: state, source: state });
    expect(res.text).not.toContain("test-secret");
  });

  it.each(["pending", "retrying", "failed"] as const)(
    "returns 503 from readyz while bootstrap is %s",
    async (state) => {
      mockGetDatabaseBootstrapStatus.mockReturnValue(
        bootstrapStatus({
          status: state,
          attempts: state === "pending" ? 1 : 2,
          nextRetryAt: state === "retrying" ? "2026-06-23T00:00:03.000Z" : null,
          completedAt: null,
          lastError: state === "failed" ? "Database bootstrap attempt failed." : null,
        }),
      );

      const app = await loadApp();
      const res = await request(app).get("/api/readyz");

      expect(res.status).toBe(503);
      expect(res.body.status).toBe("degraded");
      expect(res.body.checks.reason).toBe("Database bootstrap is not ready");
      expect(res.body.checks.bootstrap.status).toBe(state);
      expect(mockPoolQuery).not.toHaveBeenCalled();
    },
  );

  it("returns 200 from readyz when bootstrap is ready and the database ping succeeds", async () => {
    mockGetDatabaseBootstrapStatus.mockReturnValue(readyStatus);

    const app = await loadApp();
    const res = await request(app).get("/api/readyz");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ready");
    expect(res.body.checks.bootstrap.status).toBe("ready");
    expect(res.body.checks.database.status).toBe("up");
    // Every catalogue table must hold rows, so a wiped details table is never reported as ready.
    const sql = String(mockPoolQuery.mock.calls[0]?.[0]);
    for (const table of ["drugs", "drug_stats", "drug_sections", "drug_quick"]) {
      expect(sql).toMatch(new RegExp(`(?<!NOT )EXISTS \\(SELECT [a-z_0-9]+ FROM public\\.${table}\\)`));
    }
  });

  it("reports degraded readiness if catalogue data is missing after bootstrap", async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(await loadApp()).get("/api/readyz");
    expect(res.status).toBe(503);
    expect(res.body.checks.database.status).toBe("degraded");
  });

  it("reports a missing schema without revealing internal query details", async () => {
    mockPoolQuery.mockRejectedValueOnce(new Error("private schema diagnostic"));
    const res = await request(await loadApp()).get("/api/readyz");
    expect(res.status).toBe(503);
    expect(res.text).not.toContain("private schema diagnostic");
  });

  it("returns 200 from readyz when bootstrap is disabled and the database ping succeeds", async () => {
    mockGetDatabaseBootstrapStatus.mockReturnValue(
      bootstrapStatus({
        status: "not-required",
        required: false,
        attempts: 0,
        completedAt: null,
      }),
    );

    const app = await loadApp();
    const res = await request(app).get("/api/readyz");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ready");
    expect(res.body.checks.bootstrap.status).toBe("not-required");
    expect(res.body.checks.database.status).toBe("up");
  });

  it("returns 503 from drug routes while required database bootstrap is not ready", async () => {
    mockGetDatabaseBootstrapStatus.mockReturnValue(
      bootstrapStatus({
        status: "retrying",
        attempts: 2,
        completedAt: null,
      }),
    );
    mockIsDatabaseBootstrapReadyForRequests.mockReturnValue(false);

    const app = await loadApp();
    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Drug database service is starting" });
  });

  it("returns a stable unavailable message from drug routes after bootstrap fails", async () => {
    mockGetDatabaseBootstrapStatus.mockReturnValue(
      bootstrapStatus({
        status: "failed",
        attempts: 12,
        completedAt: null,
        lastError: "Database bootstrap attempt failed.",
      }),
    );
    mockIsDatabaseBootstrapReadyForRequests.mockReturnValue(false);

    const app = await loadApp();
    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Drug database service is unavailable" });
  });

  it("requires an admin bearer token for metrics in production", async () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "production",
      ADMIN_API_KEY: "test-secret",
    };

    const app = await loadApp();

    const missing = await request(app).get("/api/metrics");
    expect(missing.status).toBe(401);

    const authorized = await request(app)
      .get("/api/metrics")
      .set("Authorization", "Bearer test-secret");
    expect(authorized.status).toBe(200);
    expect(authorized.body.adminApiKeyConfigured).toBe(true);
  });

  it("allows unauthenticated metrics in production only when PUBLIC_METRICS is enabled", async () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "production",
      ADMIN_API_KEY: "test-secret",
      PUBLIC_METRICS: "1",
    };

    const app = await loadApp();
    const res = await request(app).get("/api/metrics");

    expect(res.status).toBe(200);
  });
});
