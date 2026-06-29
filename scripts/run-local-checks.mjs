import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");
const API_DIR = path.join(ROOT, "artifacts", "api-server");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const DB_DIR = path.join(ROOT, "lib", "db");
const isWindows = process.platform === "win32";
const REPORTS_DIR = path.join(ROOT, "reports");
const LOCAL_DIR = path.join(ROOT, ".local");
const LOCAL_CHECK_LOCK_PATH = path.join(LOCAL_DIR, "local-checks.lock");
const GUIDE_SERVER_SCRIPT = path.join(API_DIR, "tests", "serve-drug-guide.mjs");
const TIMING_REPORT_PATH = path.join(REPORTS_DIR, "local-check-timings.json");
const TIMING_HISTORY_PATH = path.join(REPORTS_DIR, "local-check-timings.jsonl");
const TIMING_HISTORY_LIMIT = 200;

const skipBrowserChecks = process.env.PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE === "1";
let playwrightBrowserReady = false;
let changedFilesForCssBaseline = undefined;
let sharedFixture = null;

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
const CSS_BASELINE_EXPECTED_HASHES = {
  linux: "40bf675a6a4d42f112f722e35d128fd87f411ce5d9372d893d90975562709fc9",
  win32: "c3f23e27b3ad71561f5a207ef5a928a4618b59d16dc6137970c39a70518fe774",
};
const CSS_BASELINE_RELEVANT_PATHS = [
  ".github/workflows/ci.yml",
  "artifacts/api-server/clinical-drug-guide.html",
  "artifacts/api-server/playwright.local-config.cjs",
  "artifacts/api-server/static/drug-guide-core.js",
  "artifacts/api-server/static/drug-guide-provenance.js",
  "artifacts/api-server/static/drug-guide.css",
  "artifacts/api-server/static/drug-guide.js",
  "artifacts/api-server/tests/computed-style-baseline.mjs",
  "artifacts/api-server/tests/serve-drug-guide.mjs",
  "scripts/run-local-checks.mjs",
];
const MINUTE_MS = 60_000;
const DEFAULT_STEP_TIMEOUT_MS = readDurationEnv("LOCAL_CHECK_STEP_TIMEOUT_MS", 5 * MINUTE_MS);
const ALL_DRUGS_STEP_TIMEOUT_MS = readDurationEnv("LOCAL_CHECK_ALL_DRUGS_STEP_TIMEOUT_MS", 12 * MINUTE_MS);
const GIT_TIMEOUT_MS = readDurationEnv("LOCAL_CHECK_GIT_TIMEOUT_MS", 5_000);
const MODE_TIMEOUTS_MS = {
  "codegen-drift": 2 * MINUTE_MS,
  "codegen-drift-assertions": 1 * MINUTE_MS,
  "branch-fast": 5 * MINUTE_MS,
  audit: 10 * MINUTE_MS,
  "design:audit": 10 * MINUTE_MS,
  unit: 12 * MINUTE_MS,
  typecheck: 25 * MINUTE_MS,
  build: 15 * MINUTE_MS,
  smoke: 15 * MINUTE_MS,
  "smoke:critical": 12 * MINUTE_MS,
  diagnostic: 12 * MINUTE_MS,
  design: 20 * MINUTE_MS,
  "design:representative": 15 * MINUTE_MS,
  "design-bugs": 25 * MINUTE_MS,
  "design-bugs:fast": 12 * MINUTE_MS,
  "design-bugs:critical": 12 * MINUTE_MS,
  "design-bugs:representative": 15 * MINUTE_MS,
  "all-drugs": 35 * MINUTE_MS,
  "edited-drugs": 15 * MINUTE_MS,
  quick: 12 * MINUTE_MS,
  fast: 12 * MINUTE_MS,
  core: 12 * MINUTE_MS,
  pwa: 15 * MINUTE_MS,
  accessibility: 25 * MINUTE_MS,
  "css-baseline": 20 * MINUTE_MS,
  "design:css-baseline": 20 * MINUTE_MS,
  changed: 25 * MINUTE_MS,
  verify: 60 * MINUTE_MS,
  full: 60 * MINUTE_MS,
  preflight: 60 * MINUTE_MS,
  content: 45 * MINUTE_MS,
  "content-edited": 25 * MINUTE_MS,
  "content-full": 60 * MINUTE_MS,
};
const activeChildren = new Map();
let modeDeadlineMs = Number.POSITIVE_INFINITY;
let typecheckCompleted = false;

