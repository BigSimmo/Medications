import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_ROOT = "C:\\Dev\\Apps\\Medications";
const EXPECTED_REMOTE = "https://github.com/BigSimmo/Medications.git";
const EXPECTED_BRANCH = "main";
const MANAGED_PRE_PUSH_MARKER = "medications managed pre-push guard";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === "true";

const failures = [];
const warnings = [];

function normalizePath(value) {
  return path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function normalizeRemote(value) {
  return value.trim().replace(/\/+$/, "");
}

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function git(args, options = {}) {
  try {
    return execFileSync("git", args, {
      cwd: PROJECT_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", options.silent ? "ignore" : "pipe"],
    }).trim();
  } catch (error) {
    if (options.allowFailure) return "";
    throw error;
  }
}

function checkRepositoryShape() {
  if (normalizePath(process.cwd()) !== normalizePath(EXPECTED_ROOT)) {
    fail(`Current directory must be ${EXPECTED_ROOT}; found ${process.cwd()}.`);
  }

  const repoRoot = git(["rev-parse", "--show-toplevel"]);
  if (normalizePath(repoRoot) !== normalizePath(PROJECT_ROOT)) {
    fail(`Git root ${repoRoot} does not match script project root ${PROJECT_ROOT}.`);
  }

  if (process.platform === "win32") {
    if (normalizePath(PROJECT_ROOT) !== normalizePath(EXPECTED_ROOT)) {
      fail(`Repository must live at ${EXPECTED_ROOT}; current path is ${PROJECT_ROOT}.`);
    }
  } else if (!IS_GITHUB_ACTIONS) {
    warn(`Skipping Windows path check outside Windows. Expected local path is ${EXPECTED_ROOT}.`);
  }

  const remotes = git(["remote"]).split(/\r?\n/).filter(Boolean);
  const hasRemote = remotes.length > 0;
  if (!hasRemote) {
    warn(`No Git remote is configured yet. Add origin ${EXPECTED_REMOTE} before the first push.`);
  } else if (remotes.length !== 1 || remotes[0] !== "origin") {
    fail(`Expected either no remote or exactly one remote named origin; found ${remotes.join(", ")}.`);
  }

  const remoteUrl = hasRemote ? git(["remote", "get-url", "origin"], { allowFailure: true }) : "";
  if (hasRemote && normalizeRemote(remoteUrl) !== normalizeRemote(EXPECTED_REMOTE)) {
    fail(`origin must be ${EXPECTED_REMOTE}; found ${remoteUrl || "none"}.`);
  }

  const branch = git(["branch", "--show-current"]);
  if (branch !== EXPECTED_BRANCH) {
    fail(`Current branch must be ${EXPECTED_BRANCH}; found ${branch || "detached HEAD"}.`);
  }

  const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { allowFailure: true });
  if (!hasRemote && !upstream) {
    warn(`Branch ${EXPECTED_BRANCH} has no upstream yet. Set origin/${EXPECTED_BRANCH} after the GitHub repository is created.`);
  } else if (upstream !== `origin/${EXPECTED_BRANCH}`) {
    fail(`Branch upstream must be origin/${EXPECTED_BRANCH}; found ${upstream || "none"}.`);
  }
}

