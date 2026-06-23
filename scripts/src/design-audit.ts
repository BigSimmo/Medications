/**
 * Static design audit for the Clinical Drug Guide.
 *
 * This gate complements Playwright layout tests. It catches design-system drift
 * that is cheap to detect statically: missing accessibility fallbacks, fixture
 * test wiring, stale API assumptions in the static app, and fixed-width overlay
 * patterns that commonly break mobile layouts.
 */
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const CSS = resolve(ROOT, "artifacts/api-server/static/drug-guide.css");
const JS = resolve(ROOT, "artifacts/api-server/static/drug-guide.js");
const HTML = resolve(ROOT, "artifacts/api-server/clinical-drug-guide.html");
const SERVER = resolve(ROOT, "artifacts/api-server/tests/serve-drug-guide.mjs");
const DESIGN_CONFIG = resolve(ROOT, "artifacts/api-server/playwright.design.config.ts");
const DIAGNOSTIC_CONFIG = resolve(ROOT, "artifacts/api-server/playwright.diagnostic.config.ts");
const LAYOUT_BUGS_CONFIG = resolve(ROOT, "artifacts/api-server/playwright.layout-bugs.config.ts");
const LAYOUT_BUGS_FAST_CONFIG = resolve(ROOT, "artifacts/api-server/playwright.layout-bugs-fast.config.ts");
const ACCESSIBILITY_CONFIG = resolve(ROOT, "artifacts/api-server/playwright.accessibility.config.ts");
const DESIGN_SPEC = resolve(ROOT, "artifacts/api-server/tests/design.spec.ts");
const DIAGNOSTIC_SPEC = resolve(ROOT, "artifacts/api-server/tests/diagnostic-smoke.spec.ts");
const LAYOUT_BUGS_SPEC = resolve(ROOT, "artifacts/api-server/tests/layout-bugs.spec.ts");
const LAYOUT_BUGS_FAST_SPEC = resolve(ROOT, "artifacts/api-server/tests/layout-bugs-fast.spec.ts");
const ACCESSIBILITY_SPEC = resolve(ROOT, "artifacts/api-server/tests/accessibility.spec.ts");
const ROOT_PACKAGE = resolve(ROOT, "package.json");
const API_PACKAGE = resolve(ROOT, "artifacts/api-server/package.json");

interface Finding {
  level: "FAIL" | "WARN";
  file: string;
  msg: string;
}

const findings: Finding[] = [];

function rel(path: string): string {
  return relative(ROOT, path).replace(/\\/g, "/");
}

function fail(file: string, msg: string): void {
  findings.push({ level: "FAIL", file: rel(file), msg });
}

function warn(file: string, msg: string): void {
  findings.push({ level: "WARN", file: rel(file), msg });
}

const fileCache = new Map<string, string>();

function text(path: string): string {
  if (!fileCache.has(path)) {
    fileCache.set(path, readFileSync(path, "utf8"));
  }
  return fileCache.get(path)!;
}

function requireFile(path: string): boolean {
  if (!existsSync(path)) {
    fail(path, "Required design QA file is missing.");
    return false;
  }
  return true;
}

