import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");
const API_DIR = path.join(ROOT, "artifacts", "api-server");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const DB_DIR = path.join(ROOT, "lib", "db");
const isWindows = process.platform === "win32";
const REPORTS_DIR = path.join(ROOT, "reports");

const skipBrowserChecks = process.env.PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE === "1";

function maybeSkipBrowserCheck(label) {
  if (!skipBrowserChecks) return false;
  console.log(`\n[local-checks] ${label} skipped: PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE=1 in restricted environment.`);
  return true;
}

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

const PROJECT_ID = LOCAL_DEV_CONFIG.projectId;
const DISPLAY_NAME = LOCAL_DEV_CONFIG.displayName;
const CSS_BASELINE_EXPECTED_HASH = "2bbb7aa7d757674ee0fa269b2d06bb6a26e682253704f49afb9fc06a8a43c278";
const CSS_BASELINE_RELEVANT_PATHS = [
  ".github/workflows/ci.yml",
  "artifacts/api-server/clinical-drug-guide.html",
  "artifacts/api-server/playwright.local-config.cjs",
  "artifacts/api-server/static/drug-guide-core.js",
  "artifacts/api-server/static/drug-guide.css",
  "artifacts/api-server/static/drug-guide.js",
  "artifacts/api-server/tests/computed-style-baseline.mjs",
  "artifacts/api-server/tests/serve-drug-guide.mjs",
  "scripts/run-local-checks.mjs",
];
const MINUTE_MS = 60_000;
const DEFAULT_STEP_TIMEOUT_MS = readDurationEnv("LOCAL_CHECK_STEP_TIMEOUT_MS", 20 * MINUTE_MS);
const MODE_TIMEOUTS_MS = {
  quick: 20 * MINUTE_MS,
  fast: 20 * MINUTE_MS,
  core: 20 * MINUTE_MS,
  "css-baseline": 20 * MINUTE_MS,
  "design:css-baseline": 20 * MINUTE_MS,
  changed: 25 * MINUTE_MS,
  verify: 90 * MINUTE_MS,
  full: 90 * MINUTE_MS,
  preflight: 90 * MINUTE_MS,
  content: 60 * MINUTE_MS,
  "content-edited": 40 * MINUTE_MS,
  "content-full": 90 * MINUTE_MS,
};
const activeChildren = new Map();
let modeDeadlineMs = Number.POSITIVE_INFINITY;

function readDurationEnv(name, fallbackMs) {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallbackMs;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs;
}

function truthyEnv(name) {
  return ["1", "true", "yes"].includes((process.env[name] ?? "").trim().toLowerCase());
}

function gitLines(args, { optional = false } = {}) {
  const result = spawnSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) return optional ? [] : null;
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function gitRefExists(ref) {
  const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    cwd: ROOT,
    stdio: "ignore",
  });
  return result.status === 0;
}

function collectChangedFilesForCssBaseline() {
  const files = new Set();
  const requiredDiff = gitLines(["diff", "--name-only", "HEAD", "--"]);
  if (!requiredDiff) return null;
  for (const file of requiredDiff) files.add(file);

  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"]);
  if (!untracked) return null;
  for (const file of untracked) files.add(file);

  const upstream = gitLines(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], {
    optional: true,
  })[0];
  if (upstream) {
    for (const file of gitLines(["diff", "--name-only", `${upstream}...HEAD`, "--"], { optional: true })) {
      files.add(file);
    }
  } else if (gitRefExists("origin/main")) {
    const branch = gitLines(["rev-parse", "--abbrev-ref", "HEAD"], { optional: true })[0];
    if (branch && branch !== "main") {
      for (const file of gitLines(["diff", "--name-only", "origin/main...HEAD", "--"], { optional: true })) {
        files.add(file);
      }
    }
  }

  return [...files].map((file) => file.replaceAll("\\", "/"));
}

function isCssBaselineRelevantPath(file) {
  return CSS_BASELINE_RELEVANT_PATHS.some((candidate) => file === candidate || file.startsWith(`${candidate}/`));
}

