const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");

const repoRoot = path.resolve(__dirname, "..");
const prePushHookMarker = "medications managed pre-push guard";
const ignoredDirs = new Set([".git", ".local", ".next", ".runtime", ".turbo", ".vite", "archive", "build", "coverage", "dist", "node_modules", "playwright-report", "test-results", "tmp", ".cache"]);
const ignoredFiles = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "tsconfig.tsbuildinfo"]);
const guardrailFiles = new Set([
  ".project-boundary.json", ".project-identity.json", "project-identity.json", "AGENTS.md",
  "scripts/assert-project-identity.cjs", "scripts/setup-project-root-lock.cjs", "scripts/check-dev-server-ownership.cjs",
  "scripts/check-browser-preview-identity.cjs", "scripts/check-cross-project-refs.cjs", "scripts/project-doctor.cjs", "scripts/codex-project-guard.cjs",
  "scripts/git-pre-push-guard.cjs", "scripts/verify-ci.mjs", "scripts/verify-ci-config.cjs",
  "scripts/audit-workspace-sanity.mjs", "scripts/audit-local-port-isolation.cjs", "scripts/local-dev-config.cjs",
  "scripts/assert-project-boundary.ps1", "scripts/assert-project-root.mjs", "scripts/assert-project-root.ps1",
  "scripts/project-guard.mjs", "scripts/project-guard-lib.cjs", "scripts/audit-local-dev-ports.mjs",
  "artifacts/api-server/tests/assert-fixture-identity.mjs",
  "tools/app-lock.json", "tools/lock-audit.mjs", "tools/lock-verify.mjs", "tools/lock-repair.mjs", "tools/dev-check.mjs", "tools/assert-identity.mjs", "tools/assert-project-clean.mjs", "tools/verify_content_database.py",
  "EXTRACTION_REPORT.md", "README.md", "SETUP.md", "local-dev-ports.json",
  "public/.well-known/project-identity.json",
]);
const textExtensions = new Set(["", ".cjs", ".css", ".env", ".example", ".html", ".js", ".json", ".jsx", ".mjs", ".ps1", ".py", ".sql", ".svg", ".ts", ".tsx", ".txt", ".yaml", ".yml"]);
const binaryExtensions = new Set([".db", ".gif", ".ico", ".jpg", ".jpeg", ".pdf", ".png", ".sqlite", ".webp", ".woff", ".woff2", ".zip"]);

function run(command) {
  const commands = {
    setupRootLock,
    assertIdentityCommand,
    checkServerOwner,
    checkBrowserPreview,
    checkCrossProjectRefs,
    checkVerificationWorktree,
    doctor,
  };
  const fn = commands[command];
  if (!fn) fail("Unknown guard command.", [command]);
  fn();
}
function fail(message, details = [], prefix = "codex-identity") {
  console.error("[" + prefix + "] FAIL: " + message);
  for (const detail of details) console.error("  - " + detail);
  process.exit(1);
}
function warn(message, prefix = "codex-identity") { console.warn("[" + prefix + "] WARN: " + message); }
function info(message, prefix = "codex-identity") { console.log("[" + prefix + "] " + message); }
function readJson(filePath, label = path.basename(filePath)) {
  if (!fs.existsSync(filePath)) fail("Missing " + label + ".", [filePath]);
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); }
  catch (error) { fail("Could not parse " + label + ".", [filePath + ": " + error.message]); }
}
function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return null; }
}
function normalizePath(value) {
  const resolved = path.resolve(String(value || ""));
  let real = resolved;
  try { real = fs.realpathSync.native(resolved); } catch {}
  const normalized = path.normalize(real).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}
function normalizeLogicalPath(value) {
  const normalized = path.normalize(path.resolve(String(value || ""))).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}