function checkGitBoundaries() {
  const submodules = git(["submodule", "status", "--recursive"], { allowFailure: true });
  if (submodules.trim()) {
    fail("Submodules are not allowed in this standalone repository.");
  }

  const worktreeLines = git(["worktree", "list", "--porcelain"])
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  if (worktreeLines.length !== 1 || normalizePath(worktreeLines[0]) !== normalizePath(PROJECT_ROOT)) {
    fail(`Expected exactly one worktree at ${PROJECT_ROOT}; found ${worktreeLines.join(", ") || "none"}.`);
  }

  const gitDir = path.resolve(PROJECT_ROOT, git(["rev-parse", "--git-dir"]));
  for (const hookName of ["post-commit", "post-merge", "pre-push"]) {
    const hookPath = path.join(gitDir, "hooks", hookName);
    if (existsSync(hookPath)) {
      if (hookName === "pre-push") {
        const hookText = readFileSync(hookPath, "utf8");
        if (hookText.includes(MANAGED_PRE_PUSH_MARKER) && hookText.includes("scripts/git-pre-push-guard.cjs")) continue;
      }
      fail(`Active Git hook is not allowed: .git/hooks/${hookName}.`);
    }
  }

  const skipDirs = new Set([".git", "node_modules", ".cache", "dist", "playwright-report", "test-results"]);
  const nestedGit = [];
  const stack = [PROJECT_ROOT];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (skipDirs.has(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (existsSync(path.join(fullPath, ".git"))) {
        nestedGit.push(path.relative(PROJECT_ROOT, fullPath).replace(/\\/g, "/"));
        continue;
      }
      stack.push(fullPath);
    }
  }
  if (nestedGit.length) {
    fail(`Nested Git repositories are not allowed: ${nestedGit.join(", ")}.`);
  }
}

function checkTrackedFiles() {
  const files = git(["ls-files", "-z"])
    .split("\0")
    .filter(Boolean)
    .map((file) => file.replace(/\\/g, "/"));

  const blocked = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    const base = path.posix.basename(lower);
    const isEnv = (base === ".env" || base.startsWith(".env.")) && base !== ".env.example";
    const isDatabaseDump =
      lower.endsWith(".sql.gz") ||
      lower.endsWith(".dump") ||
      lower.endsWith(".backup") ||
      lower.endsWith("database-dump.sql.gz") ||
      (lower.endsWith(".sql") && !/^deploy\/[^/]+\.sql$/.test(lower));
    const isBuildArtifact =
      lower === "node_modules" ||
      lower.startsWith("node_modules/") ||
      lower === ".tools" ||
      lower.startsWith(".tools/") ||
      lower === "dist" ||
      lower.startsWith("dist/") ||
      lower.includes("/dist/") ||
      lower.endsWith(".tsbuildinfo") ||
      lower.startsWith("playwright-report") ||
      lower.includes("/playwright-report") ||
      lower.startsWith("test-results") ||
      lower.includes("/test-results") ||
      lower === "coverage" ||
      lower.startsWith("coverage/");

    if (isEnv || isDatabaseDump || isBuildArtifact) blocked.push(file);
  }
  if (blocked.length) {
    fail(`Tracked secret/database/build artifacts are not allowed: ${blocked.join(", ")}.`);
  }
}

function isTextCandidate(file) {
  return /\.(md|txt|json|yml|yaml|ps1|mjs|js|ts|tsx|html|css|env|gitignore|gitattributes|npmrc)$/i.test(file);
}

function checkStaleReferences() {
  const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  const stalePatternSources = [
    ["BigSimmo", "/", "prescribing"].join(""),
    ["prescribing", "\\.git"].join(""),
    ["prescribing-main", "\\.zip"].join(""),
    ["github", "sync"].join("-"),
    ["clinical-drug-guide", "smart-intake"].join("-"),
  ];
  const stalePatterns = stalePatternSources.map((source) => new RegExp(source, "i"));
  const findings = [];

  for (const file of files) {
    const normalized = file.replace(/\\/g, "/");
    if (normalized === ".project-boundary.json") continue;
    if (!isTextCandidate(normalized)) continue;
    const fullPath = path.join(PROJECT_ROOT, file);
    if (!existsSync(fullPath) || statSync(fullPath).size > 2_000_000) continue;
    const text = readFileSync(fullPath, "utf8");
    for (const pattern of stalePatterns) {
      if (pattern.test(text)) {
        findings.push(`${normalized}: ${pattern.source}`);
      }
    }
  }

  if (findings.length) {
    fail(`Stale old-repository references found: ${findings.join("; ")}.`);
  }
}

checkRepositoryShape();
checkGitBoundaries();
checkTrackedFiles();
checkStaleReferences();

for (const message of warnings) {
  console.warn(`[repo-audit] warning: ${message}`);
}

if (failures.length) {
  console.error("\nRepository isolation audit failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Repository isolation audit passed.");
