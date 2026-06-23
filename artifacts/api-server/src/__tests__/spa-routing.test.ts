import { describe, it, expect, beforeAll, vi } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.mock("@workspace/db", () => ({ db: { select: vi.fn(), transaction: vi.fn() } }));
vi.mock("@workspace/db/schema", () => ({
  drugs: "drugs",
  drugStats: "drugStats",
  drugSections: "drugSections",
  drugQuick: "drugQuick",
}));

let app: Awaited<typeof import("../app.js")>["default"];
const APP_IMPORT_TIMEOUT_MS = Number(process.env["API_TEST_APP_IMPORT_TIMEOUT_MS"] ?? 60_000);
const SPA_SHELL_TIMEOUT_MS = 15_000;
const API_SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function expectedStaticAssetVersion(assetName: string): string {
  const assetPath = path.join(API_SERVER_ROOT, "static", assetName);
  return createHash("sha256").update(readFileSync(assetPath)).digest("hex").slice(0, 12);
}

beforeAll(async () => {
  process.env["ADMIN_API_KEY"] = "test-secret";
  const mod = await import("../app.js");
  app = mod.default;
}, APP_IMPORT_TIMEOUT_MS);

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
  }, SPA_SHELL_TIMEOUT_MS);

  it("GET /api (no trailing slash) serves the SPA HTML shell", async () => {
    const res = await request(app).get("/api");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toContain("Clinical Drug Guide");
  }, SPA_SHELL_TIMEOUT_MS);

  it("GET / (dev-only direct hit) still serves the SPA HTML shell", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
  }, SPA_SHELL_TIMEOUT_MS);

  it("serves the SPA shell with a CSP that does not allow inline styles", async () => {
    const res = await request(app).get("/api/");
    const csp = res.headers["content-security-policy"];

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
  }, SPA_SHELL_TIMEOUT_MS);

  it("GET /api/does-not-exist still returns a JSON 404 for unknown API routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.body).toEqual({ error: "Not found" });
  });

  it("serves the frontend stylesheet and script from the declared asset routes", async () => {
    const html = await request(app).get("/api/");
    const assetUrls = [...html.text.matchAll(/\b(?:href|src)="([^"]*\/api\/static\/[^"]+)"/g)].map(
      ([, url]) => url.replace(/\?.*$/, ""),
    );

    expect(assetUrls).toContain("/api/static/drug-guide.css");
    expect(assetUrls).toContain("/api/static/drug-guide-core.js");
    expect(assetUrls).toContain("/api/static/drug-guide-provenance.js");
    expect(assetUrls).toContain("/api/static/drug-guide.js");

    for (const assetUrl of assetUrls) {
      const res = await request(app).get(assetUrl);
      expect(res.status, assetUrl).toBe(200);
      if (typeof res.text === "string") {
        expect(res.text.length, assetUrl).toBeGreaterThan(100);
      } else {
        expect(Buffer.isBuffer(res.body), assetUrl).toBe(true);
        expect(res.body.length, assetUrl).toBeGreaterThan(0);
      }
    }
  });

  it("cache-busts mutable SPA CSS and JS with content hashes while keeping immutable asset caching", async () => {
    const html = await request(app).get("/api/");
    expect(html.status).toBe(200);
    expect(html.headers["cache-control"]).toContain("no-cache");

    const assetUrls = [...html.text.matchAll(/\b(?:href|src)="([^"]*\/api\/static\/(?:theme-init\.js|drug-guide\.css|drug-guide-core\.js|drug-guide-provenance\.js|drug-guide\.js)[^"]*)"/g)].map(
      ([, url]) => url,
    );

    expect(assetUrls).toEqual([
      `/api/static/theme-init.js?v=${expectedStaticAssetVersion("theme-init.js")}`,
      `/api/static/drug-guide.css?v=${expectedStaticAssetVersion("drug-guide.css")}`,
      `/api/static/drug-guide-core.js?v=${expectedStaticAssetVersion("drug-guide-core.js")}`,
      `/api/static/drug-guide-provenance.js?v=${expectedStaticAssetVersion("drug-guide-provenance.js")}`,
      `/api/static/drug-guide.js?v=${expectedStaticAssetVersion("drug-guide.js")}`,
    ]);

    for (const assetUrl of assetUrls) {
      const res = await request(app).get(assetUrl);
      expect(res.status, assetUrl).toBe(200);
      expect(res.headers["cache-control"], assetUrl).toContain("max-age=31536000");
      expect(res.headers["cache-control"], assetUrl).toContain("immutable");
    }
  });

  it("keeps print CSS tied to current SPA chrome and content classes", async () => {
    const res = await request(app).get("/api/static/drug-guide.css");
    expect(res.status).toBe(200);
    const css = res.text;

    expect(css).toContain("@media print");
    expect(css).toContain("overflow: visible !important");
    expect(css).toContain("#palette");
    expect(css).toContain("#patientPanel");
    expect(css).toContain(".ind-show-more-btn");
    expect(css).toContain(".sec-grid");
    expect(css).toContain(".sec-cell-value");

    expect(css).not.toContain(".palette-overlay");
    expect(css).not.toContain(".patient-overlay");
    expect(css).not.toContain(".quick-grid");
    expect(css).not.toContain(".quick-value");
    expect(css).not.toContain(".quick-card-grid");
    expect(css).not.toContain(".quick-card-row-value");
  });

  it("keeps the SPA shell structural references internally consistent", async () => {
    const res = await request(app).get("/api/");
    const html = res.text;
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));

    expect(ids.size).toBeGreaterThan(20);
    expect(ids).toContain("content");
    expect(ids).toContain("palette");
    expect(ids).toContain("patientPanel");
    expect(ids).toContain("compareView");

    const controlledIds = [...html.matchAll(/\saria-controls="([^"]+)"/g)].map(([, id]) => id);
    for (const id of controlledIds) {
      expect(ids.has(id), `aria-controls="${id}" points to a real element`).toBe(true);
    }

    const labelTargets = [...html.matchAll(/\sfor="([^"]+)"/g)].map(([, id]) => id);
    for (const id of labelTargets) {
      expect(ids.has(id), `label for="${id}" points to a real input`).toBe(true);
    }

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('class="app-state app-state--loading"');
  });
});

describe("API v1 versioned routes", () => {
  it("GET /api/v1/healthz returns 200 with the same shape as /api/healthz", async () => {
    const v0 = await request(app).get("/api/healthz");
    const v1 = await request(app).get("/api/v1/healthz");
    expect(v1.status).toBe(200);
    expect(v1.headers["content-type"]).toMatch(/json/);
    expect(v1.body).toEqual(v0.body);
  });

  it("GET /api/v1/drugs returns the same response as /api/drugs", async () => {
    const v0 = await request(app).get("/api/drugs");
    const v1 = await request(app).get("/api/v1/drugs");
    expect(v1.status).toBe(v0.status);
    expect(v1.headers["content-type"]).toMatch(/json/);
  });

  it("GET /api/v1/does-not-exist returns JSON 404", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.body).toEqual({ error: "Not found" });
  });
});
