import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

vi.mock("@workspace/db", () => ({ db: { select: vi.fn(), transaction: vi.fn() } }));
vi.mock("@workspace/db/schema", () => ({
  drugs: "drugs",
  drugStats: "drugStats",
  drugSections: "drugSections",
  drugQuick: "drugQuick",
}));

const ORIGINAL_ENV = { ...process.env };

async function loadAppWithEnv(env: NodeJS.ProcessEnv) {
  vi.resetModules();
  process.env = { ...ORIGINAL_ENV, ...env };
  const mod = await import("../app.js");
  return mod.default;
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.resetModules();
});

describe("CORS origin configuration", () => {
  it("allows explicit hosted origins from ALLOWED_ORIGINS", async () => {
    const app = await loadAppWithEnv({
      NODE_ENV: "production",
      ADMIN_API_KEY: "test-secret",
      ALLOWED_ORIGINS: "https://api-server.up.railway.app, https://guide.example.com",
    });

    const res = await request(app)
      .get("/api/healthz")
      .set("Origin", "https://api-server.up.railway.app");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("https://api-server.up.railway.app");
  }, 10_000);

  it("keeps Replit domain origin support", async () => {
    const app = await loadAppWithEnv({
      NODE_ENV: "production",
      ADMIN_API_KEY: "test-secret",
      REPLIT_DOMAINS: "clinical-guide.example.replit.app",
    });

    const res = await request(app)
      .get("/api/healthz")
      .set("Origin", "https://clinical-guide.example.replit.app");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("https://clinical-guide.example.replit.app");
  });

  it("rejects unknown production origins", async () => {
    const app = await loadAppWithEnv({
      NODE_ENV: "production",
      ADMIN_API_KEY: "test-secret",
      ALLOWED_ORIGINS: "https://guide.example.com",
    });

    const res = await request(app)
      .get("/api/healthz")
      .set("Origin", "https://unknown.example.com");

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("uses the guarded local app port instead of common frontend defaults", async () => {
    const app = await loadAppWithEnv({
      NODE_ENV: "development",
      ADMIN_API_KEY: "test-secret",
    });

    const allowed = await request(app)
      .get("/api/healthz")
      .set("Origin", "http://127.0.0.1:8081");

    expect(allowed.status).toBe(200);
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:8081");

    const rejected = await request(app)
      .get("/api/healthz")
      .set("Origin", "http://localhost:5173");

    expect(rejected.status).toBeGreaterThanOrEqual(400);
    expect(rejected.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
