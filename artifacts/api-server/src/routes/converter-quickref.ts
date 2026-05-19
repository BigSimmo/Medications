import { Router, type IRouter } from "express";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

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

function buildHtml(): string {
  const md = readFileSync(resolveQuickrefPath(), "utf-8");
  marked.setOptions({ gfm: true, breaks: false });
  const body = marked.parse(md, { async: false }) as string;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#0f172a">
<meta name="description" content="One-page quick reference for the Clinical Drug Guide universal converter.">
<title>How to add a drug — Clinical Drug Guide</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%230f172a'/%3E%3Cpath d='M12 6v12M6 12h12' stroke='%2360a5fa' stroke-width='2.5' stroke-linecap='round'/%3E%3C/svg%3E">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=Geist+Mono:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  :root {
    --ink: #0f172a; --ink-soft: #1e293b; --muted: #64748b;
    --rule: #e2e8f0; --rule-soft: #f1f5f9; --bg: #ffffff;
    --accent: #2563eb; --code-bg: #f8fafc; --code-ink: #0f172a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--ink); }
  body {
    font-family: 'Inter', system-ui, sans-serif;
    font-size: 0.92rem; line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .qr-topbar {
    display: flex; align-items: center; justify-content: space-between; gap: 1rem;
    padding: 0.65rem 1.25rem; background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
    color: #fff; box-shadow: 0 1px 0 rgba(255,255,255,0.06), 0 4px 16px rgba(0,0,0,0.35);
    position: sticky; top: 0; z-index: 10;
  }
  .qr-topbar a {
    color: #cbd5e1; text-decoration: none; font-size: 0.82rem; font-weight: 500;
    padding: 0.35rem 0.7rem; border: 1px solid rgba(255,255,255,0.15);
    border-radius: 7px; background: rgba(255,255,255,0.06);
  }
  .qr-topbar a:hover { background: rgba(255,255,255,0.14); border-color: rgba(255,255,255,0.25); color: #fff; }
  .qr-topbar .qr-wordmark {
    font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 700; font-size: 0.95rem;
    letter-spacing: -0.02em;
  }
  .qr-topbar .qr-print {
    background: #2563eb; color: #fff; border-color: #2563eb;
    cursor: pointer; font: inherit;
  }
  .qr-topbar .qr-print:hover { background: #1d4ed8; border-color: #1d4ed8; }
  main.qr {
    max-width: 880px; margin: 0 auto; padding: 1.5rem 1.5rem 3rem;
  }
  .qr-toc {
    position: sticky; top: 52px; z-index: 5;
    max-width: 880px; margin: 0 auto; padding: 0.55rem 1.5rem;
    background: rgba(255,255,255,0.92); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--rule);
  }
  .qr-toc-title {
    font-family: 'Geist Mono', ui-monospace, monospace; font-size: 0.62rem; font-weight: 700;
    letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); margin-bottom: 0.35rem;
  }
  .qr-toc-list { display: flex; gap: 0.35rem; overflow-x: auto; scrollbar-width: none; }
  .qr-toc-list::-webkit-scrollbar { display: none; }
  .qr-toc-list a {
    flex: 0 0 auto; color: var(--ink-soft); text-decoration: none; font-size: 0.78rem; font-weight: 600;
    border: 1px solid var(--rule); border-radius: 999px; padding: 0.26rem 0.65rem; background: var(--rule-soft);
  }
  .qr-toc-list a:hover { color: var(--accent); border-color: rgba(37,99,235,0.28); text-decoration: none; }
  main.qr h1 {
    font-family: 'Plus Jakarta Sans', sans-serif; font-size: 1.55rem; font-weight: 800;
    letter-spacing: -0.02em; margin: 0.25rem 0 1rem; color: var(--ink);
  }
  main.qr h2 {
    font-family: 'Plus Jakarta Sans', sans-serif; font-size: 1.05rem; font-weight: 700;
    letter-spacing: -0.01em; margin: 1.4rem 0 0.5rem; color: var(--ink);
    padding-bottom: 0.25rem; border-bottom: 1px solid var(--rule);
  }
  main.qr h3 {
    font-family: 'Plus Jakarta Sans', sans-serif; font-size: 0.95rem; font-weight: 700;
    margin: 0.9rem 0 0.35rem; color: var(--ink-soft);
  }
  main.qr p { margin: 0.4rem 0; }
  main.qr ul, main.qr ol { margin: 0.35rem 0 0.6rem; padding-left: 1.4rem; }
  main.qr li { margin: 0.15rem 0; }
  main.qr blockquote {
    margin: 0.6rem 0; padding: 0.55rem 0.85rem; border-left: 3px solid var(--accent);
    background: var(--rule-soft); color: var(--ink-soft); border-radius: 0 6px 6px 0;
    font-size: 0.88rem;
  }
  main.qr blockquote p { margin: 0.15rem 0; }
  main.qr code {
    font-family: 'Geist Mono', ui-monospace, monospace; font-size: 0.82em;
    background: var(--code-bg); color: var(--code-ink);
    padding: 0.08em 0.35em; border-radius: 4px; border: 1px solid var(--rule);
  }
  main.qr pre {
    position: relative;
    background: var(--code-bg); color: var(--code-ink);
    padding: 0.65rem 0.85rem; border-radius: 7px; border: 1px solid var(--rule);
    overflow-x: auto; font-size: 0.78rem; line-height: 1.45;
    margin: 0.5rem 0 0.8rem;
  }
  .qr-copy {
    position: absolute; top: 0.4rem; right: 0.45rem;
    border: 1px solid var(--rule); border-radius: 6px; background: #fff; color: var(--ink-soft);
    font-family: 'Inter', system-ui, sans-serif; font-size: 0.72rem; font-weight: 700;
    padding: 0.18rem 0.5rem; cursor: pointer;
  }
  .qr-copy:hover { border-color: rgba(37,99,235,0.35); color: var(--accent); }
  main.qr pre code { background: transparent; border: none; padding: 0; font-size: 1em; }
  main.qr hr { border: 0; border-top: 1px solid var(--rule); margin: 1.2rem 0; }
  main.qr a { color: var(--accent); text-decoration: none; }
  main.qr a:hover { text-decoration: underline; }
  main.qr table { border-collapse: collapse; margin: 0.5rem 0 0.8rem; font-size: 0.85rem; width: 100%; }
  main.qr th, main.qr td { border: 1px solid var(--rule); padding: 0.35rem 0.55rem; text-align: left; vertical-align: top; }
  main.qr th { background: var(--rule-soft); font-weight: 700; }

  @media (max-width: 600px) {
    main.qr { padding: 1rem 1rem 2rem; }
    main.qr h1 { font-size: 1.3rem; }
    main.qr pre { font-size: 0.72rem; }
    .qr-toc { top: 47px; padding: 0.5rem 1rem; }
    .qr-topbar { padding: 0.55rem 0.85rem; }
    .qr-topbar .qr-wordmark { font-size: 0.85rem; }
  }

  /* Print: fit on one page where possible, hide topbar, tighten spacing */
  @media print {
    @page { size: A4; margin: 12mm; }
    .qr-topbar { display: none !important; }
    .qr-toc, .qr-copy { display: none !important; }
    html, body { background: #fff !important; color: #000 !important; }
    main.qr { max-width: none; margin: 0; padding: 0; font-size: 9pt; line-height: 1.35; }
    main.qr h1 { font-size: 14pt; margin: 0 0 0.4rem; }
    main.qr h2 { font-size: 11pt; margin: 0.55rem 0 0.25rem; padding-bottom: 0.15rem; }
    main.qr h3 { font-size: 9.5pt; margin: 0.45rem 0 0.2rem; }
    main.qr p, main.qr li { margin: 0.12rem 0; }
    main.qr ul, main.qr ol { margin: 0.2rem 0 0.35rem; padding-left: 1.05rem; }
    main.qr pre { font-size: 7.5pt; line-height: 1.25; padding: 0.35rem 0.5rem; margin: 0.25rem 0 0.4rem;
                  break-inside: avoid; page-break-inside: avoid; }
    main.qr code { font-size: 0.85em; }
    main.qr blockquote { margin: 0.25rem 0; padding: 0.25rem 0.5rem; font-size: 8.5pt;
                         break-inside: avoid; page-break-inside: avoid; }
    main.qr hr { margin: 0.45rem 0; }
    main.qr h2, main.qr h3 { break-after: avoid; page-break-after: avoid; }
    a { color: #000 !important; text-decoration: none !important; }
  }
</style>
</head>
<body>
<header class="qr-topbar">
  <span class="qr-wordmark">Clinical Drug Guide — How to add a drug</span>
  <span style="display:flex; gap:0.5rem; align-items:center;">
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