function cssBaselineDecision() {
  if (truthyEnv("LOCAL_CHECK_FORCE_CSS_BASELINE") || truthyEnv("CSS_BASELINE_FORCE")) {
    return { run: true, reason: "forced by environment" };
  }
  if (truthyEnv("CI") || truthyEnv("GITHUB_ACTIONS")) {
    return { run: true, reason: "running in CI" };
  }

  const changedFiles = collectChangedFilesForCssBaseline();
  if (!changedFiles) {
    return { run: true, reason: "changed files could not be determined" };
  }

  const matched = changedFiles.filter(isCssBaselineRelevantPath);
  if (matched.length > 0) {
    return { run: true, reason: `relevant changes detected: ${matched.join(", ")}` };
  }

  return { run: false, reason: "no relevant CSS, markup, static UI, baseline, runner, or CI changes detected" };
}

function currentModeRemainingMs() {
  return modeDeadlineMs - performance.now();
}

function terminateProcessTree(child, label, reason) {
  if (!child.pid) return;
  console.error(`[local-checks] terminating ${label} (pid ${child.pid}): ${reason}`);
  if (isWindows) {
    spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try { child.kill("SIGTERM"); } catch { /* noop */ }
  }
  setTimeout(() => {
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* noop */ }
  }, 5_000).unref();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    for (const { child, label } of activeChildren.values()) {
      terminateProcessTree(child, label, `received ${signal}`);
    }
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}

function run(label, command, args, options = {}) {
  const cwd = options.cwd ?? ROOT;
  const env = { ...process.env, ...(options.env ?? {}) };
  const invocation = commandInvocation(command, args);
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_STEP_TIMEOUT_MS, currentModeRemainingMs());
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new Error(`${label} skipped because the ${mode} time budget is exhausted.`));
  }
  console.log(`\n[local-checks] ${label}`);
  console.log(`[local-checks] cwd: ${cwd}`);
  console.log(`[local-checks] timeout: ${formatDuration(timeoutMs)}`);

  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env,
      stdio: "inherit",
      shell: false,
      detached: !isWindows,
    });
    if (child.pid) activeChildren.set(child.pid, { child, label });
    const timeout = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(child, label, `exceeded ${formatDuration(timeoutMs)}`);
    }, timeoutMs);
    timeout.unref();

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (child.pid) activeChildren.delete(child.pid);
      reject(error);
    });
    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (child.pid) activeChildren.delete(child.pid);
      if (timedOut) reject(new Error(`${label} timed out after ${formatDuration(timeoutMs)}`));
      else if (code === 0) resolve();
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
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      return;
    } catch (error) {
      if (attempt === 5) throw error;
      if (!["EBUSY", "ENOTEMPTY", "EPERM"].includes(error?.code)) throw error;
      await delay(250 * attempt);
    }
  }
}

