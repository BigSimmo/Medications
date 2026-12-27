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
const APP_IMPORT_TIMEOUT_MS = Number(process.env["API_TEST_APP_IMPORT_TIMEOUT_MS"] ?? 60_000);

beforeAll(async () => {
  process.env["ADMIN_API_KEY"] = "test-secret";
  const mod = await import("../app.js");
  app = mod.default;
}, APP_IMPORT_TIMEOUT_MS);

describe("GET /api/converter-quickref — converter quick reference page", () => {
  it("serves an HTML page", async () => {
    const res = await request(app).get("/api/converter-quickref");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toContain('rel="apple-touch-icon" href="/api/static/app-icon-192.png"');
    const icon = await request(app).get("/api/static/app-icon-192.png");
    expect(icon.status).toBe(200);
    expect(icon.headers["content-type"]).toMatch(/^image\/png/);
  });

  it("includes the rendered converter content (intent phrases, output shape, mapping audit)", async () => {
    const res = await request(app).get("/api/converter-quickref");
    expect(res.text).toContain("Drug-Data Converter");
    // Intent-phrase section content
    expect(res.text).toContain("convert this for the drug guide");
    // Output JSON shape — section codes
    expect(res.text).toMatch(/sections/i);
    // Mapping-audit shape mention
    expect(res.text).toMatch(/mapping audit|mapping-audit/i);
  });

  it("renders markdown into actual HTML (headings, code blocks)", async () => {
    const res = await request(app).get("/api/converter-quickref");
    expect(res.text).toMatch(/<h1[^>]*>/);
    expect(res.text).toMatch(/<h2[^>]*>/);
    expect(res.text).toMatch(/<pre[^>]*><code/);
  });

  it("includes a Print button and a Back-to-guide link, with print wired via an external CSP-safe script", async () => {
    const res = await request(app).get("/api/converter-quickref");
    expect(res.text).toContain('id="qrPrintBtn"');
    expect(res.text).toContain('src="/api/static/converter-quickref.js"');
    // No inline event handlers — they would be blocked by the global Helmet CSP.
    expect(res.text).not.toMatch(/onclick=/i);
    expect(res.text).toMatch(/href="\/api\/"/);
  });

  it("links an external CSP-safe stylesheet (no inline <style>) that carries the print rules", async () => {
    const res = await request(app).get("/api/converter-quickref");
    // The styles must be external: the global Helmet CSP is `style-src 'self'`
    // (no 'unsafe-inline'), so an inline <style> block is blocked by the browser
    // and the page renders unstyled. Guard against regressing to inline styles.
    expect(res.text).toMatch(/<link rel="stylesheet" href="\/api\/static\/converter-quickref\.css/);
    expect(res.text).not.toMatch(/<style[\s>]/i);
    // The print stylesheet now lives in the served CSS file.
    const css = await request(app).get("/api/static/converter-quickref.css");
    expect(css.status).toBe(200);
    expect(css.headers["content-type"]).toMatch(/css/);
    expect(css.text).toMatch(/@media print/);
    expect(css.text).toMatch(/@page/);
  });

  it("uses the main app mobile viewport pattern and no remote font calls", async () => {
    const res = await request(app).get("/api/converter-quickref");
    expect(res.text).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">',
    );
    expect(res.text).not.toContain("fonts.googleapis.com");
    expect(res.text).not.toContain("fonts.gstatic.com");
    expect(res.headers["content-security-policy"]).not.toContain("fonts.googleapis.com");
    expect(res.headers["content-security-policy"]).not.toContain("fonts.gstatic.com");
  });
});

describe("Clinical Drug Guide HTML shell — How-to-add-a-drug palette link", () => {
  it("the SPA shell exposes the converter-quickref link in the palette empty state", async () => {
    const res = await request(app).get("/api/");
    expect(res.text).toContain('class="empty-state-add-link"');
    expect(res.text).toContain('href="/api/converter-quickref"');
    expect(res.text).toContain('target="_blank"');
    expect(res.text).not.toContain('id="howToAddDrugBtn"');
  });
});
