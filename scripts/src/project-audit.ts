/**
 * Project-level static audit.
 *
 * This is intentionally small and fast. It catches the boring-but-costly drift
 * that makes this app hard to deploy or safely update: wrong localhost ports,
 * incomplete OpenAPI coverage, stale silent truncation, unsafe review defaults,
 * and broken restore-script structure.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { validateIntakeCandidate } from "./intake-candidate.js";

const ROOT = resolve(import.meta.dirname, "../..");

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

function text(path: string): string {
  return readFileSync(path, "utf8");
}

function requireFile(path: string): boolean {
  if (!existsSync(path)) {
    fail(path, "Required file is missing.");
    return false;
  }
  return true;
}

function stripYamlQuote(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, "");
}

function branchFiltersFor(workflowBody: string, eventName: string): string[] {
  const lines = workflowBody.split(/\r?\n/);
  let inEvent = false;
  let eventIndent = -1;
  let inBranches = false;
  let branchesIndent = -1;
  const branches: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    const eventMatch = line.match(/^(\s*)([A-Za-z_]+):\s*$/);

    if (!inEvent) {
      if (eventMatch?.[2] === eventName) {
        inEvent = true;
        eventIndent = eventMatch[1].length;
      }
      continue;
    }

    if (indent <= eventIndent) break;

    if (!inBranches) {
      if (trimmed === "branches:") {
        inBranches = true;
        branchesIndent = indent;
      }
      continue;
    }

    if (indent <= branchesIndent) break;
    const branchMatch = line.match(/^\s*-\s*(.+?)\s*$/);
    if (branchMatch?.[1]) branches.push(stripYamlQuote(branchMatch[1]));
  }

  return branches;
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (
      entry === "node_modules" ||
      entry === "dist" ||
      entry === ".git" ||
      entry === "coverage" ||
      entry === "test-results" ||
      entry === ".vitest" ||
      entry === "playwright-report" ||
      entry.startsWith("playwright-report-")
    ) {
      continue;
    }
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, acc);
    else acc.push(path);
  }
  return acc;
}

function auditRequiredFiles(): void {
  for (const path of [
    "package.json",
    "pnpm-workspace.yaml",
    ".project-boundary.json",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "docker-compose.yml",
    "artifacts/api-server/src/app.ts",
    "artifacts/api-server/src/routes/drugs.ts",
    "artifacts/api-server/src/drug-schema.ts",
    "artifacts/api-server/static/drug-guide-core.js",
    "artifacts/api-server/playwright.design.config.ts",
    "artifacts/api-server/playwright.diagnostic.config.ts",
    "artifacts/api-server/playwright.layout-bugs.config.ts",
    "artifacts/api-server/playwright.all-drugs.config.ts",
    "artifacts/api-server/playwright.edited-drugs.config.ts",
    "artifacts/api-server/tests/design.spec.ts",
    "artifacts/api-server/tests/diagnostic-smoke.spec.ts",
    "artifacts/api-server/tests/layout-bugs.spec.ts",
    "artifacts/api-server/tests/all-drugs-layout.spec.ts",
    "artifacts/api-server/tests/edited-drugs-layout.spec.ts",
    "lib/api-spec/openapi.yaml",
    "scripts/generate-admin-api-key.ps1",
    "scripts/src/intake-candidate.ts",
    "scripts/src/design-audit.ts",
    "scripts/src/badge-policy.ts",
    "scripts/src/badge-audit.ts",
    "scripts/src/badge-apply.ts",
    "scripts/src/full-drug-review.ts",
    "scripts/src/source-backed-content-review.ts",
    "scripts/src/source-review-apply-proposed.ts",
    "scripts/src/source-review-policy.ts",
    "scripts/src/source-review-appraiser-helpers.ts",
    "scripts/src/source-review-appraisers-addiction.ts",
    "scripts/src/source-review-appraiser-registry.ts",
    "scripts/src/source-review-coverage.ts",
    "scripts/src/source-review-coverage.test.ts",
    "scripts/src/source-review-complete-batch.ts",
    "scripts/src/source-review-scaffold-appraiser.ts",
    "scripts/src/source-review-seed-acamprosate.ts",
    "scripts/src/source-review-seed-batch.ts",
    "scripts/src/source-review-seed-trial.ts",
    "scripts/src/source-review-seed-trial.test.ts",
    "scripts/src/source-review-source-recheck.ts",
    "scripts/src/sync-local-db-from-snapshot.ts",
    "data/intake/candidates/example.candidate.json",
    "docs/master-drug-content-review-protocol.md",
    "docs/reviewed-data-intake-workflow.md",
    "README.md",
  ]) {
    requireFile(resolve(ROOT, path));
  }
}

function auditPackageScripts(): void {
  const rootPkgPath = resolve(ROOT, "package.json");
  const scriptsPkgPath = resolve(ROOT, "scripts/package.json");
  if (!requireFile(rootPkgPath) || !requireFile(scriptsPkgPath)) return;

  const rootPkg = JSON.parse(text(rootPkgPath)) as { scripts?: Record<string, string> };
  const scriptsPkg = JSON.parse(text(scriptsPkgPath)) as { scripts?: Record<string, string> };

  for (const name of ["typecheck", "build", "audit", "badge:audit", "badge:apply", "content:seed-acamprosate", "content:seed-batch", "content:seed-trial", "content:apply-proposed", "content:coverage", "content:complete-batch", "content:source-recheck", "content:scaffold-appraiser", "drug:review", "content:review", "content:verify", "content:verify:edited", "content:verify:full", "drug:review:e2e", "db:sync-local", "design:audit", "design:bugs", "design:e2e", "smoke:diagnostic", "check:fast", "verify:fast", "verify", "admin:key"]) {
    if (!rootPkg.scripts?.[name]) fail(rootPkgPath, `Missing root script "${name}".`);
  }

  for (const name of ["intake:prepare", "intake:validate", "intake:apply", "badge:audit", "badge:apply", "content:seed-acamprosate", "content:seed-batch", "content:seed-trial", "content:apply-proposed", "content:coverage", "content:complete-batch", "content:source-recheck", "content:scaffold-appraiser", "drug:review", "content:review", "sync-local-db", "project:audit", "design:audit", "test", "typecheck"]) {
    if (!scriptsPkg.scripts?.[name]) fail(scriptsPkgPath, `Missing scripts package command "${name}".`);
  }

  const deprecatedCommands = [
    "batch-convert",
    "batch-review",
    "batch-apply",
    "appraise-all-drugs",
    "fix-drug-consistency",
  ];
  for (const command of deprecatedCommands) {
    if (rootPkg.scripts?.[command]) fail(rootPkgPath, `Deprecated content command "${command}" must not be exposed at the root.`);
    if (scriptsPkg.scripts?.[command]) fail(scriptsPkgPath, `Deprecated content command "${command}" must not be exposed in @workspace/scripts.`);
  }
}

function auditWorkflowBranchFilters(): void {
  const boundaryPath = resolve(ROOT, ".project-boundary.json");
  const workflowPath = resolve(ROOT, ".github/workflows/ci.yml");
  if (!requireFile(boundaryPath) || !requireFile(workflowPath)) return;

  const boundary = JSON.parse(text(boundaryPath)) as { expectedBranch?: unknown };
  const expectedBranch = typeof boundary.expectedBranch === "string" ? boundary.expectedBranch.trim() : "";
  if (!expectedBranch) {
    fail(boundaryPath, "Project boundary must define expectedBranch.");
    return;
  }

  const workflowBody = text(workflowPath);
  for (const eventName of ["push", "pull_request"]) {
    const branches = branchFiltersFor(workflowBody, eventName);
    if (!branches.includes(expectedBranch)) {
      fail(workflowPath, `CI ${eventName} branch filters must include expected branch "${expectedBranch}".`);
    }
  }
}

function auditNoStaleLocalhostDefaults(): void {
  const bad = /http:\/\/localhost:80(?!80)\b/g;
  const allowed = new Set(["artifacts/api-server/src/app.ts"]);
  for (const file of walk(ROOT)) {
    const r = rel(file);
    if (allowed.has(r)) continue;
    if (!/\.(ts|js|mjs|json|md|yaml|yml|html|txt|ps1|Dockerfile)$/.test(file) && !file.endsWith("Dockerfile")) continue;
    const body = text(file);
    if (bad.test(body)) {
      fail(file, "Stale localhost:80 default found. Use API_BASE_URL or http://localhost:8080 for the API server.");
    }
  }
}

function auditNoSilentTruncation(): void {
  for (const file of [
    resolve(ROOT, "artifacts/api-server/src/routes/drugs.ts"),
    resolve(ROOT, "scripts/src/seed-drugs.ts"),
    resolve(ROOT, "scripts/src/seed-drugs-if-empty.ts"),
  ]) {
    if (!requireFile(file)) continue;
    const body = text(file);
    if (/\.slice\(0,\s*(4|11)\)/.test(body)) {
      fail(file, "Silent stats/quick truncation found. Validate caps before writes instead.");
    }
  }
}

function auditSourceBackedContentReview(): void {
  const contentReview = resolve(ROOT, "scripts/src/source-backed-content-review.ts");
  const sourcePolicy = resolve(ROOT, "scripts/src/source-review-policy.ts");
  const appraiserHelpers = resolve(ROOT, "scripts/src/source-review-appraiser-helpers.ts");
  const appraiserRegistry = resolve(ROOT, "scripts/src/source-review-appraiser-registry.ts");
  const appraiserCoverage = resolve(ROOT, "scripts/src/source-review-coverage.ts");
  const appraiserCompletion = resolve(ROOT, "scripts/src/source-review-complete-batch.ts");
  const appraiserScaffold = resolve(ROOT, "scripts/src/source-review-scaffold-appraiser.ts");
  const sourceRecheck = resolve(ROOT, "scripts/src/source-review-source-recheck.ts");
  const batchSeeder = resolve(ROOT, "scripts/src/source-review-seed-batch.ts");
  const trialSeeder = resolve(ROOT, "scripts/src/source-review-seed-trial.ts");
  const sourceReviewAppraisersAddiction = resolve(ROOT, "scripts/src/source-review-appraisers-addiction.ts");
  const workflow = resolve(ROOT, "docs/reviewed-data-intake-workflow.md");
  const protocol = resolve(ROOT, "docs/master-drug-content-review-protocol.md");

  for (const file of [contentReview, sourcePolicy, appraiserHelpers, appraiserRegistry, appraiserCoverage, appraiserCompletion, appraiserScaffold, sourceRecheck, batchSeeder, trialSeeder, sourceReviewAppraisersAddiction, workflow, protocol]) {
    if (!requireFile(file)) return;
  }

  if (!text(sourcePolicy).includes("Clinical and regulatory edits require at least one sourceId")) {
    fail(sourcePolicy, "Source-review policy must fail clinical/regulatory edits without source evidence.");
  }
  if (!text(contentReview).includes("proposed-drug-snapshot-edits.json")) {
    fail(contentReview, "Content review must write proposed-drug-snapshot-edits.json.");
  }
  if (!text(contentReview).includes("No clinical or regulatory content is changed by this report")) {
    fail(contentReview, "Content review must clearly state that reports do not directly change clinical content.");
  }
  for (const removedPath of [
    "scripts/src/batch-convert.ts",
    "scripts/src/batch-review.ts",
    "scripts/src/batch-apply.ts",
    "scripts/src/appraise-all-drugs.ts",
    "scripts/src/fix-drug-consistency.ts",
    "scripts/src/deprecated/legacy-content-pipeline/README.md",
    "scripts/src/deprecated/legacy-content-pipeline/manifest.json",
  ]) {
    if (existsSync(resolve(ROOT, removedPath))) {
      fail(resolve(ROOT, removedPath), "Legacy content pipeline files are intentionally excluded from the clean Medications export.");
    }
  }
  if (!text(batchSeeder).includes("manifest.json") || !text(batchSeeder).includes("addiction")) {
    fail(batchSeeder, "Batch source seeder must write the Addiction source-cache manifest.");
  }
  if (!text(batchSeeder).includes("BatchSeedMode") || !text(batchSeeder).includes('"appraise"')) {
    fail(batchSeeder, "Batch source seeder must support sources/appraise modes for universal batch editing.");
  }
  if (!text(batchSeeder).includes("edited-drugs-manifest.json")) {
    fail(batchSeeder, "Batch source seeder must write the edited-drugs manifest used by targeted layout checks.");
  }
  if (!text(appraiserRegistry).includes("SOURCE_REVIEW_APPRAISERS") || !text(appraiserRegistry).includes("buildEvidenceForAppraisedSlugs")) {
    fail(appraiserRegistry, "Source-review appraiser registry must expose curated appraisers used by trial and batch appraise modes.");
  }
  if (!text(appraiserCoverage).includes("APPRAISER_COVERAGE_STATUSES") || !text(appraiserCoverage).includes("appraiser-coverage.json")) {
    fail(appraiserCoverage, "Source-review coverage command must generate durable appraiser coverage reports.");
  }
  if (!text(appraiserCompletion).includes("content:complete-batch") || !text(appraiserCompletion).includes("source-gap-scaffolded")) {
    fail(appraiserCompletion, "Batch completion command must run the reusable group flow and preserve source-gap scaffold completion semantics.");
  }
  if (!text(sourceRecheck).includes("--check-urls") || !text(sourceRecheck).includes("Source-gap scaffolds")) {
    fail(sourceRecheck, "Source recheck command must report stale sources, optional URL checks, and source-gap scaffolds.");
  }
  if (!text(appraiserScaffold).includes("--slug") || !text(appraiserScaffold).includes("reports/appraiser-scaffolds")) {
    fail(appraiserScaffold, "Source-review scaffold command must create reusable appraiser templates by slug.");
  }
  if (!text(sourceReviewAppraisersAddiction).includes("ADDICTION_APPRAISERS") || !text(sourceReviewAppraisersAddiction).includes("vareniclineEvidence")) {
    fail(sourceReviewAppraisersAddiction, "Source-review Addiction appraiser module must include the current Addiction exemplar appraisers.");
  }
  if (!text(trialSeeder).includes("buildEvidenceForAppraisedSlugs")) {
    fail(trialSeeder, "Source-review trial command must delegate to the single source-review appraiser registry.");
  }
  for (const status of ["source-seeded", "already-current", "needs-source-pack", "source-ready-pending-appraiser", "unappraised", "blocked-source-gap", "source-gap-scaffolded", "implemented-with-source-gap", "blocked-appraiser-error", "edited"]) {
    if (!text(batchSeeder).includes(status)) fail(batchSeeder, `Batch source seeder must report "${status}" status.`);
  }
  for (const group of [
    "addiction",
    "antidepressants",
    "antipsychotics-lai",
    "mood-stabilisers-anticonvulsants",
    "adhd-stimulants",
    "sedatives-acute-calming",
    "high-risk-general",
    "remaining-general",
  ]) {
    if (!text(batchSeeder).includes(group)) fail(batchSeeder, `Batch source seeder missing phased group "${group}".`);
    if (!text(protocol).includes(group)) fail(protocol, `Master protocol missing phased group "${group}".`);
    if (!text(workflow).includes(group)) fail(workflow, `Workflow docs missing phased group "${group}".`);
  }
  if (!text(protocol).includes("Clinical facts must be source-backed before they are changed.")) {
    fail(protocol, "Master protocol must preserve the source-backed clinical-change rule.");
  }
  if (!text(workflow).includes("pnpm run content:review")) {
    fail(workflow, "Workflow docs must mention the source-backed content review command.");
  }
  if (!text(workflow).includes("pnpm run content:coverage")) {
    fail(workflow, "Workflow docs must mention the appraiser coverage command.");
  }
  if (!text(workflow).includes("pnpm run content:complete-batch")) {
    fail(workflow, "Workflow docs must mention the batch completion command.");
  }
  if (!text(workflow).includes("pnpm run content:source-recheck")) {
    fail(workflow, "Workflow docs must mention the source recheck command.");
  }
  if (!text(workflow).includes("pnpm run content:scaffold-appraiser")) {
    fail(workflow, "Workflow docs must mention the appraiser scaffold command.");
  }
  if (!text(workflow).includes("pnpm run content:seed-acamprosate")) {
    fail(workflow, "Workflow docs must mention the Acamprosate source-backed exemplar command.");
  }
  if (!text(workflow).includes("pnpm run content:apply-proposed")) {
    fail(workflow, "Workflow docs must mention the guarded source-backed apply command.");
  }
  if (!text(workflow).includes("pnpm run content:seed-batch -- --group addiction")) {
    fail(workflow, "Workflow docs must mention the Addiction batch source seeding command.");
  }
  if (!text(workflow).includes("--mode sources") || !text(workflow).includes("--mode appraise")) {
    fail(workflow, "Workflow docs must explain source-only and appraise batch modes.");
  }
  if (!text(workflow).includes("pnpm run content:seed-trial -- --slugs naltrexone,bupropion-sr,methadone")) {
    fail(workflow, "Workflow docs must mention the three-drug source-backed trial command.");
  }
  if (!text(workflow).includes("Deprecated Legacy Commands")) {
    fail(workflow, "Workflow docs must include a deprecated legacy command table.");
  }
  if (!text(protocol).includes("source-ready-pending-appraiser") || !text(protocol).includes("blocked-appraiser-error")) {
    fail(protocol, "Master protocol must document durable appraiser coverage statuses.");
  }
}

function auditRestoreScript(): void {
  const file = resolve(ROOT, "deploy/restore-db.ps1");
  if (!requireFile(file)) return;
  const body = text(file);
  const firstMeaningful = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("#"));
  if (firstMeaningful !== "param(") {
    fail(file, "PowerShell param block must be the first meaningful statement.");
  }
  if (!body.includes("ConfirmRestore")) {
    fail(file, "Restore script must require an explicit ConfirmRestore safety switch before dropping the database.");
  }
}

function auditMaintenanceScriptSafety(): void {
  const ensurePnpm = resolve(ROOT, "scripts/ensure-pnpm.mjs");
  const ensurePlaywright = resolve(ROOT, "scripts/ensure-playwright-browsers.mjs");
  const syncRemote = resolve(ROOT, "scripts/sync-remote-db-from-local.ps1");
  const codexGuard = resolve(ROOT, "scripts/codex-project-guard.cjs");

  if (requireFile(ensurePnpm) && text(ensurePnpm).includes("rm(")) {
    fail(ensurePnpm, "Package-manager guard must not silently delete lockfiles.");
  }
  if (requireFile(ensurePlaywright) && !text(ensurePlaywright).includes("API_DIR")) {
    fail(ensurePlaywright, "Playwright browser setup must prefer the API workspace Playwright install.");
  }
  if (requireFile(syncRemote) && !text(syncRemote).includes("assert-project-boundary.ps1")) {
    fail(syncRemote, "Remote database sync must assert the repository boundary before touching DATABASE_URL.");
  }
  if (requireFile(syncRemote)) {
    const syncRemoteBody = text(syncRemote);
    const guardDefinition = syncRemoteBody.indexOf("function Assert-DatabaseUrlAllowed");
    const guardCall = syncRemoteBody.indexOf(
      "Assert-DatabaseUrlAllowed",
      guardDefinition + "function Assert-DatabaseUrlAllowed".length,
    );
    const schemaMigration = syncRemoteBody.indexOf("& $Node $Tsx $SchemaScript");
    if (guardCall === -1 || schemaMigration === -1 || guardCall > schemaMigration) {
      fail(syncRemote, "Remote database sync must validate DATABASE_URL before running schema migrations.");
    }
  }
  const syncLocal = resolve(ROOT, "scripts/src/sync-local-db-from-snapshot.ts");
  if (requireFile(syncLocal) && !text(syncLocal).includes("assertDatabaseUrlIsLocalUnlessAllowed")) {
    fail(syncLocal, "Snapshot DB sync must fail closed for every non-local DATABASE_URL unless --allow-remote is supplied.");
  }
  if (requireFile(codexGuard) && !text(codexGuard).includes("Trusted GitHub Actions checkout detected")) {
    fail(codexGuard, "Codex project guard must allow trusted GitHub Actions checkouts without requiring the ignored local root lock.");
  }
  if (requireFile(codexGuard)) {
    const guardBody = text(codexGuard);
    if (!guardBody.includes("GITHUB_REPOSITORY") || !guardBody.includes("normalizeRepoIdentifier")) {
      fail(codexGuard, "Codex project guard must validate a non-empty GitHub Actions repository identity before bypassing the local root lock.");
    }
    if (!guardBody.includes("GitHub Actions checkout is not trusted") || !guardBody.includes("require.main === module")) {
      fail(codexGuard, "Codex project guard must fail closed for untrusted GitHub Actions envs and be directly runnable for CI simulation.");
    }
    if (guardBody.includes("return !repository || !expected")) {
      fail(codexGuard, "Codex project guard must not trust CI when the GitHub repository identity is missing.");
    }
  }
}

function auditPortIsolationGuardrails(): void {
  const requiredFiles = [
    "scripts/local-dev-config.cjs",
    "scripts/audit-local-port-isolation.cjs",
    "scripts/check-dev-server-ownership.cjs",
    "scripts/check-browser-preview-identity.cjs",
    "scripts/check-cross-project-refs.cjs",
    "artifacts/api-server/playwright.local-config.cjs",
    "artifacts/api-server/tests/assert-fixture-identity.mjs",
    ".project-identity.json",
  ].map((file) => resolve(ROOT, file));

  for (const file of requiredFiles) {
    requireFile(file);
  }

  const rootPkgPath = resolve(ROOT, "package.json");
  const identityPath = resolve(ROOT, ".project-identity.json");
  if (!requireFile(rootPkgPath) || !requireFile(identityPath)) return;

  const rootPkg = JSON.parse(text(rootPkgPath)) as { scripts?: Record<string, string> };
  const identity = JSON.parse(text(identityPath)) as {
    browserIdentityPath?: string;
    devServer?: { host?: string; port?: number; strictPort?: boolean };
    safeLocalUrlExceptions?: unknown[];
  };

  if (identity.devServer?.host !== "127.0.0.1" || identity.devServer?.port !== 8081 || identity.devServer?.strictPort !== true) {
    fail(identityPath, "Project identity must pin the local dev server to strict 127.0.0.1:8081.");
  }
  if (identity.browserIdentityPath !== "/__app-identity.json") {
    fail(identityPath, "Project identity must define the browser identity endpoint.");
  }
  if (!Array.isArray(identity.safeLocalUrlExceptions)) {
    fail(identityPath, "Project identity must explicitly list any allowed local URL exceptions.");
  }

  for (const [name, fragment] of [
    ["audit:workspace", "audit-local-port-isolation.cjs"],
    ["audit:ports", "audit-local-port-isolation.cjs"],
    ["ensure:port", "ensure-project-port.ps1|ensure-project-port.cjs"],
    ["dev:safe", "ensure:port"],
    ["final:preflight", "ensure:port"],
    ["check:server-owner", "check-dev-server-ownership.cjs"],
    ["check:browser-preview", "check-browser-preview-identity.cjs"],
    ["check:cross-project-refs", "check-cross-project-refs.cjs"],
  ] as const) {
    const scriptValue = rootPkg.scripts?.[name] ?? "";
    const fragments = fragment.split("|");
    if (!fragments.some((entry) => scriptValue.includes(entry))) {
      fail(rootPkgPath, `Root script "${name}" must include "${fragment}" for port isolation.`);
    }
  }

  for (const config of [
    "artifacts/api-server/playwright.config.ts",
    "artifacts/api-server/playwright.design.config.ts",
    "artifacts/api-server/playwright.diagnostic.config.ts",
    "artifacts/api-server/playwright.layout-bugs.config.ts",
    "artifacts/api-server/playwright.all-drugs.config.ts",
    "artifacts/api-server/playwright.edited-drugs.config.ts",
    "artifacts/api-server/playwright.live.config.ts",
  ]) {
    const file = resolve(ROOT, config);
    if (!requireFile(file)) continue;
    const body = text(file);
    if (!body.includes("playwright.local-config.cjs") || !body.includes("assert-fixture-identity.mjs")) {
      fail(file, "Playwright config must use the shared local-port config and fixture identity global setup.");
    }
  }
}

function auditOpenApiCoverage(): void {
  const file = resolve(ROOT, "lib/api-spec/openapi.yaml");
  if (!requireFile(file)) return;
  const body = text(file);
  for (const required of [
    "/healthz:",
    "/drugs:",
    "/drugs/categories:",
    "/drugs/{idOrSlug}:",
    "operationId: createDrug",
    "operationId: updateDrug",
    "operationId: deleteDrug",
    "operationId: getConverterQuickref",
    "AdminBearer:",
  ]) {
    if (!body.includes(required)) fail(file, `OpenAPI spec missing "${required}".`);
  }
}

function auditSecretDocumentation(): void {
  const docs = [
    resolve(ROOT, "README.md"),
    resolve(ROOT, "docs/separate-database-setup-guide.md"),
    resolve(ROOT, "docs/reviewed-data-intake-workflow.md"),
    resolve(ROOT, "deploy/SELF_HOSTING.md"),
    resolve(ROOT, ".env.example"),
  ];
  const realLookingAdminKey = /ADMIN_API_KEY\s*=\s*(?!(?:<|replace-|choose-|your-))[A-Za-z0-9_-]{32,}/;

  for (const file of docs) {
    if (!requireFile(file)) continue;
    const body = text(file);
    if (realLookingAdminKey.test(body)) {
      fail(file, "Real-looking ADMIN_API_KEY value found. Use placeholders and generate keys with pnpm run admin:key.");
    }
  }

  const setupGuide = resolve(ROOT, "docs/separate-database-setup-guide.md");
  const selfHosting = resolve(ROOT, "deploy/SELF_HOSTING.md");
  const app = resolve(ROOT, "artifacts/api-server/src/app.ts");
  if (requireFile(setupGuide) && !text(setupGuide).includes("pnpm run admin:key")) {
    fail(setupGuide, "Missing admin key generation instructions.");
  }
  if (requireFile(selfHosting) && !text(selfHosting).includes("pnpm run admin:key")) {
    fail(selfHosting, "Missing admin key generation instructions.");
  }
  if (requireFile(app) && !text(app).includes('process.env["ALLOWED_ORIGINS"]')) {
    fail(app, "Hosted/custom CORS origins should be configurable through ALLOWED_ORIGINS.");
  }
}

function auditIntakeExample(): void {
  const file = resolve(ROOT, "data/intake/candidates/example.candidate.json");
  if (!requireFile(file)) return;
  const parsed = JSON.parse(text(file));
  const result = validateIntakeCandidate(parsed);
  if (result.findings.some((finding) => finding.level === "fail")) {
    fail(file, `Example candidate has validation failures: ${result.findings.map((f) => `${f.field}: ${f.msg}`).join("; ")}`);
  }
  if (result.canApply) {
    warn(file, "Example candidate is apply-ready. Examples should stay gated to avoid accidental writes.");
  }
}

auditRequiredFiles();
auditPackageScripts();
auditWorkflowBranchFilters();
auditNoStaleLocalhostDefaults();
auditNoSilentTruncation();
auditSourceBackedContentReview();
auditRestoreScript();
auditMaintenanceScriptSafety();
auditPortIsolationGuardrails();
auditOpenApiCoverage();
auditSecretDocumentation();
auditIntakeExample();

for (const finding of findings) {
  console.log(`[${finding.level}] ${finding.file}: ${finding.msg}`);
}

const failures = findings.filter((finding) => finding.level === "FAIL").length;
const warnings = findings.filter((finding) => finding.level === "WARN").length;

console.log(`\nProject audit complete: ${failures} failure(s), ${warnings} warning(s).`);
process.exit(failures > 0 ? 1 : 0);