function readDurationEnv(name, fallbackMs) {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallbackMs;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs;
}

function truthyEnv(name) {
  return ["1", "true", "yes"].includes((process.env[name] ?? "").trim().toLowerCase());
}

function processExists(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function readLocalCheckLock() {
  if (!existsSync(LOCAL_CHECK_LOCK_PATH)) return null;
  try {
    return JSON.parse(readFileSync(LOCAL_CHECK_LOCK_PATH, "utf8"));
  } catch {
    return { pid: null, mode: "unknown", startedAt: "unknown", unreadable: true };
  }
}

function acquireLocalCheckLock(mode) {
  mkdirSync(LOCAL_DIR, { recursive: true });
  const existing = readLocalCheckLock();
  if (existing) {
    const pid = Number(existing.pid);
    if (processExists(pid)) {
      throw new Error(
        `Another local check is already running: pid ${pid}, mode ${existing.mode ?? "unknown"}, started ${existing.startedAt ?? "unknown"}. ` +
        "Wait for it to finish before starting another fixed-port check run.",
      );
    }
    console.warn(`[local-checks] removing stale local check lock for pid ${existing.pid ?? "unknown"}.`);
    try {
      unlinkSync(LOCAL_CHECK_LOCK_PATH);
    } catch {
      // If another process removed it first, the next exclusive write will decide.
    }
  }

  const token = {
    pid: process.pid,
    mode,
    startedAt: new Date().toISOString(),
  };
  try {
    writeFileSync(LOCAL_CHECK_LOCK_PATH, `${JSON.stringify(token, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if (error?.code === "EEXIST") {
      const lock = readLocalCheckLock();
      throw new Error(
        `Another local check acquired the lock first: pid ${lock?.pid ?? "unknown"}, mode ${lock?.mode ?? "unknown"}.`,
      );
    }
    throw error;
  }
  return token;
}

function releaseLocalCheckLock(token) {
  if (!token) return;
  const current = readLocalCheckLock();
  if (current?.pid !== token.pid || current?.startedAt !== token.startedAt) return;
  try {
    unlinkSync(LOCAL_CHECK_LOCK_PATH);
  } catch {
    // Stale lock cleanup on the next run is sufficient.
  }
}

function gitLines(args, { optional = false, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const result = spawnSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: timeoutMs,
  });
  if (result.error) {
    const message = result.error.code === "ETIMEDOUT"
      ? `git ${args.join(" ")} timed out after ${formatDuration(timeoutMs)}`
      : `git ${args.join(" ")} failed to start: ${result.error.message}`;
    if (optional) {
      console.warn(`[local-checks] ${message}; continuing without optional Git data.`);
      return [];
    }
    console.warn(`[local-checks] ${message}.`);
    return null;
  }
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
  if (changedFilesForCssBaseline !== undefined) return changedFilesForCssBaseline;
  const files = new Set();
  const requiredDiff = gitLines(["diff", "--name-only", "HEAD", "--"]);
  if (!requiredDiff) return (changedFilesForCssBaseline = null);
  for (const file of requiredDiff) files.add(file);

  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"]);
  if (!untracked) return (changedFilesForCssBaseline = null);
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

  changedFilesForCssBaseline = [...files].map((file) => file.replaceAll("\\", "/"));
  return changedFilesForCssBaseline;
}

function isCssBaselineRelevantPath(file) {
  return CSS_BASELINE_RELEVANT_PATHS.some((candidate) => file === candidate || file.startsWith(`${candidate}/`));
}

function currentBranchName() {
  const branch = gitLines(["rev-parse", "--abbrev-ref", "HEAD"], { optional: true })[0];
  return branch && branch !== "HEAD" ? branch : null;
}

function isFollowupBranch(branch) {
  return /^codex\/(?:backup|local-backup|spark|temporary)(?:[/-]|$)/.test(branch);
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
    return { run: false, reason: "changed files could not be determined quickly; optional CSS baseline skipped" };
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

async function fetchJson(url, timeoutMs = 5_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function fetchText(url, timeoutMs = 5_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

function fixtureUrl(baseUrl, pathname) {
  return new URL(pathname, baseUrl).toString();
}

async function verifyFixtureBaseUrl(baseUrl) {
  const url = new URL(baseUrl);
  const servedPort = Number(url.port);
  const identity = await fetchJson(fixtureUrl(baseUrl, `${LOCAL_DEV_CONFIG.identityEndpointPath}?identityCheck=${Date.now()}`));
  if (identity.projectId !== PROJECT_ID || identity.packageName !== LOCAL_DEV_CONFIG.packageName || Number(identity.port) !== servedPort) {
    throw new Error(`fixture identity mismatch at ${baseUrl}`);
  }
  const health = await fetchJson(fixtureUrl(baseUrl, `/api/healthz?identityCheck=${Date.now()}`));
  if (health.status !== LOCAL_DEV_CONFIG.expectedHealthStatus || health.projectId !== PROJECT_ID) {
    throw new Error(`fixture health mismatch at ${baseUrl}`);
  }
  const html = await fetchText(fixtureUrl(baseUrl, `/?identityCheck=${Date.now()}`));
  if (!html.includes(`data-project-id="${PROJECT_ID}"`) || !html.includes(DISPLAY_NAME)) {
    throw new Error(`fixture shell identity mismatch at ${baseUrl}`);
  }
}

async function startSharedFixture() {
  if (sharedFixture) return sharedFixture;
  const port = Number(process.env.LOCAL_CHECK_SHARED_FIXTURE_PORT ?? LOCAL_DEV_CONFIG.fixturePorts.smoke);
  const baseUrl = `http://${LOCAL_DEV_CONFIG.host}:${port}/`;

  try {
    await verifyFixtureBaseUrl(baseUrl);
    console.log(`[local-checks] reusing verified shared fixture at ${baseUrl}`);
    sharedFixture = { baseUrl, owned: false, child: null };
    return sharedFixture;
  } catch {
    // No verified fixture is already available; start a private one for this run.
  }

  console.log(`[local-checks] starting shared fixture at ${baseUrl}`);
  const child = spawn(process.execPath, [GUIDE_SERVER_SCRIPT, "--port", String(port), "--fixture"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), FIXTURE_MODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: !isWindows,
  });
  if (child.pid) activeChildren.set(child.pid, { child, label: "shared fixture server" });
  child.stdout?.on("data", (chunk) => process.stdout.write(`[shared-fixture] ${chunk}`));
  child.stderr?.on("data", (chunk) => process.stderr.write(`[shared-fixture] ${chunk}`));

  const fixtureStartupTimeoutMs = readDurationEnv("LOCAL_CHECK_FIXTURE_STARTUP_TIMEOUT_MS", 20_000);
  const deadline = performance.now() + Math.min(fixtureStartupTimeoutMs, Math.max(1_000, currentModeRemainingMs()));
  let lastVerifyError = null;
  while (performance.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`shared fixture exited before identity verification (exit ${child.exitCode})`);
    }
    try {
      await verifyFixtureBaseUrl(baseUrl);
      sharedFixture = { baseUrl, owned: true, child };
      console.log(`[local-checks] shared fixture verified at ${baseUrl}`);
      return sharedFixture;
    } catch (error) {
      lastVerifyError = error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  terminateProcessTree(child, "shared fixture server", "identity verification did not pass in time");
  const suffix = lastVerifyError instanceof Error ? ` Last probe error: ${lastVerifyError.message}` : "";
  throw new Error(`shared fixture did not verify within ${formatDuration(fixtureStartupTimeoutMs)} at ${baseUrl}.${suffix}`);
}

function stopSharedFixture() {
  if (!sharedFixture?.owned || !sharedFixture.child) return;
  terminateProcessTree(sharedFixture.child, "shared fixture server", "local checks finished");
  if (sharedFixture.child.pid) activeChildren.delete(sharedFixture.child.pid);
  sharedFixture = null;
}

function assertPlaywrightChromiumInstalled(label) {
  if (playwrightBrowserReady) return;
  const bases = [API_DIR, ROOT];
  for (const base of bases) {
    try {
      const requireFromPackage = createRequire(path.join(base, "package.json"));
      const playwrightTest = requireFromPackage("@playwright/test");
      const executablePath = playwrightTest?.chromium?.executablePath?.();
      if (executablePath && existsSync(executablePath)) {
        playwrightBrowserReady = true;
        return;
      }
    } catch {
      // Try the next package boundary.
    }
  }
  throw new Error(
    `${label} requires Playwright Chromium, but it is not installed. ` +
    "Run `npm run playwright:install` once, then rerun this check.",
  );
}

async function browserEnv(label, env = {}) {
  assertPlaywrightChromiumInstalled(label);
  const fixture = await startSharedFixture();
  return {
    ...env,
    PLAYWRIGHT_SHARED_FIXTURE_BASE_URL: fixture.baseUrl,
  };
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
    stopSharedFixture();
    try {
      releaseLocalCheckLock(localCheckLock);
    } catch {
      // Stale lock cleanup on the next run is sufficient.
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
  if (!truthyEnv("LOCAL_CHECK_USE_EDITED_DRUG_MANIFEST")) return {};
  const manifestPath = path.join(ROOT, "reports", "source-cache", "edited-drugs-manifest.json");
  if (!existsSync(manifestPath)) return {};

  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    const slugs = (parsed.slugs ?? parsed.layoutSlugs ?? parsed.editedSlugs ?? parsed.appraisedSlugs ?? [])
      .map((slug) => String(slug).trim())
      .filter(Boolean);
    return slugs.length > 0
      ? {
          EDITED_DRUG_SLUGS: [...new Set(slugs)].join(","),
          EDITED_DRUG_MAX_SLUGS: process.env.EDITED_DRUG_MAX_SLUGS ?? "12",
        }
      : {};
  } catch {
    return {};
  }
}

const checks = {
  async audit() {
    await run("project audit", tools.scriptsTsx, ["src/project-audit.ts"], { cwd: SCRIPTS_DIR });
  },

  async branchPolicy() {
    const branch = currentBranchName();
    if (!branch) {
      throw new Error("branch-fast failed: checkout is detached; a branch is required for follow-up validation.");
    }
    if (!isFollowupBranch(branch)) {
      throw new Error(
        `branch-fast failed: current branch "${branch}" is outside the allowed follow-up namespaces. ` +
          "Expected codex/backup, codex/local-backup, codex/spark, or codex/temporary (slash- or hyphen-scoped variants are also accepted).",
      );
    }
    console.log(`[local-checks] branch-fast follow-up scope passed on ${branch}`);
  },

  async branchIdentity() {
    await run("project identity guard", process.execPath, ["scripts/assert-project-identity.cjs"], { cwd: ROOT });
  },

  async branchServerOwner() {
    await run("server ownership guard", process.execPath, ["scripts/check-dev-server-ownership.cjs"], { cwd: ROOT });
  },

  async branchCrossProjectRefs() {
    await run("cross-project references guard", process.execPath, ["scripts/check-cross-project-refs.cjs"], { cwd: ROOT });
  },

  async apiSpecCodegenDriftCheck() {
    const base = process.env.LOCAL_CHECK_API_SPEC_CODEGEN_BASE || "origin/main";
    const head = process.env.LOCAL_CHECK_API_SPEC_CODEGEN_HEAD || "HEAD";
    const strictMissingRefs =
      truthyEnv("LOCAL_CHECK_API_SPEC_CODEGEN_STRICT_MISSING_REFS") ||
      truthyEnv("CI") ||
      truthyEnv("GITHUB_ACTIONS");
    const args = ["scripts/codegen-drift-check.mjs", "--base", base, "--head", head];
    if (strictMissingRefs) args.push("--strict-missing-refs");
    await run("api-spec codegen drift check", process.execPath, args, { cwd: ROOT });
  },

  async apiSpecCodegenDriftHarness() {
    await run("api-spec codegen drift harness assertions", process.execPath, ["scripts/codegen-drift-harness.mjs"], { cwd: ROOT });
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
    assertPlaywrightChromiumInstalled("computed-style CSS baseline");
    await run("computed-style CSS baseline", process.execPath, ["tests/computed-style-baseline.mjs"], {
      cwd: API_DIR,
      env: { CSS_BASELINE_EXPECTED_HASH: CSS_BASELINE_EXPECTED_HASHES[process.platform] },
    });
  },

  async smoke() {
    if (maybeSkipBrowserCheck("fixture Playwright smoke")) return;
    await prepareApiReport("fixture Playwright smoke", "playwright-report-smoke");
    const env = await browserEnv("fixture Playwright smoke");
    await run("fixture Playwright smoke", tools.apiPlaywright, ["test"], { cwd: API_DIR, env });
    await writeApiReportMetadata("fixture Playwright smoke", "playwright-report-smoke", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async smokeCritical() {
    if (maybeSkipBrowserCheck("critical fixture Playwright smoke")) return;
    await prepareApiReport("critical fixture Playwright smoke", "playwright-report-smoke-critical");
    const env = await browserEnv("critical fixture Playwright smoke");
    await run("critical fixture Playwright smoke", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.smoke-critical.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("critical fixture Playwright smoke", "playwright-report-smoke-critical", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async design() {
    if (maybeSkipBrowserCheck("fixture Playwright design")) return;
    await prepareApiReport("fixture Playwright design", "playwright-report-design");
    const env = await browserEnv("fixture Playwright design");
    await run("fixture Playwright design", tools.apiPlaywright, ["test", "--config", "playwright.design.config.ts"], {
      cwd: API_DIR,
      env,
    });
    await writeApiReportMetadata("fixture Playwright design", "playwright-report-design", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async designRepresentative() {
    if (maybeSkipBrowserCheck("representative fixture Playwright design")) return;
    await prepareApiReport("representative fixture Playwright design", "playwright-report-design");
    const env = await browserEnv("representative fixture Playwright design");
    await run("representative fixture Playwright design", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.design.config.ts",
      "--project",
      "390",
      "--project",
      "1280",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("representative fixture Playwright design", "playwright-report-design", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async accessibility() {
    if (maybeSkipBrowserCheck("fixture Playwright accessibility")) return;
    await prepareApiReport("fixture Playwright accessibility", "playwright-report-accessibility");
    const env = await browserEnv("fixture Playwright accessibility");
    await run("fixture Playwright accessibility", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.accessibility.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("fixture Playwright accessibility", "playwright-report-accessibility", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async designBugs() {
    if (maybeSkipBrowserCheck("fixture Playwright designBugs")) return;
    await prepareApiReport("fixture Playwright design-bug guard", "playwright-report-layout-bugs");
    const env = await browserEnv("fixture Playwright designBugs");
    await run("fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("fixture Playwright design-bug guard", "playwright-report-layout-bugs", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async designBugsRepresentative() {
    if (maybeSkipBrowserCheck("representative fixture Playwright designBugs")) return;
    await prepareApiReport("representative fixture Playwright design-bug guard", "playwright-report-layout-bugs");
    const env = await browserEnv("representative fixture Playwright designBugs");
    await run("representative fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs.config.ts",
      "--project",
      "mobile-390",
      "--project",
      "desktop-1280",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("representative fixture Playwright design-bug guard", "playwright-report-layout-bugs", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async designBugsFast() {
    if (maybeSkipBrowserCheck("fast fixture Playwright designBugs")) return;
    await prepareApiReport("fast fixture Playwright design-bug guard", "playwright-report-layout-bugs-fast");
    const env = await browserEnv("fast fixture Playwright designBugs");
    await run("fast fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs-fast.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("fast fixture Playwright design-bug guard", "playwright-report-layout-bugs-fast", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async quickBrowser() {
    if (maybeSkipBrowserCheck("quick fixture Playwright browser gate")) return;
    await prepareApiReport("quick fixture Playwright browser gate", "playwright-report-quick");
    const env = await browserEnv("quick fixture Playwright browser gate");
    await run("quick fixture Playwright browser gate", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.quick.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("quick fixture Playwright browser gate", "playwright-report-quick", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async designBugsCritical() {
    if (maybeSkipBrowserCheck("critical fixture Playwright designBugs")) return;
    await prepareApiReport("critical fixture Playwright design-bug guard", "playwright-report-layout-bugs-critical");
    const env = await browserEnv("critical fixture Playwright designBugs");
    await run("critical fixture Playwright design-bug guard", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.layout-bugs-critical.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("critical fixture Playwright design-bug guard", "playwright-report-layout-bugs-critical", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async diagnostic() {
    if (maybeSkipBrowserCheck("fixture Playwright diagnostic")) return;
    await prepareApiReport("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic");
    const env = await browserEnv("fixture Playwright diagnostic");
    await run("fixture Playwright diagnostic smoke screen", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.diagnostic.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("fixture Playwright diagnostic smoke screen", "playwright-report-diagnostic", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async allDrugs() {
    if (maybeSkipBrowserCheck("fixture Playwright allDrugs")) return;
    await prepareApiReport("fixture Playwright all-drugs layout", "playwright-report-all-drugs");
    const env = await browserEnv("fixture Playwright allDrugs");
    await run("fixture Playwright all-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.all-drugs.config.ts",
    ], { cwd: API_DIR, env, timeoutMs: ALL_DRUGS_STEP_TIMEOUT_MS });
    await writeApiReportMetadata("fixture Playwright all-drugs layout", "playwright-report-all-drugs", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
  },

  async editedDrugs() {
    if (maybeSkipBrowserCheck("fixture Playwright editedDrugs")) return;
    await prepareApiReport("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs");
    const env = await browserEnv("fixture Playwright editedDrugs", editedDrugSlugsEnv());
    await run("fixture Playwright edited-drugs layout", tools.apiPlaywright, [
      "test",
      "--config",
      "playwright.edited-drugs.config.ts",
    ], { cwd: API_DIR, env });
    await writeApiReportMetadata("fixture Playwright edited-drugs layout", "playwright-report-edited-drugs", env.PLAYWRIGHT_SHARED_FIXTURE_BASE_URL);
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
    typecheckCompleted = true;
  },

  async build() {
    await run("workspace build", isWindows ? "npm.cmd" : "npm", ["run", "build"], {
      cwd: ROOT,
      env: typecheckCompleted ? { LOCAL_CHECK_TYPECHECK_DONE: "1" } : {},
    });
  },

  async pwaInstallability() {
    await run("PWA installability manifest/asset checks", process.execPath, [
      "./scripts/check-pwa-installability.mjs",
      "--offline",
    ], { cwd: ROOT });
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

function preflightChecks() {
  const uiChecks = truthyEnv("LOCAL_CHECK_EXHAUSTIVE_UI")
    ? [checks.design, checks.designBugs]
    : [checks.designRepresentative, checks.designBugsRepresentative];
  return [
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
    ...uiChecks,
    checks.accessibility,
    checks.allDrugs,
    checks.cssBaseline,
    checks.build,
    checks.pwaInstallability,
  ];
}

const modes = {
  "codegen-drift": [
    checks.apiSpecCodegenDriftHarness,
    checks.apiSpecCodegenDriftCheck,
  ],
  "codegen-drift-assertions": [checks.apiSpecCodegenDriftHarness],
  pwa: [checks.pwaInstallability],
  audit: [checks.audit],
  "design:audit": [checks.designAudit],
  smoke: [checks.smoke],
  "smoke:critical": [checks.smokeCritical],
  diagnostic: [checks.diagnostic],
  "smoke:diagnostic": [checks.diagnostic],
  "css-baseline": [checks.cssBaseline],
  "design:css-baseline": [checks.cssBaseline],
  design: [checks.design],
  "design:representative": [checks.designRepresentative],
  accessibility: [checks.accessibility],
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
    checks.accessibility,
    checks.allDrugs,
  ],
  quick: [
    checks.audit,
    checks.designAudit,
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
    checks.accessibility,
    checks.editedDrugs,
    checks.cssBaseline,
    checks.pwaInstallability,
  ],
  fast: [
    checks.audit,
    checks.designAudit,
    checks.unit,
    checks.quickBrowser,
    checks.cssBaseline,
    checks.pwaInstallability,
  ],
  core: [
    checks.audit,
    checks.designAudit,
    checks.unit,
    checks.quickBrowser,
    checks.cssBaseline,
    checks.pwaInstallability,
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
    checks.accessibility,
    checks.allDrugs,
    checks.build,
    checks.pwaInstallability,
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
    checks.accessibility,
    checks.allDrugs,
    checks.build,
    checks.pwaInstallability,
  ],
  "branch-fast": [checks.branchPolicy, checks.branchIdentity, checks.branchServerOwner, checks.branchCrossProjectRefs],
  preflight: preflightChecks(),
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
  await writeFile(TIMING_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  await writeTimingHistory(report);
}

async function writeTimingHistory(report) {
  let records = [];
  try {
    const existing = await readFile(TIMING_HISTORY_PATH, "utf8");
    records = existing
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  records.push(report);
  records = records.slice(-TIMING_HISTORY_LIMIT);
  await writeFile(TIMING_HISTORY_PATH, `${records.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}

function printUsage() {
  console.log(`Usage: node scripts/run-local-checks.mjs <mode>

Modes:
  codegen-drift Contract-aware OpenAPI check-only guard for @workspace/api-spec using origin/main -> HEAD (overridable via env).
  codegen-drift-assertions  Execute strict/non-strict drift guard assertions directly.
  branch-fast   Follow-up branch guard for codex/backup, codex/local-backup, codex/spark, codex/temporary: branch scope, project identity, server ownership, and cross-project refs.
  quick         Fast everyday patch gate: audits, unit tests, quick browser gate, and optional CSS baseline.
  changed       Patch gate with full typecheck, accessibility, and capped edited-drug layout sweep.
  full          Exhaustive local verification, including content gates, full UI, accessibility, all-drugs, and build.
  preflight     Release/CI-grade de-duplicated final preflight.
  fast          Alias shape for quick: audits, unit tests, quick browser gate, and optional CSS baseline.
  core          Alias for fast.
  smoke         Fixture Playwright smoke suite; no DATABASE_URL needed.
  smoke:critical Critical fixture smoke suite for fast local iteration.
  diagnostic    Diagnostic smoke screen for structural causes behind design-looking bugs.
  design        Fixture design Playwright suite; no DATABASE_URL needed.
  design:representative  Two-viewport design suite for CI/preflight diagnostics.
  accessibility Fixture accessibility and zoom-responsive Playwright suite; no DATABASE_URL needed.
  design-bugs   Full geometry guard for design-like structural bugs.
  design-bugs:fast  Fast two-viewport combined geometry guard for daily local iteration.
  design-bugs:critical  Critical two-viewport geometry guard for fast local iteration.
  design-bugs:representative  Two-viewport run of the full geometry guard for broader diagnostics.
  css-baseline  Computed-style CSS baseline guard; skips locally unless relevant UI files changed.
  design:css-baseline Alias for css-baseline.
  pwa           Offline manifest and installability asset checks for the static app metadata.
  all-drugs     Fixture all-drug layout sweep; no DATABASE_URL needed.
  edited-drugs  Fixture layout sweep for recently edited drugs; no DATABASE_URL needed.
  unit          Scripts and API unit tests.
  typecheck     Root, scripts, API, and DB TypeScript checks.
  audit         Project audit.
  design:audit  Static design audit.
  build         Workspace production build.
  live          Live API/database Playwright suite; skips if DATABASE_URL is missing.
  content       Content workflow gates: unit, source review, apply dry-run, snapshot/badge/patient audits, project audit, and design-bug guard.
  content-edited Fast edited-content gate: source workflow unit tests, source review, apply dry-run, snapshot/badge/patient audits, project audit, and edited-drug layout.
  content-full  Content gates plus accessibility and the fixture all-drug layout sweep.
  verify        Local full verification without global pnpm.`);
}

const mode = process.argv[2] ?? "verify";

if (mode === "--help" || mode === "-h" || !modes[mode]) {
  printUsage();
  process.exit(mode === "--help" || mode === "-h" ? 0 : 1);
}

let localCheckLock = null;
let requestedExitCode = 0;

try {
  const runStarted = performance.now();
  const modeTimeoutMs = readDurationEnv("LOCAL_CHECK_MODE_TIMEOUT_MS", MODE_TIMEOUTS_MS[mode] ?? 45 * MINUTE_MS);
  modeDeadlineMs = runStarted + modeTimeoutMs;
  const startedAt = new Date().toISOString();
  localCheckLock = acquireLocalCheckLock(mode);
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
  requestedExitCode = 1;
} finally {
  stopSharedFixture();
  releaseLocalCheckLock(localCheckLock);
}

if (requestedExitCode !== 0) process.exit(requestedExitCode);
