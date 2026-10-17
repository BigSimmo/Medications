import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  VERIFY_CI_STAMP_RELATIVE_PATH,
  VERIFY_CI_STAMP_SCHEMA_VERSION,
  VERIFY_CI_STEP_VERSION,
  VERIFY_CI_STEPS,
} = require("./verify-ci-config.cjs");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const started = performance.now();
const stepResults = [];

function npmCommand(args) {
  if (process.platform === "win32") return { command: "cmd.exe", args: ["/d", "/s", "/c", "npm.cmd", ...args] };
  return { command: "npm", args };
}

function runGit(args) {
  return spawnSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  }).stdout.trim();
}

function trackedWorktreeIsClean() {
  return runGit(["status", "--porcelain", "--untracked-files=no"]) === "";
}

function dirtyTrackedFiles() {
  return runGit(["status", "--porcelain", "--untracked-files=no"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function assertTrackedWorktreeClean() {
  const dirty = dirtyTrackedFiles();
  if (dirty.length === 0) return;
  const shown = dirty.slice(0, 40).map((line) => `  ${line}`).join("\n");
  const suffix = dirty.length > 40 ? `\n  ...and ${dirty.length - 40} more tracked file(s)` : "";
  const error = new Error(
    "Tracked files are dirty, so verify:ci cannot create a clean-HEAD success stamp.\n" +
    `${shown}${suffix}\n` +
    "Commit or stash tracked changes before npm run verify:ci, or run npm run check:quick for dirty-worktree validation.",
  );
  error.exitCode = 1;
  throw error;
}

function npmVersion() {
  const { command, args } = npmCommand(["--version"]);
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  return String(result.stdout || "").trim() || "unknown";
}

// `npm ci` (the documented CI/final-preflight install) creates no pnpm
// workspace-state cache, so the repository's `verifyDepsBeforeRun: error`
// default would stop nested pnpm scripts before any gate runs. Only for an
// npm-installed tree without pnpm state, skip that one comparison; every
// verify:ci gate still runs and pnpm still never installs implicitly.
function stepEnv() {
  const modules = path.join(repoRoot, "node_modules");
  const npmInstalled = fs.existsSync(path.join(modules, ".package-lock.json"));
  const pnpmState =
    fs.existsSync(modules) &&
    fs
      .readdirSync(modules)
      .some((name) => name.startsWith(".pnpm-workspace-state"));
  if (
    !npmInstalled ||
    pnpmState ||
    process.env.pnpm_config_verify_deps_before_run
  ) {
    return process.env;
  }
  return { ...process.env, pnpm_config_verify_deps_before_run: "false" };
}

function runStep(script) {
  const stepStarted = performance.now();
  console.log(`[verify:ci] npm run ${script}`);
  const { command, args } = npmCommand(["run", script]);
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: stepEnv(),
    stdio: "inherit",
    windowsHide: true,
  });
  const seconds = ((performance.now() - stepStarted) / 1000).toFixed(1);
  const status = result.status ?? (result.error ? 1 : 0);
  stepResults.push({ error: result.error, script, seconds, status });
  console.log(`[verify:ci] ${script}: ${seconds}s`);
  if (result.error) throw new Error(`could not start npm run ${script}: ${result.error.message}`);
  if (status !== 0) {
    const error = new Error(`npm run ${script} exited with status ${status}.`);
    error.exitCode = status;
    throw error;
  }
}

function writeSuccessStamp() {
  const stampPath = path.join(repoRoot, VERIFY_CI_STAMP_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(stampPath), { recursive: true });
  const stamp = {
    schemaVersion: VERIFY_CI_STAMP_SCHEMA_VERSION,
    stepVersion: VERIFY_CI_STEP_VERSION,
    steps: VERIFY_CI_STEPS,
    head: runGit(["rev-parse", "HEAD"]),
    tree: runGit(["rev-parse", "HEAD^{tree}"]),
    verifiedAt: new Date().toISOString(),
    nodeVersion: process.version,
    npmVersion: npmVersion(),
    platform: process.platform,
    arch: process.arch,
  };
  fs.writeFileSync(stampPath, `${JSON.stringify(stamp, null, 2)}\n`);
  console.log(`[verify:ci] Wrote success stamp: ${stampPath}`);
}

function printSummary(exitCode) {
  console.log("[verify:ci] summary:");
  for (const result of stepResults) {
    const status = result.status === 0 ? "passed" : `failed (${result.status})`;
    console.log(`[verify:ci] - ${result.script}: ${status}, ${result.seconds}s`);
    if (result.error) console.log(`[verify:ci]   error: ${result.error.message}`);
  }
  console.log(`[verify:ci] total: ${((performance.now() - started) / 1000).toFixed(1)}s`);
  if (exitCode !== 0) console.log(`[verify:ci] exitCode=${exitCode}`);
}

let exitCode = 0;

try {
  assertTrackedWorktreeClean();
  for (const step of VERIFY_CI_STEPS) runStep(step);

  if (trackedWorktreeIsClean()) {
    writeSuccessStamp();
  } else {
    assertTrackedWorktreeClean();
  }
} catch (error) {
  exitCode = error.exitCode ?? 1;
  console.error(`[verify:ci] FAIL: ${error.message}`);
} finally {
  printSummary(exitCode);
}

process.exit(exitCode);