function lineNumber(body: string, index: number): number {
  return body.slice(0, index).split(/\r?\n/).length;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function auditDesignWiring(): void {
  for (const file of [CSS, JS, HTML, SERVER, DESIGN_CONFIG, DIAGNOSTIC_CONFIG, LAYOUT_BUGS_CONFIG, LAYOUT_BUGS_FAST_CONFIG, ACCESSIBILITY_CONFIG, DESIGN_SPEC, DIAGNOSTIC_SPEC, LAYOUT_BUGS_SPEC, LAYOUT_BUGS_FAST_SPEC, ACCESSIBILITY_SPEC, ROOT_PACKAGE, API_PACKAGE]) {
    requireFile(file);
  }
  if (!existsSync(ROOT_PACKAGE) || !existsSync(API_PACKAGE)) return;

  const rootPkg = JSON.parse(text(ROOT_PACKAGE)) as { scripts?: Record<string, string> };
  const apiPkg = JSON.parse(text(API_PACKAGE)) as { scripts?: Record<string, string> };
  for (const scriptName of ["design:audit", "design:e2e", "verify"]) {
    if (!rootPkg.scripts?.[scriptName]) fail(ROOT_PACKAGE, `Missing root script "${scriptName}".`);
  }
  if (!rootPkg.scripts?.["design:bugs"]) {
    fail(ROOT_PACKAGE, 'Missing root script "design:bugs".');
  }
  if (!rootPkg.scripts?.["smoke:diagnostic"]) {
    fail(ROOT_PACKAGE, 'Missing root script "smoke:diagnostic".');
  }
  if (!rootPkg.scripts?.verify?.includes("design:audit") || !rootPkg.scripts?.verify?.includes("design:e2e")) {
    fail(ROOT_PACKAGE, "Root verify script must include design:audit and design:e2e.");
  }
  if (!rootPkg.scripts?.verify?.includes("design:bugs")) {
    fail(ROOT_PACKAGE, "Root verify script must include design:bugs.");
  }
  if (!apiPkg.scripts?.["test:design"]) {
    fail(API_PACKAGE, 'Missing API server script "test:design".');
  }
  if (!apiPkg.scripts?.["test:diagnostic"]) {
    fail(API_PACKAGE, 'Missing API server script "test:diagnostic".');
  }
  if (!apiPkg.scripts?.["test:layout-bugs"]) {
    fail(API_PACKAGE, 'Missing API server script "test:layout-bugs".');
  }
  if (!apiPkg.scripts?.["test:layout-bugs-fast"]) {
    fail(API_PACKAGE, 'Missing API server script "test:layout-bugs-fast".');
  }
  if (!apiPkg.scripts?.["test:accessibility"]) {
    fail(API_PACKAGE, 'Missing API server script "test:accessibility".');
  }
}

function auditAccessibilityAndMotion(): void {
  if (!existsSync(CSS) || !existsSync(HTML)) return;
  const css = text(CSS);
  const html = text(HTML);

  if (!css.includes(":focus-visible")) {
    fail(CSS, "Missing :focus-visible styling for keyboard users.");
  }
  for (const selector of ["button:focus-visible", ".nav-item:focus-visible", ".sec-nav-chip:focus-visible"]) {
    if (!css.includes(selector)) {
      warn(CSS, `No explicit ${selector} rule. The global :focus-visible rule still applies.`);
    }
  }
  if (!/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(css)) {
    fail(CSS, "Missing reduced-motion handling for animated surfaces.");
  }
  if (!css.includes("env(safe-area-inset-top)") || !css.includes("env(safe-area-inset-bottom)")) {
    fail(CSS, "Missing safe-area inset handling for notched mobile devices.");
  }
  if (!/name="viewport"\s+content="[^"]*\bwidth=device-width\b[^"]*\binitial-scale=1\.0\b[^"]*"/.test(html)) {
    fail(HTML, "Missing mobile viewport meta tag.");
  }
  for (const dialogId of ["palette", "patientPanel", "compareView"]) {
    const dialogPattern = new RegExp(`<div\\s+id="${dialogId}"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-hidden="true"[^>]*inert`, "s");
    if (!dialogPattern.test(html)) {
      fail(HTML, `Dialog #${dialogId} must start hidden, modal, and inert.`);
    }
  }
}