function stopOwnedFixtureServers() {
  if (!isWindows) return;

  const ports = [...new Set(Object.values(LOCAL_DEV_CONFIG.fixturePorts).map(Number).filter(Number.isInteger))];
  if (ports.length === 0) return;

  const script = `
$ports = $env:MEDICATIONS_FIXTURE_PORTS -split "," | ForEach-Object { [int]$_ }
$ScriptPath = $env:MEDICATIONS_FIXTURE_SERVER_SCRIPT
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } | ForEach-Object {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"
  if ($proc.CommandLine -like "*$ScriptPath*") {
    Write-Output "stopping PID $($_.OwningProcess) on port $($_.LocalPort)"
    Stop-Process -Id $_.OwningProcess -Force
  }
}
`;
  const result = spawnSync("powershell", [
    "-NoProfile",
    "-Command",
    script,
  ], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      MEDICATIONS_FIXTURE_PORTS: ports.join(","),
      MEDICATIONS_FIXTURE_SERVER_SCRIPT: path.join(API_DIR, "tests", "serve-drug-guide.mjs"),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const output = String(result.stdout || "").trim();
  if (output) console.log(`[local-checks] ${output.replace(/\r?\n/g, "\n[local-checks] ")}`);
  if ((result.status ?? 0) !== 0) {
    const stderr = String(result.stderr || "").trim();
    throw new Error(`Could not clear owned fixture servers.${stderr ? ` ${stderr}` : ""}`);
  }
}

async function prepareApiReport(label, reportFolder) {
  console.log(`[local-checks] clearing stale Playwright artifacts for ${label}`);
  stopOwnedFixtureServers();
  await removeUnder(API_DIR, reportFolder);
  await removeUnder(API_DIR, "test-results");
}

async function writeApiReportMetadata(label, reportFolder, testedUrl) {
  const reportDir = path.join(API_DIR, reportFolder);
  await mkdir(reportDir, { recursive: true });
  const metadata = {
    projectId: PROJECT_ID,
    displayName: DISPLAY_NAME,
    identityEndpoint: LOCAL_DEV_CONFIG.identityEndpointPath,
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

  async cssBaseline() {
    if (maybeSkipBrowserCheck("computed-style CSS baseline")) return;
    const decision = cssBaselineDecision();
    if (!decision.run) {
      console.log(`\n[local-checks] computed-style CSS baseline skipped: ${decision.reason}.`);
      console.log("[local-checks] Set LOCAL_CHECK_FORCE_CSS_BASELINE=1 to run it anyway.");
      return;
    }
    console.log(`\n[local-checks] computed-style CSS baseline selected: ${decision.reason}.`);
    await run("computed-style CSS baseline", process.execPath, ["tests/computed-style-baseline.mjs"], {
      cwd: API_DIR,
      env: { CSS_BASELINE_EXPECTED_HASH },
    });
  },

  async smoke() {
    if (maybeSkipBrowserCheck("fixture Playwright smoke")) return;
    await prepareApiReport("fixture Playwright smoke", "playwright-report-smoke");
    await run("fixture Playwright smoke", tools.apiPlaywright, ["test"], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright smoke", "playwright-report-smoke", LOCAL_DEV_CONFIG.fixtureUrls.smoke);
  },

  async smokeCritical() {
    if (maybeSkipBrowserCheck("critical fixture Playwright smoke")) return;
    await prepareApiReport("critical fixture Playwright smoke", "playwright-report-smoke-critical");
    await run("critical fixture Playwright smoke", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.smoke-critical.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("critical fixture Playwright smoke", "playwright-report-smoke-critical", LOCAL_DEV_CONFIG.fixtureUrls.smoke);
  },

  async design() {
    if (maybeSkipBrowserCheck("fixture Playwright design")) return;
    await prepareApiReport("fixture Playwright design", "playwright-report-design");
    await run("fixture Playwright design", tools.apiPlaywright, ["test", "--config", "playwright.design.config.ts"], {
      cwd: API_DIR,
    });
    await writeApiReportMetadata("fixture Playwright design", "playwright-report-design", LOCAL_DEV_CONFIG.fixtureUrls.design);
  },

  async designBugs() {
    if (maybeSkipBrowserCheck("fixture Playwright designBugs")) return;
    await prepareApiReport("fixture Playwright design-bug guard", "playwright-report-layout-bugs");
    await run("fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright design-bug guard", "playwright-report-layout-bugs", LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs);
  },

  async designBugsRepresentative() {
    if (maybeSkipBrowserCheck("representative fixture Playwright designBugs")) return;
    await prepareApiReport("representative fixture Playwright design-bug guard", "playwright-report-layout-bugs");
    await run("representative fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs.config.ts",
      "--project",
      "mobile-390",
      "--project",
      "desktop-1280",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("representative fixture Playwright design-bug guard", "playwright-report-layout-bugs", LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs);
  },

  async designBugsFast() {
    if (maybeSkipBrowserCheck("fast fixture Playwright designBugs")) return;
    await prepareApiReport("fast fixture Playwright design-bug guard", "playwright-report-layout-bugs-fast");
    await run("fast fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs-fast.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fast fixture Playwright design-bug guard", "playwright-report-layout-bugs-fast", LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs);
  },

  async quickBrowser() {
    if (maybeSkipBrowserCheck("quick fixture Playwright browser gate")) return;
    await prepareApiReport("quick fixture Playwright browser gate", "playwright-report-quick");
    await run("quick fixture Playwright browser gate", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.quick.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("quick fixture Playwright browser gate", "playwright-report-quick", LOCAL_DEV_CONFIG.fixtureUrls.smoke);
  },

  async designBugsCritical() {
    if (maybeSkipBrowserCheck("critical fixture Playwright designBugs")) return;
    await prepareApiReport("critical fixture Playwright design-bug guard", "playwright-report-layout-bugs-critical");
    await run("critical fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs-critical.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("critical fixture Playwright design-bug guard", "playwright-report-layout-bugs-critical", LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs);
  },

  async diagnostic() {
    if (maybeSkipBrowserCheck("fixture Playwright diagnostic")) return;
    await prepareApiReport("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic");
    await run("fixture Playwright diagnostic smoke screen", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.diagnostic.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic", LOCAL_DEV_CONFIG.fixtureUrls.diagnostic);
  },

  async allDrugs() {
    if (maybeSkipBrowserCheck("fixture Playwright allDrugs")) return;
    await prepareApiReport("fixture Playwright all-drugs layout", "playwright-report-all-drugs");
    await run("fixture Playwright all-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.all-drugs.config.ts",
    ], { cwd: API_DIR });
    await writeApiReportMetadata("fixture Playwright all-drugs layout", "playwright-report-all-drugs", LOCAL_DEV_CONFIG.fixtureUrls.allDrugs);
  },

  async editedDrugs() {
    if (maybeSkipBrowserCheck("fixture Playwright editedDrugs")) return;
    await prepareApiReport("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs");
    await run("fixture Playwright edited-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.edited-drugs.config.ts",
    ], { cwd: API_DIR, env: editedDrugSlugsEnv() });
    await writeApiReportMetadata("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs", LOCAL_DEV_CONFIG.fixtureUrls.editedDrugs);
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
    if (maybeSkipBrowserCheck("fixture Playwright live")) return;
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

const checkNames = new Map(Object.entries(checks).map(([name, fn]) => [fn, name]));

const modes = {
  audit: [checks.audit],
  "design:audit": [checks.designAudit],
  smoke: [checks.smoke],
  "smoke:critical": [checks.smokeCritical],
  diagnostic: [checks.diagnostic],
  "smoke:diagnostic": [checks.diagnostic],
  "css-baseline": [checks.cssBaseline],
  "design:css-baseline": [checks.cssBaseline],
  design: [checks.design],
  "design-bugs": [checks.designBugs],
  "design-bugs:fast": [checks.designBugsFast],
  "design-bugs:critical": [checks.designBugsCritical],
  "design-bugs:representative": [checks.designBugsRepresentative],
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
  quick: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.quickBrowser,
    checks.cssBaseline,
  ],
  changed: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.smokeCritical,
    checks.designBugsFast,
    checks.editedDrugs,
    checks.cssBaseline,
  ],
  fast: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.quickBrowser,
    checks.cssBaseline,
  ],
  core: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.quickBrowser,
    checks.cssBaseline,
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
  full: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.contentCoverage,
    checks.contentReview,
    checks.contentApplyDryRun,
    checks.validateSnapshot,
    checks.badgeAudit,
    checks.patientContextAudit,
    checks.smoke,
    checks.diagnostic,
    checks.design,
    checks.designBugs,
    checks.allDrugs,
    checks.build,
  ],
  preflight: [
    checks.audit,
    checks.designAudit,
    checks.typecheck,
    checks.unit,
    checks.contentCoverage,
    checks.contentReview,
    checks.contentApplyDryRun,
    checks.validateSnapshot,
    checks.badgeAudit,
    checks.patientContextAudit,
    checks.smoke,
    checks.diagnostic,
    checks.design,
    checks.designBugs,
    checks.allDrugs,
    checks.build,
  ],
};

function formatDuration(ms) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainingSeconds}s`;
}

async function writeTimingReport({ mode, startedAt, endedAt, totalMs, status, error, checks }) {
  await mkdir(REPORTS_DIR, { recursive: true });
  const report = {
    projectId: PROJECT_ID,
    displayName: DISPLAY_NAME,
    mode,
    status,
    startedAt,
    endedAt,
    totalMs: Math.round(totalMs),
    total: formatDuration(totalMs),
    error,
    checks,
  };
  await writeFile(path.join(REPORTS_DIR, "local-check-timings.json"), `${JSON.stringify(report, null, 2)}\n`);
}

function printUsage() {
  console.log(`Usage: node scripts/run-local-checks.mjs <mode>

Modes:
  quick         Fast everyday patch gate: audits, typecheck, unit, critical smoke, and fast design-bug guard.
  changed       Fast patch gate plus edited-drug layout sweep.
  full          Exhaustive local verification, including content gates, full UI, all-drugs, and build.
  preflight     Release/CI-grade de-duplicated final preflight.
  fast          High-yield local checks: audits, typecheck, unit, critical fixture smoke, and critical design-bug guard.
  core          Alias for fast.
  smoke         Fixture Playwright smoke suite; no DATABASE_URL needed.
  smoke:critical Critical fixture smoke suite for fast local iteration.
  diagnostic    Diagnostic smoke screen for structural causes behind design-looking bugs.
  design        Fixture design Playwright suite; no DATABASE_URL needed.
  design-bugs   Full geometry guard for design-like structural bugs.
  design-bugs:fast  Fast two-viewport combined geometry guard for daily local iteration.
  design-bugs:critical  Critical two-viewport geometry guard for fast local iteration.
  design-bugs:representative  Two-viewport run of the full geometry guard for broader diagnostics.
  css-baseline  Computed-style CSS baseline guard; skips locally unless relevant UI files changed.
  design:css-baseline Alias for css-baseline.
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
  const runStarted = performance.now();
  const modeTimeoutMs = readDurationEnv("LOCAL_CHECK_MODE_TIMEOUT_MS", MODE_TIMEOUTS_MS[mode] ?? 45 * MINUTE_MS);
  modeDeadlineMs = runStarted + modeTimeoutMs;
  const startedAt = new Date().toISOString();
  const timingRecords = [];
  let status = "passed";
  let errorMessage = null;
  console.log(`[local-checks] ${mode} time budget: ${formatDuration(modeTimeoutMs)}`);

  for (const check of modes[mode]) {
    const checkName = checkNames.get(check) ?? "unknown";
    const checkStarted = performance.now();
    const checkStartedAt = new Date().toISOString();
    try {
      await check();
      const durationMs = performance.now() - checkStarted;
      const record = {
        name: checkName,
        status: "passed",
        startedAt: checkStartedAt,
        endedAt: new Date().toISOString(),
        durationMs: Math.round(durationMs),
        duration: formatDuration(durationMs),
      };
      timingRecords.push(record);
      console.log(`[local-checks] timing ${checkName}: ${record.duration}`);
    } catch (err) {
      const durationMs = performance.now() - checkStarted;
      const record = {
        name: checkName,
        status: "failed",
        startedAt: checkStartedAt,
        endedAt: new Date().toISOString(),
        durationMs: Math.round(durationMs),
        duration: formatDuration(durationMs),
      };
      timingRecords.push(record);
      status = "failed";
      errorMessage = err instanceof Error ? err.message : String(err);
      await writeTimingReport({
        mode,
        startedAt,
        endedAt: new Date().toISOString(),
        totalMs: performance.now() - runStarted,
        status,
        error: errorMessage,
        checks: timingRecords,
      });
      throw err;
    }
  }
  await writeTimingReport({
    mode,
    startedAt,
    endedAt: new Date().toISOString(),
    totalMs: performance.now() - runStarted,
    status,
    error: errorMessage,
    checks: timingRecords,
  });
  console.log(`\n[local-checks] ${mode} complete.`);
} catch (err) {
  console.error(`\n[local-checks] ${mode} failed.`);
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
