import { describe, it, expect, beforeAll, vi } from "vitest";
import request from "supertest";

vi.mock("@workspace/db", () => ({ db: { select: vi.fn(), transaction: vi.fn() } }));
vi.mock("@workspace/db/schema", () => ({
  drugs: "drugs",
  drugStats: "drugStats",
  drugSections: "drugSections",
  drugQuick: "drugQuick",
}));

let app: Awaited<typeof import("../app.js")>["default"];

beforeAll(async () => {
  process.env["ADMIN_API_KEY"] = "test-secret";
  const mod = await import("../app.js");
  app = mod.default;
});

describe("SPA shell routing under the /api base path", () => {
  // The artifact is mounted at `/api` by the Replit shared proxy
  // (artifact.toml `paths = ["/api"]`), so visitors to the artifact
  // preview land at `/api/`.  That URL must serve the Clinical Drug
  // Guide HTML shell — not a JSON 404.
  it("GET /api/ serves the SPA HTML shell", async () => {
    const res = await request(app).get("/api/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toContain("Clinical Drug Guide");
  });

  it("GET /api (no trailing slash) serves the SPA HTML shell", async () => {
    const res = await request(app).get("/api");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toContain("Clinical Drug Guide");
  });

  it("GET / (dev-only direct hit) still serves the SPA HTML shell", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
  });

  it("GET /api/does-not-exist still returns a JSON 404 for unknown API routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.body).toEqual({ error: "Not found" });
  });
});