function auditFixtureDesignConfig(): void {
  if (!existsSync(DESIGN_CONFIG) || !existsSync(DIAGNOSTIC_CONFIG) || !existsSync(LAYOUT_BUGS_CONFIG) || !existsSync(LAYOUT_BUGS_FAST_CONFIG) || !existsSync(ACCESSIBILITY_CONFIG) || !existsSync(SERVER) || !existsSync(DESIGN_SPEC) || !existsSync(DIAGNOSTIC_SPEC) || !existsSync(LAYOUT_BUGS_SPEC) || !existsSync(LAYOUT_BUGS_FAST_SPEC) || !existsSync(ACCESSIBILITY_SPEC)) return;
  const config = text(DESIGN_CONFIG);
  const diagnosticConfig = text(DIAGNOSTIC_CONFIG);
  const layoutBugsConfig = text(LAYOUT_BUGS_CONFIG);
  const layoutBugsFastConfig = text(LAYOUT_BUGS_FAST_CONFIG);
  const accessibilityConfig = text(ACCESSIBILITY_CONFIG);
  const server = text(SERVER);
  const spec = text(DESIGN_SPEC);
  const diagnosticSpec = text(DIAGNOSTIC_SPEC);
  const layoutBugsSpec = text(LAYOUT_BUGS_SPEC);
  const layoutBugsFastSpec = text(LAYOUT_BUGS_FAST_SPEC);
  const accessibilitySpec = text(ACCESSIBILITY_SPEC);

  for (const projectName of ["320", "375", "390", "768", "834", "1024", "1280", "1440"]) {
    if (!config.includes(`name: '${projectName}'`)) {
      fail(DESIGN_CONFIG, `Missing Playwright design viewport project "${projectName}".`);
    }
  }
  if (!config.includes("FIXTURE_MODE") || !config.includes("'1'")) {
    fail(DESIGN_CONFIG, "Design Playwright config must start the guide server in FIXTURE_MODE.");
  }
  if (config.includes("@workspace/api-server run dev")) {
    fail(DESIGN_CONFIG, "Design E2E must not start the live API server or require DATABASE_URL.");
  }
  if (!server.includes("FIXTURE_MODE") || !server.includes("drugs-snapshot.json")) {
    fail(SERVER, "Guide test server must support deterministic fixture data.");
  }
  for (const workflow of ["command palette", "patient panel", "compare", "section nav"]) {
    if (!spec.toLowerCase().includes(workflow)) {
      fail(DESIGN_SPEC, `Design E2E spec missing ${workflow} workflow coverage.`);
    }
  }
  if (!spec.includes("expectNoPageOverflow")) {
    fail(DESIGN_SPEC, "Design E2E must assert no page-level horizontal overflow.");
  }
  for (const projectName of ["phone-390", "tablet-768", "desktop-1280"]) {
    if (!diagnosticConfig.includes(`name: '${projectName}'`)) {
      fail(DIAGNOSTIC_CONFIG, `Missing Playwright diagnostic viewport project "${projectName}".`);
    }
  }
  if (!diagnosticConfig.includes("FIXTURE_MODE") || !diagnosticConfig.includes("'1'")) {
    fail(DIAGNOSTIC_CONFIG, "Diagnostic Playwright config must run in FIXTURE_MODE.");
  }
  for (const guard of ["collectDiagnostics", "likelyCause", "PAGE_HORIZONTAL_OVERFLOW", "HIDDEN_SURFACE_RESERVES_SPACE", "HERO_CONTROL_COLLISION", "ALERT_SPACING_DRIFT", "COMPARE_AMBIGUOUS_TAB_CLASS", "COMPARE_MOBILE_TAB_LEAK"]) {
    if (!diagnosticSpec.includes(guard)) {
      fail(DIAGNOSTIC_SPEC, `Diagnostic smoke spec missing ${guard}.`);
    }
  }
  for (const projectName of ["mobile-320", "mobile-375", "mobile-390", "mobile-430", "tablet-768", "desktop-1280"]) {
    if (!layoutBugsConfig.includes(`name: '${projectName}'`)) {
      fail(LAYOUT_BUGS_CONFIG, `Missing Playwright layout-bug viewport project "${projectName}".`);
    }
  }
  if (!layoutBugsConfig.includes("FIXTURE_MODE") || !layoutBugsConfig.includes("'1'")) {
    fail(LAYOUT_BUGS_CONFIG, "Layout-bug Playwright config must run in FIXTURE_MODE.");
  }
  for (const guard of ["gapPreviousToAlert", "gapAlertToNext", "legacyCount", "expectNoPageOverflow", "expectHeroTextAndControlsFit", "hasAmbiguousClass"]) {
    if (!layoutBugsSpec.includes(guard)) {
      fail(LAYOUT_BUGS_SPEC, `Layout-bug guard spec missing ${guard}.`);
    }
  }
  for (const projectName of ["mobile-390", "desktop-1280"]) {
    if (!layoutBugsFastConfig.includes(`name: '${projectName}'`)) {
      fail(LAYOUT_BUGS_FAST_CONFIG, `Missing Playwright fast layout-bug viewport project "${projectName}".`);
    }
  }
  if (!layoutBugsFastConfig.includes("layout-bugs-fast.spec.ts")) {
    fail(LAYOUT_BUGS_FAST_CONFIG, "Fast layout-bug config must run only layout-bugs-fast.spec.ts.");
  }
  for (const guard of ["expectStickyReadable", "expectCopyIconsDoNotOverlapValues", "compare", "patient", "palette"]) {
    if (!layoutBugsFastSpec.includes(guard)) {
      fail(LAYOUT_BUGS_FAST_SPEC, `Fast layout-bug guard spec missing ${guard}.`);
    }
  }
  if (!accessibilityConfig.includes("accessibility.spec.ts") || !accessibilityConfig.includes("zoom-responsive.spec.ts")) {
    fail(ACCESSIBILITY_CONFIG, "Accessibility config must run axe and zoom responsive specs.");
  }
  for (const guard of ["AxeBuilder", "patient panel", "favourites", "quick prescribing", "user guide", "compare", "converter quick reference"]) {
    if (!accessibilitySpec.includes(guard)) {
      fail(ACCESSIBILITY_SPEC, `Accessibility spec missing ${guard}.`);
    }
  }
}

