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

function runStep(script) {
  const stepStarted = performance.now();
  console.log(`[verify:ci] npm run ${script}`);
  const { command, args } = npmCommand(["run", script]);
  const result = spawnSync(command, args, {
    cwd: repoRoot,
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
  for (const step of VERIFY_CI_STEPS) runStep(step);

  if (trackedWorktreeIsClean()) {
    writeSuccessStamp();
  } else {
    console.warn("[verify:ci] Passed, but tracked files are dirty; success stamp was not written.");
  }
} catch (error) {
  exitCode = error.exitCode ?? 1;
  console.error(`[verify:ci] FAIL: ${error.message}`);
} finally {
  printSummary(exitCode);
}

process.exit(exitCode);
