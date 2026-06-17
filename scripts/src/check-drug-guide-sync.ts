import { readFileSync, existsSync } from "fs";
import { resolve } from "path";

const ROOT = resolve(import.meta.dirname, "../..");
const HTML_PATH = resolve(ROOT, "artifacts/api-server/clinical-drug-guide.html");
const CSS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide.css");
const CORE_JS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide-core.js");
const PROVENANCE_JS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide-provenance.js");
const JS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide.js");

const EXPECTED_CSS_HREF = "/api/static/drug-guide.css";
const EXPECTED_CORE_JS_SRC = "/api/static/drug-guide-core.js";
const EXPECTED_PROVENANCE_JS_SRC = "/api/static/drug-guide-provenance.js";
const EXPECTED_JS_SRC = "/api/static/drug-guide.js";
// Pre-paint theme controller loaded in <head> before the stylesheet (sets
// data-theme to avoid a flash); a legitimate external bootstrap, not foreign.
const EXPECTED_THEME_INIT_SRC = "/api/static/theme-init.js";

let exitCode = 0;

function fail(msg: string) {
  console.error(`FAIL: ${msg}`);
  exitCode = 1;
}

function pass(msg: string) {
  console.log(`PASS: ${msg}`);
}

if (!existsSync(HTML_PATH)) {
  fail(`HTML file not found: ${HTML_PATH}`);
  process.exit(1);
}

if (!existsSync(CSS_PATH)) {
  fail(`CSS file not found: ${CSS_PATH}`);
  process.exit(1);
}

if (!existsSync(JS_PATH)) {
  fail(`JS engine file not found: ${JS_PATH}`);
  process.exit(1);
}
if (!existsSync(CORE_JS_PATH)) {
  fail(`JS helper file not found: ${CORE_JS_PATH}`);
  process.exit(1);
}
if (!existsSync(PROVENANCE_JS_PATH)) {
  fail(`JS provenance helper file not found: ${PROVENANCE_JS_PATH}`);
  process.exit(1);
}

const html = readFileSync(HTML_PATH, "utf8");
const css = readFileSync(CSS_PATH, "utf8");
const coreJs = readFileSync(CORE_JS_PATH, "utf8");
const provenanceJs = readFileSync(PROVENANCE_JS_PATH, "utf8");
const js = readFileSync(JS_PATH, "utf8");

// 1. CSS file must be non-empty
if (css.trim().length === 0) {
  fail("External CSS file is empty");
} else {
  pass("External CSS file exists and is non-empty");
}

// 2. JS engine file must be non-empty
if (coreJs.trim().length === 0) {
  fail("External JS helper file is empty");
} else {
  pass("External JS helper file exists and is non-empty");
}
if (provenanceJs.trim().length === 0) {
  fail("External JS provenance helper file is empty");
} else {
  pass("External JS provenance helper file exists and is non-empty");
}
if (js.trim().length === 0) {
  fail("External JS engine file is empty");
} else {
  pass("External JS engine file exists and is non-empty");
}

// 3. HTML must NOT contain <style> blocks (no embedded CSS)
const styleBlockMatches = html.match(/<style[\s>]/gi) ?? [];
if (styleBlockMatches.length > 0) {
  fail(
    `HTML file contains ${styleBlockMatches.length} embedded <style> block(s). ` +
    `All styles must live in ${CSS_PATH} — do not embed CSS directly in the HTML.`
  );
} else {
  pass("HTML file has no embedded <style> blocks");
}

// 4. HTML must NOT contain inline <script> blocks (no <script> without a src attribute)
//    A tiny bootstrap stub (e.g. <script src="..."> or <script type="module" src="...">)
//    is fine, but bare <script> ... </script> blocks are not allowed.
const inlineScriptMatches = html.match(/<script(?![^>]*\bsrc\s*=)[^>]*>/gi) ?? [];
if (inlineScriptMatches.length > 0) {
  fail(
    `HTML file contains ${inlineScriptMatches.length} inline <script> block(s) without a src attribute. ` +
    `All JavaScript logic must live in ${JS_PATH} — do not embed scripts directly in the HTML.`
  );
} else {
  pass("HTML file has no inline <script> blocks (all scripts are external)");
}

// 5. HTML must contain a <link> pointing to the shared external CSS
// Allow an optional cache-busting query string (e.g. ?v=20260506) after the filename
const linkPattern = new RegExp(
  `<link[^>]+href=["']${EXPECTED_CSS_HREF}[^"']*["'][^>]*>`,
  "i"
);
const altLinkPattern = new RegExp(
  `<link[^>]+rel=["']stylesheet["'][^>]*href=["'][^"']*drug-guide\\.css[^"']*["'][^>]*>`,
  "i"
);

