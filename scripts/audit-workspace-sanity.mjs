import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const cwd = process.cwd();
const committedIdentityPath = path.join(cwd, ".project-identity.json");
const legacyIdentityPath = path.join(cwd, "project-identity.json");
const packagePath = path.join(cwd, "package.json");
const boundaryPath = path.join(cwd, ".project-boundary.json");

const ignoredDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".vite",
  "test-results",
  "tmp",
  "reports",
]);
const ignoredDirPrefixes = ["playwright-report"];
const intentionalStaleReferenceFiles = new Set([
  ".project-boundary.json",
  ".project-identity.json",
  "AGENTS.md",
  "scripts/codex-project-guard.cjs",
  "scripts/local-dev-config.cjs",
  "scripts/audit-local-port-isolation.cjs",
  "artifacts/api-server/tests/assert-fixture-identity.mjs",
]);
const textExtensions = new Set([
  ".cjs",
  ".css",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".md",
  ".mjs",
  ".ps1",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml",
]);

const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function normalizeFsPath(value) {
  return path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function git(args, options = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", options.silent ? "ignore" : "pipe"],
    }).trim();
  } catch (error) {
    if (options.allowFailure) return "";
    throw error;
  }
}

function readJson(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    fail(`${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function shouldSkipDirectory(name) {
  return ignoredDirs.has(name) || ignoredDirPrefixes.some((prefix) => name.startsWith(prefix));
}

function walkFiles(root) {
  const files = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!shouldSkipDirectory(entry.name)) stack.push(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

function isTextFile(filePath) {
  return textExtensions.has(path.extname(filePath).toLowerCase()) || path.basename(filePath).startsWith(".");
}

function relative(filePath) {
  return path.relative(cwd, filePath).replace(/\\/g, "/");
}

function scanForNestedGit() {
  const stack = [cwd];
  const nested = [];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || shouldSkipDirectory(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (existsSync(path.join(fullPath, ".git"))) {
        nested.push(relative(fullPath));
        continue;
      }
      stack.push(fullPath);
    }
  }
  if (nested.length) {
    fail(`Nested Git repositories found inside this project: ${nested.join(", ")}`);
  }
}

function candidatePathExists(candidate) {
  if (existsSync(candidate)) return true;
  const ext = path.extname(candidate).toLowerCase();
  for (const appendedExt of [".ts", ".tsx", ".js", ".jsx"]) {
    if (existsSync(`${candidate}${appendedExt}`)) return true;
  }
  if (ext === ".js" || ext === ".jsx") {
    const tsCandidate = `${candidate.slice(0, -ext.length)}.ts`;
    const tsxCandidate = `${candidate.slice(0, -ext.length)}.tsx`;
    if (existsSync(tsCandidate) || existsSync(tsxCandidate)) return true;
  }
  return false;
}

function resolveReferencedPath(file, target) {
  const normalTarget = target.replace(/\\/g, "/");
  if (normalTarget.startsWith("./") || normalTarget.startsWith("../")) {
    return path.resolve(path.dirname(file), normalTarget);
  }
  return path.resolve(cwd, normalTarget);
}

function suspiciousAbsolutePathWarnings(text, rel, boundary) {
  const expectedRoot = boundary?.expectedRoot ? normalizeFsPath(boundary.expectedRoot) : normalizeFsPath(cwd);
  const windowsPaths = text.match(/[A-Z]:\\(?:Users|Dev|Program Files|Windows|path)(?:\\[^"'`\r\n<>|]+)*/g) ?? [];
  for (const rawValue of windowsPaths) {
    const value = rawValue.replace(/[`),.;\]}]+$/g, "");
    const normalized = normalizeFsPath(value);
    if (normalized.startsWith("c:/path/")) continue;
    if (normalized === expectedRoot || normalized.startsWith(`${expectedRoot}/`)) continue;
    warn(`${rel} contains absolute path outside this project: ${value}`);
  }
  const cloudSyncPattern = new RegExp(`${"One"}${"Drive"}\\\\|Repository-Quarantine`, "i");
  if (!intentionalStaleReferenceFiles.has(rel) && cloudSyncPattern.test(text)) {
    warn(`${rel} contains a stale-prone cloud-sync or quarantine path reference; verify it is intentional.`);
  }
}

function scanTextFiles(files, identity, boundary) {
  const missingPathPattern =
    /(?<quote>["'`])(?<target>\.{1,2}[\\/][^"'`<>|:*?]+?\.[A-Za-z0-9]{1,8})(\k<quote>)/g;
  const knownForeignPaths = new Set((boundary?.knownForeignProjectPaths ?? []).filter(Boolean).map(String));
  const knownStaleTokens = [
    ...knownForeignPaths,
    ["github", "sync"].join("-"),
  ];
  let displayNameSeen = !identity?.displayName;

  for (const file of files) {
    if (!isTextFile(file)) continue;
    const stats = statSync(file);
    if (stats.size > 2_000_000) continue;

    const rel = relative(file);
    if (rel === "scripts/audit-workspace-sanity.mjs") continue;
    if (/^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb)$/i.test(rel)) continue;
    const text = readFileSync(file, "utf8");
    if (!displayNameSeen && text.includes(identity.displayName)) {
      displayNameSeen = true;
    }

    suspiciousAbsolutePathWarnings(text, rel, boundary);

    for (const token of knownStaleTokens) {
      if (!token || !text.includes(token)) continue;
      if (rel === ".project-boundary.json" || rel.startsWith("docs/") || rel === "README.md") {
        warn(`${rel} documents known stale/foreign reference "${token}".`);
      } else {
        warn(`${rel} contains possible stale/foreign reference "${token}".`);
      }
    }

    for (const match of text.matchAll(missingPathPattern)) {
      const target = match.groups?.target;
      if (!target || target.includes("*") || target.includes("$(") || target.includes("${")) continue;
      const candidateFromFile = resolveReferencedPath(file, target);
      const candidateFromRoot = path.resolve(cwd, target.replace(/\\/g, "/"));
      if (!candidateFromFile.startsWith(cwd) && !candidateFromRoot.startsWith(cwd)) continue;
      if (!candidatePathExists(candidateFromFile) && !candidatePathExists(candidateFromRoot)) {
        warn(`${rel} references missing local file path "${target}".`);
      }
    }
  }

  if (!displayNameSeen) {
    warn(`Configured displayName "${identity.displayName}" was not found in scanned text files.`);
  }
}

function auditPortOwnership(boundary) {
  if (process.platform !== "win32" || !boundary?.expectedDevPort) return;
  const port = Number(boundary.expectedDevPort);
  if (!Number.isInteger(port) || port <= 0) return;

  const script = [
    `$listeners = @(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue)`,
    "$rows = foreach ($listener in $listeners) {",
    "  $proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$($listener.OwningProcess)\" -ErrorAction SilentlyContinue",
    "  [pscustomobject]@{ pid = $listener.OwningProcess; commandLine = $proc.CommandLine }",
    "}",
    "$rows | ConvertTo-Json -Compress",
  ].join("; ");

  const output = execFileSync("powershell", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

  if (!output) return;
  const parsed = JSON.parse(output);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  for (const row of rows) {
    const commandLine = String(row.commandLine ?? "");
    if (!commandLine) {
      warn(`Port ${port} is occupied by PID ${row.pid}, but the command line could not be inspected.`);
      continue;
    }
    if (!normalizeFsPath(commandLine).includes(normalizeFsPath(cwd))) {
      warn(`Port ${port} is occupied by PID ${row.pid} outside this project: ${commandLine}`);
    }
  }
}

if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
  fail(`Current working directory does not exist or is not a directory: ${cwd}`);
}

if (!existsSync(packagePath)) {
  fail(`Missing package.json at current working directory: ${cwd}`);
}

const packageJson = existsSync(packagePath) ? readJson(packagePath, "package.json") : null;
const identity = existsSync(committedIdentityPath)
  ? readJson(committedIdentityPath, ".project-identity.json")
  : existsSync(legacyIdentityPath)
    ? readJson(legacyIdentityPath, "project-identity.json")
    : null;
const boundary = existsSync(boundaryPath) ? readJson(boundaryPath, ".project-boundary.json") : null;

const gitRoot = git(["rev-parse", "--show-toplevel"], { allowFailure: true });
if (!gitRoot) {
  fail("Current working directory is not inside a Git repository.");
} else if (normalizeFsPath(gitRoot) !== normalizeFsPath(cwd)) {
  fail(`Current working directory must be the Git root. cwd=${cwd}; gitRoot=${gitRoot}`);
}

const origin = git(["remote", "get-url", "origin"], { allowFailure: true, silent: true });
const branch = git(["branch", "--show-current"], { allowFailure: true, silent: true }) || "detached HEAD";
const status = git(["status", "--short"], { allowFailure: true, silent: true });
const files = existsSync(cwd) ? walkFiles(cwd) : [];

if (identity) {
  if (identity.packageName && packageJson?.name !== identity.packageName) {
    fail(`package.json name "${packageJson?.name ?? ""}" does not match project-identity packageName "${identity.packageName}".`);
  }
  if (identity.expectedRootName && path.basename(cwd) !== identity.expectedRootName) {
    fail(`Root folder "${path.basename(cwd)}" does not match project-identity expectedRootName "${identity.expectedRootName}".`);
  }
  if (identity.remoteContains && !origin) {
    warn(`No Git remote is configured yet. Add an origin containing "${identity.remoteContains}" before the first push.`);
  } else if (identity.remoteContains && !origin.includes(identity.remoteContains)) {
    fail(`origin "${origin}" does not contain project-identity remoteContains "${identity.remoteContains}".`);
  }
}

scanForNestedGit();
scanTextFiles(files, identity, boundary);
auditPortOwnership(boundary);

console.log("[workspace-sanity] project root:", cwd);
console.log("[workspace-sanity] package name:", packageJson?.name ?? "(missing)");
console.log("[workspace-sanity] git root:", gitRoot || "(missing)");
console.log("[workspace-sanity] origin:", origin || "(missing)");
console.log("[workspace-sanity] branch:", branch);
console.log("[workspace-sanity] file count:", files.length);
console.log("[workspace-sanity] uncommitted changes:", status ? "yes" : "no");

for (const message of warnings) {
  console.warn(`[workspace-sanity] warning: ${message}`);
}

if (failures.length) {
  console.error("\nWorkspace sanity audit failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Workspace sanity audit passed.");
