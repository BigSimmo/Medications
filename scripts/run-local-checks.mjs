import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_DIR = path.join(ROOT, "artifacts", "api-server");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const DB_DIR = path.join(ROOT, "lib", "db");
const isWindows = process.platform === "win32";
const PROJECT_ID = "medication-app-clean";
const DISPLAY_NAME = "Clinical Drug Guide — WA Health";

function bin(packageDir, name) {
  const binaryName = isWindows ? `${name}.CMD` : name;
  const localBin = path.join(packageDir, "node_modules", ".bin", binaryName);
  if (existsSync(localBin)) return localBin;
  return path.join(ROOT, "node_modules", ".bin", binaryName);
}

function requireFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Missing required local tool: ${filePath}`);
  }
  return filePath;
}

function commandInvocation(command, args) {
  if (isWindows && command.toLowerCase().endsWith(".cmd")) {
    return {
      command: process.env.ComSpec ?? "cmd.exe",
      args: ["/d", "/c", command, ...args],
    };
  }
  return { command, args };
}

const tools = {
  rootTsc: requireFile(bin(ROOT, "tsc")),
  scriptsTsx: requireFile(bin(SCRIPTS_DIR, "tsx")),
  scriptsVitest: requireFile(bin(SCRIPTS_DIR, "vitest")),
  apiVitest: requireFile(bin(API_DIR, "vitest")),
  apiPlaywright: requireFile(bin(API_DIR, "playwright")),
};

function run(label, command, args, options = {}) {
  const cwd = options.cwd ?? ROOT;
  const env = { ...process.env, ...(options.env ?? {}) };
  const invocation = commandInvocation(command, args);
  console.log(`\n[local-checks] ${label}`);
  console.log(`[local-checks] cwd: ${cwd}`);

  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env,
      stdio: "inherit",
      shell: false,
    });

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed with exit code ${code}`));
    });
  });
}

async function removeUnder(parentDir, relativePath) {
  const target = path.resolve(parentDir, relativePath);
  const normalizedParent = path.resolve(parentDir);
  if (target !== normalizedParent && !target.startsWith(`${normalizedParent}${path.sep}`)) {
    throw new Error(`Refusing to remove path outside ${normalizedParent}: ${target}`);
  }
  await rm(target, { recursive: true, force: true });
}

async function prepareApiReport(label, reportFolder) {
  console.log(`[local-checks] clearing stale Playwright artifacts for ${label}`);
  await removeUnder(API_DIR, reportFolder);
  await removeUnder(API_DIR, "test-results");
}

async function writeApiReportMetadata(label, reportFolder, testedUrl) {
  const reportDir = path.join(API_DIR, reportFolder);
  await mkdir(reportDir, { recursive: true });
  const metadata = {
    projectId: PROJECT_ID,
    displayName: DISPLAY_NAME,
    check: label,
    testedUrl,
    generatedAt: new Date().toISOString(),
    sourceCommand: `node scripts/run-local-checks.mjs ${mode}`,
  };
  await writeFile(path.join(reportDir, "project-identity.json"), `${JSON.stringify(metadata, null, 2)}\n`);
}

function editedDrugSlugsEnv() {
  if (process.env.EDITED_DRUG_SLUGS?.trim()) return {};
  const manifestPath = path.join(ROOT, "reports", "source-cache", "edited-drugs-manifest.json");
  if (!existsSync(manifestPath)) return {};

  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    const slugs = (parsed.slugs ?? parsed.layoutSlugs ?? parsed.editedSlugs ?? parsed.appraisedSlugs ?? [])
      .map((slug) => String(slug).trim())
      .filter(Boolean);
    return slugs.length > 0 ? { EDITED_DRUG_SLUGS: [...new Set(slugs)].join(",") } : {};
  } catch {
    return {};
  }
}