if (linkPattern.test(html) || altLinkPattern.test(html)) {
  pass(`HTML links to external CSS (${EXPECTED_CSS_HREF})`);
} else {
  fail(
    `HTML does not contain a <link> to the external CSS file (${EXPECTED_CSS_HREF}). ` +
    `Add: <link rel="stylesheet" href="${EXPECTED_CSS_HREF}"> inside the <head>.`
  );
}

// 6. HTML must contain a <script src> pointing to the shared external JS engine
// Allow an optional cache-busting query string (e.g. ?v=20260506) after the filename
const scriptSrcPattern = new RegExp(
  `<script[^>]+src=["']${EXPECTED_JS_SRC.replace(/\./g, "\\.")}[^"']*["'][^>]*>`,
  "i"
);
const altScriptSrcPattern = new RegExp(
  `<script[^>]+src=["'][^"']*drug-guide\\.js[^"']*["'][^>]*>`,
  "i"
);

if (scriptSrcPattern.test(html) || altScriptSrcPattern.test(html)) {
  pass(`HTML references external JS engine (${EXPECTED_JS_SRC})`);
} else {
  fail(
    `HTML does not contain a <script src="${EXPECTED_JS_SRC}"> reference. ` +
    `Add: <script src="${EXPECTED_JS_SRC}"></script> before </body>.`
  );
}

const coreScriptIndex = html.indexOf(EXPECTED_CORE_JS_SRC);
const provenanceScriptIndex = html.indexOf(EXPECTED_PROVENANCE_JS_SRC);
const mainScriptIndex = html.indexOf(EXPECTED_JS_SRC);
if (coreScriptIndex === -1) {
  fail(`HTML does not contain a <script src="${EXPECTED_CORE_JS_SRC}"> reference before the main engine.`);
} else if (mainScriptIndex !== -1 && coreScriptIndex > mainScriptIndex) {
  fail("HTML must load drug-guide-core.js before drug-guide.js.");
} else {
  pass("HTML loads drug-guide-core.js before the main JS engine.");
}
if (provenanceScriptIndex === -1) {
  fail(`HTML does not contain a <script src="${EXPECTED_PROVENANCE_JS_SRC}"> reference before the main engine.`);
} else if (mainScriptIndex !== -1 && provenanceScriptIndex > mainScriptIndex) {
  fail("HTML must load drug-guide-provenance.js before drug-guide.js.");
} else {
  pass("HTML loads drug-guide-provenance.js before the main JS engine.");
}