function auditDangerousLayoutPatterns(): void {
  if (!existsSync(CSS)) return;
  const css = text(CSS);
  const overlaySelectors = ["#palettePanel", "#patientPanelContent", "#compareView", ".compare-bar"];

  for (const selector of overlaySelectors) {
    const blockMatches = [...css.matchAll(new RegExp(`${escapeRegExp(selector)}(?![-_a-zA-Z0-9])\\s*\\{([^}]*)\\}`, "gs"))];
    if (!blockMatches.length) {
      fail(CSS, `Missing expected overlay selector ${selector}.`);
      continue;
    }
    const block = blockMatches.map((match) => match[1]).join("\n");
    if (/width\s*:\s*[4-9]\d{2}px/.test(block)) {
      fail(CSS, `${selector} uses a fixed width wider than common mobile viewports.`);
    }
    if (selector !== "#compareView" && !/(max-width|min\(|100vw|calc\(100vw)/.test(block)) {
      fail(CSS, `${selector} needs a viewport-constrained width or max-width.`);
    }
  }

  const hardViewportMatches = [...css.matchAll(/(?:^|[;\s])width\s*:\s*100vw\b/g)];
  for (const match of hardViewportMatches) {
    fail(CSS, `Line ${lineNumber(css, match.index ?? 0)}: raw width: 100vw can cause scrollbar overflow. Use width: 100% or max-width with calc().`);
  }
}

function auditStaticAppAssumptions(): void {
  if (!existsSync(JS) || !existsSync(DESIGN_SPEC)) return;
  const js = text(JS);
  const spec = text(DESIGN_SPEC);

  if (!js.includes("fetch('/api/drugs/categories')")) {
    fail(JS, "Static app should keep API access relative so localhost/Railway domains both work.");
  }
  if (/https?:\/\/(?:localhost|127\.0\.0\.1)/.test(js)) {
    fail(JS, "Static app contains hardcoded localhost API assumptions.");
  }
  if (!js.includes("getPaletteFocusables") || !js.includes("e.key === 'Tab'")) {
    fail(JS, "Command palette must keep keyboard focus inside the open dialog.");
  }
  if (!spec.includes("captureBrowserErrors") || !spec.includes("expectNoUnexpectedBrowserErrors")) {
    fail(DESIGN_SPEC, "Design E2E must fail on page errors and unexpected browser console errors.");
  }
}

auditDesignWiring();
auditAccessibilityAndMotion();
auditFixtureDesignConfig();
auditDangerousLayoutPatterns();
auditStaticAppAssumptions();

for (const finding of findings) {
  console.log(`[${finding.level}] ${finding.file}: ${finding.msg}`);
}

const failures = findings.filter((finding) => finding.level === "FAIL").length;
const warnings = findings.filter((finding) => finding.level === "WARN").length;

console.log(`\nDesign audit complete: ${failures} failure(s), ${warnings} warning(s).`);
process.exit(failures > 0 ? 1 : 0);