const checks = {
  async audit() {
    await run("project audit", tools.scriptsTsx, ["src/project-audit.ts"], { cwd: SCRIPTS_DIR });
  },

  async contentReview() {
    await run("source-backed content review", tools.scriptsTsx, ["src/source-backed-content-review.ts"], {
      cwd: SCRIPTS_DIR,
    });
  },

  async contentCoverage() {
    await run("source-backed appraiser coverage", tools.scriptsTsx, ["src/source-review-coverage.ts"], {
      cwd: SCRIPTS_DIR,
    });
  },

  async contentApplyDryRun() {
    await run("source-backed proposed edit dry-run", tools.scriptsTsx, ["src/source-review-apply-proposed.ts"], {
      cwd: SCRIPTS_DIR,
    });
  },

  async validateSnapshot() {
    await run("snapshot drug contract validation", tools.scriptsTsx, [
      "src/validate-drug-json.ts",
      "src/drugs-snapshot.json",
    ], { cwd: SCRIPTS_DIR });
  },

  async badgeAudit() {
    await run("badge audit", tools.scriptsTsx, ["src/badge-audit.ts"], { cwd: SCRIPTS_DIR });
  },

  async patientContextAudit() {
    await run("patient-context audit", tools.scriptsTsx, ["src/patient-context-audit.ts"], { cwd: SCRIPTS_DIR });
  },

  async designAudit() {
    await run("design audit", tools.scriptsTsx, ["src/design-audit.ts"], { cwd: SCRIPTS_DIR });
  },

  async smoke() {
    await prepareApiReport("fixture Playwright smoke", "playwright-report-smoke");
    await run("fixture Playwright smoke", tools.apiPlaywright, ["test"], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright smoke", "playwright-report-smoke", "http://localhost:19558");
  },

  async design() {
    await prepareApiReport("fixture Playwright design", "playwright-report-design");
    await run("fixture Playwright design", tools.apiPlaywright, ["test", "--config", "playwright.design.config.ts"], {
      cwd: API_DIR,
    });
    await writeApiReportMetadata("fixture Playwright design", "playwright-report-design", "http://localhost:19560");
  },

  async designBugs() {
    await prepareApiReport("fixture Playwright design-bug guard", "playwright-report-layout-bugs");
    await run("fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright design-bug guard", "playwright-report-layout-bugs", "http://localhost:19561");
  },

  async diagnostic() {
    await prepareApiReport("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic");
    await run("fixture Playwright diagnostic smoke screen", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.diagnostic.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic", "http://localhost:19562");
  },

  async allDrugs() {
    await prepareApiReport("fixture Playwright all-drugs layout", "playwright-report-all-drugs");
    await run("fixture Playwright all-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.all-drugs.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright all-drugs layout", "playwright-report-all-drugs", "http://localhost:19559");
  },

  async editedDrugs() {
    await prepareApiReport("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs");
    await run("fixture Playwright edited-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.edited-drugs.config.ts",
    ], { cwd: API_DIR, env: editedDrugSlugsEnv() });
    await writeApiReportMetadata("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs", "http://localhost:19561");
  },

  async contentWorkflowUnit() {
    await run("source-backed content workflow unit tests", tools.scriptsVitest, [
      "run",
      "--config",
      "vitest.config.ts",
      "src/source-review-policy.test.ts",
      "src/source-review-workflow.test.ts",
      "src/source-review-coverage.test.ts",
      "src/source-review-batch-completion.test.ts",
      "src/source-review-seed-trial.test.ts",
      "src/source-review-seed-batch.test.ts",
      "src/intake-candidate.test.ts",
      "src/drug-contract.test.ts",
    ], { cwd: SCRIPTS_DIR });
  },

  async unit() {
    await run("scripts unit tests", tools.scriptsVitest, ["run", "--config", "vitest.config.ts"], { cwd: SCRIPTS_DIR });
    await run("API unit tests", tools.apiVitest, ["run"], { cwd: API_DIR });
  },

  async typecheck() {
    await run("workspace TypeScript project references", tools.rootTsc, ["--build"], { cwd: ROOT });
    await run("scripts TypeScript", tools.rootTsc, ["-p", "tsconfig.json", "--noEmit"], { cwd: SCRIPTS_DIR });
    await run("API TypeScript", tools.rootTsc, ["-p", "tsconfig.json", "--noEmit"], { cwd: API_DIR });
    await run("DB TypeScript", tools.rootTsc, ["-p", "tsconfig.json", "--noEmit"], { cwd: DB_DIR });
  },

  async build() {
    await run("API build", process.execPath, ["build.mjs"], { cwd: API_DIR });
  },

  async live() {
    if (!process.env.DATABASE_URL?.trim()) {
      console.log("\n[local-checks] live API/database E2E skipped: DATABASE_URL is not set.");
      console.log("[local-checks] Set DATABASE_URL, then rerun: node scripts/run-local-checks.mjs live");
      return;
    }
    await run("live API/database Playwright", tools.apiPlaywright, ["test", "--config", "playwright.live.config.ts"], {
      cwd: API_DIR,
    });
  },
};

const modes = {
  audit: [checks.audit],
  "design:audit": [checks.designAudit],
  smoke: [checks.smoke],
  diagnostic: [checks.diagnostic],
  "smoke:diagnostic": [checks.diagnostic],
  design: [checks.design],
  "design-bugs": [checks.designBugs],
  "all-drugs": [checks.allDrugs],
  "edited-drugs": [checks.editedDrugs],
  unit: [checks.unit],
  typecheck: [checks.typecheck],
  build: [checks.build],
  live: [checks.live],
  content: [
    checks.contentWorkflowUnit,
    checks.contentCoverage,
    checks.contentReview,
    checks.contentApplyDryRun,
    checks.validateSnapshot,
    checks.badgeAudit,
    checks.patientContextAudit,
    checks.audit,
    checks.designBugs,
  ],
  "content-edited": [
    checks.contentWorkflowUnit,
    checks.contentCoverage,
    checks.contentReview,
    checks.contentApplyDryRun,
    checks.validateSnapshot,
    checks.badgeAudit,
    checks.patientContextAudit,
    checks.audit,
    checks.editedDrugs,
  ],
  "content-full": [
    checks.unit,
    checks.contentCoverage,
    checks.contentReview,
    checks.contentApplyDryRun,
    checks.validateSnapshot,
    checks.badgeAudit,
    checks.patientContextAudit,
    checks.audit,
    checks.designBugs,
    checks.allDrugs,
  ],
  fast: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.smoke,
    checks.diagnostic,
    checks.designBugs,
  ],
  core: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.smoke,
    checks.diagnostic,
    checks.designBugs,
  ],
  verify: [
    checks.audit,
    checks.designAudit,
    checks.designBugs,
    checks.typecheck,
    checks.unit,
    checks.smoke,
    checks.diagnostic,
    checks.design,
    checks.allDrugs,
    checks.build,
  ],
};