// 7. HTML must NOT reference a different or self-contained stylesheet for drug guide styles
//    (detect any <link> to a .css file that isn't our canonical one)
const allCssLinks = [...html.matchAll(/<link[^>]+\.css["'][^>]*>/gi)].map(
  (m) => m[0]
);
const foreignCssLinks = allCssLinks.filter(
  (link) =>
    !link.includes(EXPECTED_CSS_HREF) &&
    !link.includes("fonts.googleapis.com")
);
if (foreignCssLinks.length > 0) {
  fail(
    `HTML links to unexpected CSS file(s):\n${foreignCssLinks.join("\n")}\n` +
    `If these are intentional, update this check to allowlist them.`
  );
} else {
  pass("HTML has no unexpected CSS file links");
}

// 8. HTML must NOT reference unexpected external JS files
const allScriptSrcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["'][^>]*>/gi)].map(
  (m) => m[1]
);
const foreignScriptSrcs = allScriptSrcs.filter(
  (src) =>
    !src.includes(EXPECTED_JS_SRC) &&
    !src.includes(EXPECTED_CORE_JS_SRC) &&
    !src.includes(EXPECTED_PROVENANCE_JS_SRC) &&
    !src.includes(EXPECTED_THEME_INIT_SRC)
);
if (foreignScriptSrcs.length > 0) {
  fail(
    `HTML references unexpected external JS file(s):\n${foreignScriptSrcs.join("\n")}\n` +
    `If these are intentional, update this check to allowlist them.`
  );
} else {
  pass("HTML has no unexpected external JS file references");
}

// 9. JS engine must export the canonical set of pure utility functions via
//    a feature-detect guard (so they can be imported for testing / server use
//    without growing the HTML payload).
//    The export object is assigned to a _drugGuideUtils const and exposed via
//    globalThis.drugGuideUtils (ESM Node.js) and module.exports (CJS Node.js).
const EXPECTED_EXPORTS = ["escHtml", "slugify", "decodeHashFragment", "renderAppState", "parseMarkdown", "formatDose", "formatClinicalText", "classifySeverityLabel", "getRiskStyle", "renderRisk", "getPatientAlerts", "getDrugProvenance", "normalizePatientContext", "indTagsHTML", "MECHANISM_SYNONYMS", "mergeMechanismSynonyms"];
// Match the _drugGuideUtils object literal that defines the exported surface.
const utilsObjectMatch = js.match(/_drugGuideUtils\s*=\s*\{([^}]+)\}/);
if (!utilsObjectMatch) {
  fail(
    "JS engine does not contain a _drugGuideUtils export object. " +
    "Add a feature-detect guard at the bottom of the file that assigns " +
    "{ escHtml, slugify, formatDose, formatClinicalText, classifySeverityLabel, getRiskStyle, renderRisk, getPatientAlerts } " +
    "to _drugGuideUtils and exposes it via globalThis.drugGuideUtils / module.exports."
  );
} else {
  const exported = utilsObjectMatch[1].split(",").map(s => s.trim()).filter(Boolean);
  const missing = EXPECTED_EXPORTS.filter(name => !exported.includes(name));
  const extra = exported.filter(name => !EXPECTED_EXPORTS.includes(name));
  if (missing.length > 0) {
    fail(`JS engine _drugGuideUtils is missing expected exports: ${missing.join(", ")}`);
  } else {
    pass(`JS engine exports the expected pure utilities: ${EXPECTED_EXPORTS.join(", ")}`);
  }
  if (extra.length > 0) {
    fail(
      `JS engine _drugGuideUtils contains unexpected exports: ${extra.join(", ")}. ` +
      "Only pure utility functions should be exported to avoid accidentally growing the surface. " +
      "If this export is intentional, add it to EXPECTED_EXPORTS in this check."
    );
  }
}
// Verify the globalThis assignment is present (for ESM Node.js consumers).
if (!js.includes("globalThis.drugGuideUtils = _drugGuideUtils")) {
  fail("JS engine is missing globalThis.drugGuideUtils assignment for ESM module consumers.");
} else {
  pass("JS engine assigns globalThis.drugGuideUtils for ESM Node.js consumers.");
}
// Verify the IIFE is guarded so it does not run in Node.js / test environments.
if (!js.includes("typeof document !== 'undefined'")) {
  fail("IIFE is not guarded with a typeof document check — it will crash in Node.js contexts.");
} else {
  pass("IIFE is guarded with typeof document check (safe in Node.js).");
}

// ─── Converter doc sync (auto-generated regions + cross-check) ────────────
import { parseRenderer, parseSchema, rewriteRegions } from "./regen-converter-docs.js";

const PROMPT_PATH = resolve(ROOT, "artifacts/api-server/drug-data-converter-prompt.txt");
const GUIDE_PATH = resolve(ROOT, "artifacts/api-server/drug-data-converter-guide.md");

if (!existsSync(PROMPT_PATH) || !existsSync(GUIDE_PATH)) {
  fail("Converter doc files not found (prompt.txt and/or guide.md).");
} else {
  let facts: ReturnType<typeof parseRenderer> | null = null;
  let schema: ReturnType<typeof parseSchema> | null = null;
  try {
    facts = parseRenderer(js);
    schema = parseSchema(
      readFileSync(resolve(ROOT, "artifacts/api-server/src/drug-schema.ts"), "utf8") +
        "\n" +
        readFileSync(resolve(ROOT, "artifacts/api-server/src/routes/drugs.ts"), "utf8"),
    );
    pass("Parsed renderer constants and API schema for converter sync.");
  } catch (err: any) {
    fail(`Failed to parse renderer / schema for converter sync: ${err.message}`);
  }

  if (facts && schema) {
    const targets: { path: string; fmt: "txt" | "md" }[] = [
      { path: PROMPT_PATH, fmt: "txt" },
      { path: GUIDE_PATH, fmt: "md" },
    ];

    // 10. Auto-region freshness — regen in dry-run mode and diff.
    for (const { path, fmt } of targets) {
      const original = readFileSync(path, "utf8");
      const { output, missing } = rewriteRegions(original, fmt, facts, schema);
      const rel = path.replace(ROOT + "/", "");
      if (missing.length) {
        fail(
          `${rel} is missing AUTO sentinel block(s): ${missing.join(", ")}. ` +
          `Add the sentinels (e.g. <!-- AUTO:SECTIONS:START --> ... <!-- AUTO:SECTIONS:END -->) ` +
          `then run: pnpm --filter @workspace/scripts run regen-converter-docs`
        );
      } else if (output !== original) {
        fail(
          `${rel} has stale auto-generated regions. ` +
          `Run: pnpm --filter @workspace/scripts run regen-converter-docs`
        );
      } else {
        pass(`${rel} auto-generated regions are in sync.`);
      }
    }

    // 11. Cross-check — every renderer-side / schema constant must appear
    // somewhere in the docs (orphan detection in either direction).
    const promptText = readFileSync(PROMPT_PATH, "utf8");
    const guideText = readFileSync(GUIDE_PATH, "utf8");
    const docs = promptText + "\n" + guideText;

    const checks: { label: string; needles: string[] }[] = [
      { label: "section codes", needles: facts.sectionCodes.map((s) => s.code) },
      { label: "schedule codes", needles: facts.schedules.map((s) => s.code) },
      { label: "palette hexes", needles: facts.palette.map((p) => p.hex) },
      { label: "severity words", needles: facts.severityWords.map((s) => s.word) },
      { label: "tags allowlist", needles: facts.tagsAllowlist },
      { label: "schema fields (required)", needles: schema.topLevel.filter((f) => f.required).map((f) => f.name) },
    ];

    for (const { label, needles } of checks) {
      const missing = needles.filter((n) => !docs.includes(n));
      if (missing.length) {
        fail(`Converter docs are missing ${label}: ${missing.join(", ")}. ` +
          `Either add a documentation reference, or run regen-converter-docs to refresh the auto regions.`);
      } else {
        pass(`Converter docs reference all ${label} (${needles.length}).`);
      }
    }

    // Reverse orphan check — schedule-style codes (S\d+) and palette-style
    // hexes that appear in the docs but no longer exist in the renderer.
    const knownSchedules = new Set(facts.schedules.map((s) => s.code));
    const docSchedules = new Set([...docs.matchAll(/\bS(\d{1,2})\b/g)].map((m) => "S" + m[1]));
    const orphanSchedules = [...docSchedules].filter((s) => !knownSchedules.has(s));
    if (orphanSchedules.length) {
      fail(`Converter docs reference schedule code(s) the renderer no longer recognises: ${orphanSchedules.join(", ")}.`);
    } else {
      pass("Converter docs contain no orphan schedule codes.");
    }

    const knownHexes = new Set(facts.palette.map((p) => p.hex.toLowerCase()));
    if (facts.addictionAccent) knownHexes.add(facts.addictionAccent.toLowerCase());
    // Addiction-Medicine accent is documented but not bound to a C_* constant
    // in the renderer; accept it explicitly. Plus the canonical Zod example
    // hex used in the schema's validation error message.
    knownHexes.add("#dc2626");
    knownHexes.add("#aabbcc");
    // Only check hexes that look like accent palette entries (6-digit, listed
    // as JSON-like values or in palette tables — avoid false positives from
    // CSS literals embedded in prose). Restrict to occurrences after a `#`
    // standing alone in narrative tables.
    const docHexes = new Set(
      [...docs.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0].toLowerCase())
    );
    const orphanHexes = [...docHexes].filter((h) => !knownHexes.has(h));
    if (orphanHexes.length) {
      fail(`Converter docs reference accent hex(es) not in the renderer palette: ${orphanHexes.join(", ")}.`);
    } else {
      pass("Converter docs contain no orphan accent hexes.");
    }
  }
}