function samePath(left, right) { return normalizePath(left) === normalizePath(right); }
function pathIsInside(child, parent) {
  const relative = path.relative(normalizePath(parent), normalizePath(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
function relativeFile(root, filePath) { return path.relative(root, filePath).split(path.sep).join("/"); }
function runGit(args, cwd = repoRoot) {
  try { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim(); }
  catch { return ""; }
}
function gitPath(relativePath) {
  const resolved = runGit(["rev-parse", "--git-path", relativePath], repoRoot);
  return resolved ? path.resolve(repoRoot, resolved) : "";
}
function loadIdentity() { return readJson(path.join(repoRoot, ".project-identity.json"), ".project-identity.json"); }
function loadPackage() { return readJson(path.join(repoRoot, "package.json"), "package.json"); }
function detectPackageManager(root = repoRoot) {
  if (fs.existsSync(path.join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(root, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(root, "bun.lockb")) || fs.existsSync(path.join(root, "bun.lock"))) return "bun";
  if (fs.existsSync(path.join(root, "package-lock.json"))) return "npm";
  return "unknown";
}
function hasWorkspaceConfig(root = repoRoot, pkg = loadPackage()) {
  return Boolean(pkg.workspaces || fs.existsSync(path.join(root, "pnpm-workspace.yaml")) || fs.existsSync(path.join(root, "turbo.json")) || fs.existsSync(path.join(root, "nx.json")) || fs.existsSync(path.join(root, "lerna.json")));
}
function detectFramework(root = repoRoot, pkg = loadPackage()) {
  if (fs.existsSync(path.join(root, "pnpm-workspace.yaml")) && !fs.existsSync(path.join(root, "vite.config.ts")) && !fs.existsSync(path.join(root, "vite.config.js"))) return "node-workspace";
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const hasVite = Boolean(deps.vite || fs.existsSync(path.join(root, "vite.config.ts")) || fs.existsSync(path.join(root, "vite.config.js")) || fs.existsSync(path.join(root, "vite.config.mjs")));
  const hasReact = Boolean(deps.react || deps["@vitejs/plugin-react"] || deps["react-dom"]);
  const hasTs = Boolean(deps.typescript || fs.existsSync(path.join(root, "tsconfig.json")) || fs.existsSync(path.join(root, "tsconfig.base.json")));
  const hasPwa = Boolean(deps["vite-plugin-pwa"]);
  if (hasVite && hasReact && hasPwa) return "vite-react-pwa";
  if (hasVite && hasReact && hasTs) return "vite-react-typescript";
  if (hasVite && hasReact) return "vite-react";
  if (hasVite) return "vite";
  if (deps.next) return "next";
  return "node";
}
function getDevServerConfig(root = repoRoot, identity = loadIdentity(), pkg = loadPackage()) {
  return {
    host: LOCAL_DEV_CONFIG.host,
    port: LOCAL_DEV_CONFIG.devPort,
    strictPort: LOCAL_DEV_CONFIG.strictPort,
    browserIdentityPath: LOCAL_DEV_CONFIG.identityEndpointPath,
    baseUrl: LOCAL_DEV_CONFIG.devUrl.replace(/\/$/, ""),
  };
}
function assertBase({ requireRootLock = true, prefix = "identity" } = {}) {
  const cwd = process.cwd();
  if (!fs.existsSync(cwd)) fail("Current working directory does not exist.", [cwd], prefix);
  if (!pathIsInside(cwd, repoRoot)) fail("Current directory is not inside the verified project root.", ["Expected root: " + repoRoot, "Current: " + cwd], prefix);
  if (process.env.CI === "true" && !fs.existsSync(path.join(repoRoot, ".git"))) {
    info("CI build environment detected without .git directory; skipping Git root validation.", prefix);
    const identity = loadIdentity();
    const pkg = loadPackage();
    const pm = detectPackageManager(repoRoot);
    const framework = detectFramework(repoRoot, pkg);
    if (pkg.name !== identity.packageName) fail("Package name does not match .project-identity.json.", ["Expected: " + identity.packageName, "Actual: " + pkg.name], prefix);
    if (identity.expectedPackageManager && pm !== identity.expectedPackageManager) fail("Package manager does not match .project-identity.json.", ["Expected: " + identity.expectedPackageManager, "Actual: " + pm], prefix);
    if (identity.expectedFramework && framework !== identity.expectedFramework) fail("Framework does not match .project-identity.json.", ["Expected: " + identity.expectedFramework, "Actual: " + framework], prefix);
    if (identity.expectedSourceRoot && identity.expectedSourceRoot !== ".") fail("Unsupported expectedSourceRoot.", ["Configured: " + identity.expectedSourceRoot], prefix);
    if (identity.allowMonorepo === false && hasWorkspaceConfig(repoRoot, pkg)) fail("Workspace config exists but allowMonorepo=false.", [], prefix);
    return { identity, pkg, pm, framework, origin: "", gitRoot: "" };
  }
  const gitRoot = runGit(["rev-parse", "--show-toplevel"], repoRoot);
  if (!gitRoot) fail("Git root could not be resolved.", [repoRoot], prefix);
  if (!samePath(gitRoot, repoRoot)) fail("Script root is not the Git root.", ["Script root: " + repoRoot, "Git root: " + gitRoot], prefix);
  const cwdGitRoot = runGit(["rev-parse", "--show-toplevel"], cwd);
  if (!cwdGitRoot || !samePath(cwdGitRoot, repoRoot)) fail("Current working directory resolves to a different Git root.", ["Current: " + cwd, "Current Git root: " + (cwdGitRoot || "(missing)"), "Expected Git root: " + repoRoot], prefix);
  const identity = loadIdentity();
  const pkg = loadPackage();
  const pm = detectPackageManager(repoRoot);
  const framework = detectFramework(repoRoot, pkg);
  const origin = runGit(["remote", "get-url", "origin"], repoRoot);
  for (const fragment of identity.blockedRootPathFragments || []) {
    if (normalizePath(repoRoot).includes(String(fragment).toLowerCase())) fail("Project root is inside a blocked stale/cloud/quarantine path.", ["Root: " + repoRoot, "Blocked fragment: " + fragment], prefix);
  }
  if (pkg.name !== identity.packageName) fail("Package name does not match .project-identity.json.", ["Expected: " + identity.packageName, "Actual: " + pkg.name], prefix);
  if (identity.expectedPackageManager && pm !== identity.expectedPackageManager) fail("Package manager does not match .project-identity.json.", ["Expected: " + identity.expectedPackageManager, "Actual: " + pm], prefix);
  if (identity.expectedFramework && framework !== identity.expectedFramework) fail("Framework does not match .project-identity.json.", ["Expected: " + identity.expectedFramework, "Actual: " + framework], prefix);
  if (identity.expectedSourceRoot && identity.expectedSourceRoot !== ".") fail("Unsupported expectedSourceRoot.", ["Configured: " + identity.expectedSourceRoot], prefix);
  if (identity.allowMonorepo === false && hasWorkspaceConfig(repoRoot, pkg)) fail("Workspace config exists but allowMonorepo=false.", [], prefix);
  if (!origin && identity.remoteContains) {
    warn("No Git remote is configured yet; this is valid before the first GitHub connection.", prefix);
  }
  if (origin && identity.remoteContains && !origin.toLowerCase().includes(String(identity.remoteContains).toLowerCase())) fail("Git remote does not match .project-identity.json.", ["Remote: " + origin, "Expected to contain: " + identity.remoteContains], prefix);
  if (requireRootLock) assertRootLock(prefix);
  return { identity, pkg, pm, framework, origin, gitRoot };
}
function isTrustedCi(identity = loadIdentity()) {
  if (!isGithubActionsCi()) return false;
  const repository = normalizeRepoIdentifier(process.env.GITHUB_REPOSITORY);
  const expected = normalizeRepoIdentifier(identity.remoteContains);
  return Boolean(repository && expected && repository === expected);
}
function isGithubActionsCi() {
  return process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true";
}
function normalizeRepoIdentifier(value) {
  const raw = String(value || "").trim().toLowerCase().replace(/\.git$/, "");
  if (!raw) return "";
  const githubMatch = raw.match(/github\.com[/:]([^/\s]+\/[^/\s]+)$/);
  return githubMatch ? githubMatch[1] : raw;
}
function assertRootLock(prefix = "identity") {
  const identity = loadIdentity();
  if (isGithubActionsCi()) {
    if (!isTrustedCi(identity)) {
      fail("GitHub Actions checkout is not trusted; refusing to bypass the local root lock.", [
        "GITHUB_REPOSITORY: " + (process.env.GITHUB_REPOSITORY || "(missing)"),
        "Expected repository identity: " + (identity.remoteContains || "(missing)"),
      ], prefix);
    }
    info("Trusted GitHub Actions checkout detected; local root lock is not required in CI.", prefix);
    return;
  }
  const lockPath = path.join(repoRoot, ".local", "project-root.lock");
  if (!fs.existsSync(lockPath)) fail("Missing local root lock.", ["Expected: " + lockPath, "Run intentionally from this repo root: npm run setup:root-lock"], prefix);
  const lockedRoot = fs.readFileSync(lockPath, "utf8").trim();
  if (!samePath(lockedRoot, repoRoot)) fail("Local root lock does not match current Git root.", ["Locked root: " + lockedRoot, "Current root: " + repoRoot, "If the repo was intentionally moved, run: npm run setup:root-lock"], prefix);
}
function setupRootLock() {
  if (process.platform !== "win32") runPortableGuard("identity", "setup-root-lock");
  const context = assertBase({ requireRootLock: false, prefix: "setup-root-lock" });
  const localDir = path.join(repoRoot, ".local");
  fs.mkdirSync(localDir, { recursive: true });
  fs.writeFileSync(path.join(localDir, "project-root.lock"), repoRoot + "\n");
  installPrePushHook();
  info("Approved local root: " + repoRoot, "setup-root-lock");
  info("Project: " + (context.identity.projectId || context.pkg.name), "setup-root-lock");
}
function installPrePushHook() {
  const hookPath = gitPath("hooks/pre-push");
  if (!hookPath) {
    warn("Git hook path could not be resolved; pre-push guard was not installed.", "setup-root-lock");
    return;
  }
  const hookBody =
    "#!/bin/sh\n" +
    "# " +
    prePushHookMarker +
    "\n" +
    'repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || {\n' +
    '  echo "[pre-push] FAIL: could not resolve repository root." >&2\n' +
    "  exit 1\n" +
    "}\n" +
    'cd "$repo_root" || exit 1\n' +
    'exec node scripts/git-pre-push-guard.cjs "$@"\n';
  if (fs.existsSync(hookPath)) {
    const existing = fs.readFileSync(hookPath, "utf8");
    if (!existing.includes(prePushHookMarker))
      fail(
        "Existing unmanaged pre-push hook found; refusing to overwrite it.",
        ["Hook: " + hookPath, "Merge the existing hook into scripts/git-pre-push-guard.cjs or remove it intentionally."],
        "setup-root-lock",
      );
    if (existing === hookBody) {
      info("Git pre-push guard is already installed at " + hookPath, "setup-root-lock");
      return;
    }
  }
  fs.mkdirSync(path.dirname(hookPath), { recursive: true });
  fs.writeFileSync(hookPath, hookBody);
  try {
    fs.chmodSync(hookPath, 0o755);
  } catch (error) {
    warn("Could not mark pre-push hook executable: " + error.message, "setup-root-lock");
  }
  info("Installed Git pre-push guard at " + hookPath, "setup-root-lock");
}
function assertIdentityCommand() {
  const context = assertBase({ requireRootLock: true, prefix: "identity" });
  info("Project identity passed for " + (context.identity.projectId || context.pkg.name) + ".", "identity");
}
function getPortOwners(port) {
  if (!port || process.platform !== "win32") return [];
  const ps = "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "Get-NetTCPConnection -LocalPort " + Number(port) + " -State Listen | ForEach-Object {\n" +
    "  $proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$($_.OwningProcess)\"\n" +
    "  $parent = if ($proc) { Get-CimInstance Win32_Process -Filter \"ProcessId=$($proc.ParentProcessId)\" } else { $null }\n" +
    "  $grand = if ($parent) { Get-CimInstance Win32_Process -Filter \"ProcessId=$($parent.ParentProcessId)\" } else { $null }\n" +
    "  [pscustomobject]@{ ProcessId = $_.OwningProcess; Name = $proc.Name; CommandLine = $proc.CommandLine; ParentProcessId = $proc.ParentProcessId; ParentCommandLine = $parent.CommandLine; GrandParentCommandLine = $grand.CommandLine }\n" +
    "} | ConvertTo-Json -Compress\n";
  let output = "";
  try { output = execFileSync("powershell", ["-NoProfile", "-Command", ps], { cwd: repoRoot, encoding: "utf8", windowsHide: true }).trim(); }
  catch (error) { output = String(error.stdout || "").trim(); }
  if (!output) return [];
  try { const parsed = JSON.parse(output); return Array.isArray(parsed) ? parsed : [parsed]; } catch { return []; }
}
function redact(value) { return String(value || "").replace(/(token|secret|password|key|client_secret)=([^\s]+)/gi, "$1=<redacted>"); }
function commandBlob(owner) { return [owner.CommandLine, owner.ParentCommandLine, owner.GrandParentCommandLine].filter(Boolean).map(redact).join("\n"); }
function commandMentionsRoot(command, root) {
  const haystack = String(command || "").replaceAll("/", "\\").toLowerCase();
  const needle = path.normalize(root).replaceAll("/", "\\").toLowerCase();
  return haystack.includes(needle);
}
function hasDotPrefixedSegments(targetPath) {
  const absolute = normalizeLogicalPath(targetPath);
  const root = path.parse(absolute).root;
  const relative = absolute.slice(root.length);
  return relative
    .split(path.sep)
    .filter(Boolean)
    .filter((segment) => segment.startsWith(".") && segment !== "." && segment !== "..");
}
function realPathMatchesLogical(targetPath) {
  const logical = normalizeLogicalPath(targetPath);
  let physical = logical;
  try { physical = normalizePath(targetPath); } catch {}
  return { logical, physical, same: logical === physical };
}
function checkVerificationWorktree() {
  const context = assertBase({ requireRootLock: true, prefix: "verification-worktree" });
  const { logical, physical, same } = realPathMatchesLogical(repoRoot);
  const dotSegments = hasDotPrefixedSegments(logical);
  const issues = [];
  if (!same) {
    issues.push("Repository root resolves through a filesystem link: " + logical + " -> " + physical);
  }
  if (dotSegments.length > 0) {
    issues.push("Repository root uses dot-prefixed path segment(s): " + dotSegments.join(", "));
  }
  if (issues.length > 0) {
    fail("Unsafe worktree path for verification guard.", [
      "project: " + (context.identity.projectId || context.pkg.name),
      "gitRoot: " + context.gitRoot,
      "issues: " + issues.join(" | "),
      "Use a canonical repo checkout under a stable, non-symlink, non-dot-prefixed worktree before running verification.",
    ], "verification-worktree");
  }
  info("Verification worktree guard passed for " + (context.identity.projectId || context.pkg.name) + ".", "verification-worktree");
}
function runPortableGuard(command, prefix) {
  const result = spawnSync(process.execPath, [path.join(repoRoot, "scripts/portable-workflow.mjs"), command], { cwd: process.cwd(), encoding: "utf8", windowsHide: true });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) fail("Portable checkout/listener guard failed; no preview URL is trusted.", [], prefix);
}
function checkServerOwner() {
  if (process.platform !== "win32") return runPortableGuard("owner", "server-owner");
  const context = assertBase({ requireRootLock: true, prefix: "server-owner" });
  const config = getDevServerConfig(repoRoot, context.identity, context.pkg);
  if (!config.port) { warn("No configured dev server port was detected; skipping ownership check.", "server-owner"); return; }
  const owners = getPortOwners(config.port);
  if (!owners.length) { info("Port " + config.port + " is free; project can start normally.", "server-owner"); return; }
  const mismatches = [];
  for (const owner of owners) {
    const blob = commandBlob(owner);
    if (commandMentionsRoot(blob, repoRoot)) info("Port " + config.port + " listener belongs to this repo: PID " + owner.ProcessId + " " + owner.Name, "server-owner");
    else mismatches.push("PID " + owner.ProcessId + " " + (owner.Name || "") + ": " + (blob || "(command line unavailable)"));
  }
  if (mismatches.length) fail("DANGEROUS SERVER IDENTITY MISMATCH: configured port is owned by another or ambiguous process. No process was stopped.", mismatches, "server-owner");
  info("Configured server ownership passed for " + config.baseUrl + ".", "server-owner");
}
function requestText(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => { body += chunk; });
      response.on("end", () => resolve({ status: response.statusCode || 0, body }));
    });
    req.setTimeout(timeoutMs, () => { req.destroy(new Error("timeout")); });
    req.on("error", reject);
  });
}
async function checkBrowserPreviewAsync() {
  const requireRunning = process.argv.includes("--require-running");
  const context = assertBase({ requireRootLock: true, prefix: "browser-preview" });
  const config = getDevServerConfig(repoRoot, context.identity, context.pkg);
  if (!config.port) { if (requireRunning) fail("No configured browser preview port.", [], "browser-preview"); warn("No configured browser preview port; skipping.", "browser-preview"); return; }
  const host = config.host === "0.0.0.0" ? "127.0.0.1" : config.host;
  const rootUrl = "http://" + host + ":" + config.port + "/";
  if (config.browserIdentityPath) {
    const identityUrl = "http://" + host + ":" + config.port + config.browserIdentityPath;
    try {
      const result = await requestText(identityUrl);
      if (result.status >= 200 && result.status < 300) {
        const served = JSON.parse(result.body);
        if (served.projectId !== context.identity.projectId || served.packageName !== context.identity.packageName) {
          fail("Browser identity endpoint does not match .project-identity.json.", ["URL: " + identityUrl, "Served: " + served.projectId + "/" + served.packageName, "Expected: " + context.identity.projectId + "/" + context.identity.packageName], "browser-preview");
        }
        info("Browser identity endpoint passed at " + identityUrl + ".", "browser-preview");
        return;
      }
    } catch (error) {
      if (requireRunning) fail("Browser identity endpoint is not reachable.", ["URL: " + identityUrl, error.message], "browser-preview");
    }
  }
  try {
    const result = await requestText(rootUrl);
    if (result.status >= 200 && result.status < 300) {
      if (result.body.includes('data-project-id="' + context.identity.projectId + '"') || result.body.includes('data-app-id="' + context.identity.projectId + '"') || (context.identity.displayName && result.body.includes(context.identity.displayName))) {
        info("Browser preview identity passed at " + rootUrl + ".", "browser-preview");
        return;
      }
      fail("Browser preview responded but identity marker did not match.", ["URL: " + rootUrl, "Expected project id: " + context.identity.projectId], "browser-preview");
    }
  } catch (error) {
    if (requireRunning) fail("Browser preview is not reachable.", ["URL: " + rootUrl, error.message], "browser-preview");
  }
  warn("Browser preview is not running at " + rootUrl + "; default check allows not-running previews.", "browser-preview");
}
function checkBrowserPreview() {
  if (process.platform !== "win32") return runPortableGuard("guard", "browser-preview");
  checkBrowserPreviewAsync().catch(error => fail("Browser preview check crashed.", [error.stack || error.message], "browser-preview"));
}
function walkFiles(root, result = []) {
  for (const name of fs.readdirSync(root)) {
    if (ignoredDirs.has(name)) continue;
    if (/proof-output$/i.test(name) || /^playwright-report/i.test(name)) continue;
    const filePath = path.join(root, name);
    let stats;
    try { stats = fs.lstatSync(filePath); } catch { continue; }
    if (stats.isDirectory()) walkFiles(filePath, result);
    else result.push({ filePath, rel: relativeFile(repoRoot, filePath), stats });
  }
  return result;
}
function isTextFile(filePath, stats) {
  if (stats.size > 5 * 1024 * 1024) return false;
  const ext = path.extname(filePath).toLowerCase();
  if (binaryExtensions.has(ext)) return false;
  return textExtensions.has(ext);
}
function isIntentionalGuardFile(rel) {
  return guardrailFiles.has(rel) || rel.startsWith("docs/") || rel.startsWith(".github/") || rel.startsWith("public/.well-known/");
}
function checkCrossProjectRefs() {
  const context = assertBase({ requireRootLock: true, prefix: "cross-project" });
  const config = getDevServerConfig(repoRoot, context.identity, context.pkg);
  const allowedLocalPorts = new Set([
    Number(config.port),
    ...((context.identity.allowedLocalPorts || []).map(Number)),
  ].filter(Boolean));
  const errors = [];
  for (const item of walkFiles(repoRoot)) {
    const { filePath, rel, stats } = item;
    if (ignoredFiles.has(path.basename(filePath))) continue;
    if (stats.isSymbolicLink()) {
      let target = "";
      try { target = fs.realpathSync(filePath); } catch {}
      if (target && !pathIsInside(target, repoRoot)) errors.push(rel + ": filesystem link points outside repo");
      continue;
    }
    if (!stats.isFile() || !isTextFile(filePath, stats) || isIntentionalGuardFile(rel)) continue;
    const text = fs.readFileSync(filePath, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      const lineNo = index + 1;
      const absoluteMatches = line.match(/\b[A-Z]:\\(?:[^"')\s\\]+\\)[^"')\s]*/g) || [];
      for (const match of absoluteMatches) {
        if (!pathIsInside(match, repoRoot)) errors.push(rel + ":" + lineNo + ": absolute local path outside repo");
      }
      const cloudDocumentsPattern = new RegExp(`${"One"}${"Drive"}[\\\\/]+Documents`, "i");
      if (cloudDocumentsPattern.test(line)) errors.push(rel + ":" + lineNo + ": cloud-synced Documents path");
      if (/Repository-Quarantine/i.test(line)) errors.push(rel + ":" + lineNo + ": quarantine path reference");
      for (const match of line.matchAll(/\b(?:localhost|127\.0\.0\.1):(\d+)\b/g)) {
        const port = Number(match[1]);
        if (isPortSensitiveFile(rel) && config.port && !allowedLocalPorts.has(port)) errors.push(rel + ":" + lineNo + ": localhost port " + port + " conflicts with configured local ports");
      }
      const cd = line.match(/\b(?:cd|Set-Location)\s+(?:-LiteralPath\s+)?(['"]?)([^'";|&]+)\1/i);
      if (cd) {
        const target = cd[2].trim();
        if (/^[A-Z]:\\/i.test(target) && !pathIsInside(target, repoRoot)) errors.push(rel + ":" + lineNo + ": script changes directory outside repo");
      }
      for (const match of line.matchAll(/\b(?:import|export)\b[^'"]*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const specifier = match[1] || match[2];
        if (!specifier || !specifier.startsWith(".")) continue;
        const resolved = path.resolve(path.dirname(filePath), specifier);
        if (!pathIsInside(resolved, repoRoot)) errors.push(rel + ":" + lineNo + ": import/export escapes repo (" + specifier + ")");
      }
      for (const match of line.matchAll(/["'](?:file|link):([^"']+)["']/g)) {
        const target = path.resolve(path.dirname(filePath), match[1]);
        if (!pathIsInside(target, repoRoot)) errors.push(rel + ":" + lineNo + ": local dependency points outside repo");
      }
      if (/"workspace:/.test(line) && context.identity.allowMonorepo !== true) errors.push(rel + ":" + lineNo + ": workspace dependency in non-monorepo project");
    });
  }
  if (errors.length) fail("Dangerous cross-project references found.", errors.slice(0, 60), "cross-project");
  info("Cross-project reference scan passed.", "cross-project");
}
function isPortSensitiveFile(rel) {
  return /(^|\/)(package\.json|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|nuxt\.config\.[cm]?[jt]s|astro\.config\.[cm]?[jt]s|\.env.*)$/i.test(rel);
}
function runChild(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", shell: false, windowsHide: true });
  return { status: result.status ?? 1, stdout: result.stdout || "", stderr: result.stderr || "" };
}
function doctor() {
  const pkg = fs.existsSync(path.join(repoRoot, "package.json")) ? loadPackage() : {};
  const identity = fs.existsSync(path.join(repoRoot, ".project-identity.json")) ? loadIdentity() : {};
  const gitRoot = runGit(["rev-parse", "--show-toplevel"], repoRoot) || "(missing)";
  const origin = runGit(["remote", "get-url", "origin"], repoRoot) || "(missing)";
  const branch = runGit(["branch", "--show-current"], repoRoot) || "(detached or unknown)";
  const dirty = Boolean(runGit(["status", "--porcelain"], repoRoot));
  const config = getDevServerConfig(repoRoot, identity, pkg);
  console.log("Project doctor:");
  console.log("- cwd: " + process.cwd());
  console.log("- repo root: " + repoRoot);
  console.log("- git root: " + gitRoot);
  console.log("- package: " + (pkg.name || "(missing)"));
  console.log("- project id: " + (identity.projectId || "(missing)"));
  console.log("- package manager: " + detectPackageManager(repoRoot));
  console.log("- framework: " + detectFramework(repoRoot, pkg));
  console.log("- origin: " + origin);
  console.log("- branch: " + branch);
  console.log("- dirty worktree: " + (dirty ? "yes" : "no"));
  console.log("- configured local url: " + (config.port ? config.baseUrl : "(none detected)"));
  console.log("- local root lock: " + (fs.existsSync(path.join(repoRoot, ".local", "project-root.lock")) ? "present" : "missing"));
  const checks = [
    ["identity", "assert-project-identity.cjs"],
    ["server-owner", "check-dev-server-ownership.cjs"],
    ["cross-project-refs", "check-cross-project-refs.cjs"],
    ["browser-preview", "check-browser-preview-identity.cjs"],
  ];
  let failed = false;
  for (const [label, script] of checks) {
    const result = runChild(process.execPath, [path.join(repoRoot, "scripts", script)]);
    const passed = result.status === 0;
    console.log("- " + label + ": " + (passed ? "pass" : "fail"));
    if (!passed) {
      failed = true;
      const output = (result.stdout + "\n" + result.stderr).trim().split(/\r?\n/).slice(0, 12).join("\n");
      if (output) console.log(output);
    }
  }
  console.log("- suggested next command: npm run check:identity && npm run check:server-owner && npm run check:cross-project-refs");
  if (failed) process.exit(1);
}
if (require.main === module) run(process.argv[2] || "assertIdentityCommand");
module.exports = { run, repoRoot };