function printUsage() {
  console.log(`Usage: node scripts/run-local-checks.mjs <mode>

Modes:
  fast          High-yield local checks: audits, typecheck, unit, fixture smoke, and design-bug guard.
  core          Alias for fast.
  smoke         Fixture Playwright smoke suite; no DATABASE_URL needed.
  diagnostic    Diagnostic smoke screen for structural causes behind design-looking bugs.
  design        Fixture design Playwright suite; no DATABASE_URL needed.
  design-bugs   Fast geometry guard for design-like structural bugs.
  all-drugs     Fixture all-drug layout sweep; no DATABASE_URL needed.
  edited-drugs  Fixture layout sweep for recently edited drugs; no DATABASE_URL needed.
  unit          Scripts and API unit tests.
  typecheck     Root, scripts, API, and DB TypeScript checks.
  audit         Project audit.
  design:audit  Static design audit.
  build         API production build.
  live          Live API/database Playwright suite; skips if DATABASE_URL is missing.
  content       Content workflow gates: unit, source review, apply dry-run, snapshot/badge/patient audits, project audit, and design-bug guard.
  content-edited Fast edited-content gate: source workflow unit tests, source review, apply dry-run, snapshot/badge/patient audits, project audit, and edited-drug layout.
  content-full  Content gates plus the fixture all-drug layout sweep.
  verify        Local full verification without global pnpm.`);
}

const mode = process.argv[2] ?? "verify";

if (mode === "--help" || mode === "-h" || !modes[mode]) {
  printUsage();
  process.exit(mode === "--help" || mode === "-h" ? 0 : 1);
}

try {
  for (const check of modes[mode]) {
    await check();
  }
  console.log(`\n[local-checks] ${mode} complete.`);
} catch (err) {
  console.error(`\n[local-checks] ${mode} failed.`);
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