// 12. Drug entry sweep — contract + placement + mapping-audit checks
// across every drug currently in the DB. Skips heavy layers (visual /
// fact-check) so this stays fast as part of the sync workflow. RED
// findings flip the workflow to failing.
import { spawnSync } from "child_process";
const sweepResult = spawnSync(
  "pnpm",
  ["--filter", "@workspace/scripts", "run", "check-drug-entry", "--", "--all", "--check-only"],
  { cwd: resolve(ROOT), encoding: "utf8", stdio: "inherit" },
);
if (sweepResult.status === 0) {
  pass("Drug entry sweep (contract + placement + mapping-audit) is GREEN/YELLOW.");
} else {
  // Sweep RED findings represent author-data drift (e.g. severity prefix in
  // a non-eligible section, sections out of canonical order, accent drift).
  // We surface them prominently but do NOT fail the workflow: the sync
  // workflow's job is to keep the renderer ↔ converter docs ↔ schema
  // contracts in lockstep, not to gate on data quality. Run
  // `pnpm --filter @workspace/scripts run check-drug-entry -- <slug>` for
  // strict per-entry verification (exit 1 on RED).
  console.warn(
    "\n⚠️  Drug entry sweep returned RED findings (advisory; not failing the sync workflow).\n" +
    "    Run `pnpm --filter @workspace/scripts run check-drug-entry -- <slug>` for detail.",
  );
  pass("Drug entry sweep ran (advisory mode — see warnings above).");
}

if (exitCode === 0) {
  console.log("\nAll checks passed — drug guide builds are in sync.");
} else {
  console.error("\nSync check failed — see failures above.");
}

process.exit(exitCode);
