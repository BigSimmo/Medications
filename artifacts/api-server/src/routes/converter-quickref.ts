import { Router, type IRouter } from "express";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

// Escape raw HTML blocks rather than passing them through so that any
// future script or tag injected into the bundled markdown file is inert.
const safeMarked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) {
      return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    },
  },
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve the markdown file robustly across runtime layouts:
// - production bundle: this module lives in `dist/`, MD file is at `dist/../`
// - vitest (source): this module lives in `src/routes/`, MD file is at `src/routes/../../`
function resolveQuickrefPath(): string {
  const candidates = [
    path.join(__dirname, "..", "drug-data-converter-quickref.md"),
    path.join(__dirname, "..", "..", "drug-data-converter-quickref.md"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0]!;
}

// Content-hash a static asset so the long-lived cache is busted on deploy.
// The stylesheet is served from /api/static (same origin) which satisfies the
// strict CSP (style-src 'self') — inlining it in a <style> block was blocked.
function staticAssetVersion(assetName: string): string {
  // Mirror app.ts `resolveStaticDir`: the served static dir is `<bundle>/static`
  // in production (dist/static) and `../static` from source. Check the bundled
  // location first so the hash matches the file the browser actually fetches —
  // otherwise it falls back to "1" in a dist-only deploy and never busts cache.
  const candidates = [
    path.join(__dirname, "static", assetName),
    path.join(__dirname, "..", "static", assetName),
    path.join(__dirname, "..", "..", "static", assetName),
  ];
  for (const c of candidates) {
    if (existsSync(c)) {
      return createHash("sha256").update(readFileSync(c)).digest("hex").slice(0, 12);
    }
  }
  return "1";
}

function buildHtml(): string {
  const md = readFileSync(resolveQuickrefPath(), "utf-8");
  const body = safeMarked.parse(md, { async: false }) as string;
  const cssHref = `/api/static/converter-quickref.css?v=${staticAssetVersion("converter-quickref.css")}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#f8fbff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#070b12" media="(prefers-color-scheme: dark)">
<meta name="description" content="One-page quick reference for the Clinical Drug Guide universal converter.">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Clinical Drug Guide">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>How to add a drug — Clinical Drug Guide</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%230f172a'/%3E%3Cpath d='M12 6v12M6 12h12' stroke='%2360a5fa' stroke-width='2.5' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="manifest" href="/api/static/manifest.webmanifest">
<link rel="apple-touch-icon" href="/api/static/app-icon.svg">
<link rel="stylesheet" href="${cssHref}">
</head>
<body>
<header class="qr-topbar">
  <span class="qr-wordmark">Clinical Drug Guide — How to add a drug</span>
  <span class="qr-actions">
    <button type="button" id="qrPrintBtn" class="qr-print">Print</button>
    <a href="/api/">Back to guide</a>
  </span>
</header>
<main class="qr">
${body}
</main>
<script src="/api/static/converter-quickref.js"></script>
</body>
</html>`;
}

// Cache the rendered HTML in memory — the markdown file is bundled with the
// build and never changes at runtime, so we render once at module load.
const RENDERED_HTML = buildHtml();

const router: IRouter = Router();

router.get("/converter-quickref", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.send(RENDERED_HTML);
});

export default router;
