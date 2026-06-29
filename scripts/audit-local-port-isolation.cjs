const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");

const root = LOCAL_DEV_CONFIG.repoRoot;
const localDir = path.join(root, ".local");
const cachePath = path.join(localDir, "port-audit-cache.json");
const cacheTtlMs = 10 * 60 * 1000;
const hotCacheTtlMs = 5 * 60 * 1000;
const failures = [];
const warnings = [];
let windowsPortOwnerCache = null;
const windowsProcessDetailCache = new Map();
const localUrlPattern = /\b(?:localhost|127\.0\.0\.1):(\d+)\b/g;
const excludedDirs = new Set([
  ".git",
  ".local",
  ".next",
  ".turbo",
  ".vite",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "reports",
  "test-results",
  "tmp",
]);
const excludedDirPrefixes = ["playwright-report"];
const sourceExtensions = new Set([".cjs", ".html", ".js", ".json", ".mjs", ".ps1", ".ts", ".tsx", ".txt", ".yaml", ".yml"]);
const docExtensions = new Set([".md", ".markdown"]);
const sensitiveRuntimeFilePattern =
  /(^|\/)(package\.json|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|astro\.config\.[cm]?[jt]s|svelte\.config\.[cm]?[jt]s|playwright.*\.config\.ts|cypress\.config\.[cm]?[jt]s|docker-compose.*\.ya?ml|Dockerfile|scripts\/.*|artifacts\/api-server\/src\/.*|artifacts\/api-server\/tests\/.*)$/i;
const inactiveSiblingPattern = /(?:^|[-_.])(backup|archive|quarantine)(?:[-_.]|$)|[-_.]worktree[-_.]backup$/i;
const verificationSiblingSuffixes = new Set(["main-check"]);

function normalizePath(value) {
  const resolved = path.resolve(String(value || ""));
  let real = resolved;
  try {
    real = fs.realpathSync.native(resolved);
  } catch {}
  const normalized = path.normalize(real).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function rel(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function redact(commandLine) {
  return String(commandLine || "")
    .replace(/(token|secret|password|passwd|pwd|api[_-]?key|connection[_-]?string)=("[^"]*"|\S+)/gi, "$1=[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]");
}

function git(args, cwd = root) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim();
  } catch {
    return "";
  }
}

function truthyEnv(name) {
  return ["1", "true", "yes"].includes(String(process.env[name] || "").trim().toLowerCase());
}

function fileSignature(relativePath) {
  const fullPath = path.join(root, relativePath);
  try {
    const stats = fs.statSync(fullPath);
    return { path: relativePath, size: stats.size, mtimeMs: Math.round(stats.mtimeMs) };
  } catch {
    return { path: relativePath, missing: true };
  }
}

function fileSignatureForPath(filePath) {
  const stats = fs.statSync(filePath);
  return { path: rel(filePath), size: stats.size, mtimeMs: Math.round(stats.mtimeMs) };
}

function siblingConfigSignatures() {
  const parent = path.dirname(root);
  if (!fs.existsSync(parent)) return [];
  const files = [
    "package.json",
    ".project-identity.json",
    ".project-boundary.json",
    "vite.config.ts",
    "vite.config.js",
    "next.config.js",
    "playwright.config.ts",
    "docker-compose.yml",
    ".env.example",
  ];
  const signatures = [];
  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === path.basename(root) || inactiveSiblingPattern.test(entry.name)) continue;
    const candidate = path.join(parent, entry.name);
    const packagePath = path.join(candidate, "package.json");
    const identityPath = path.join(candidate, ".project-identity.json");
    const boundaryPath = path.join(candidate, ".project-boundary.json");
    if (!fs.existsSync(packagePath) && !fs.existsSync(identityPath) && !fs.existsSync(boundaryPath)) continue;
    for (const file of files) {
      const fullPath = path.join(candidate, file);
      try {
        const stats = fs.statSync(fullPath);
        signatures.push({
          path: path.relative(path.dirname(root), fullPath).replace(/\\/g, "/"),
          size: stats.size,
          mtimeMs: Math.round(stats.mtimeMs),
        });
      } catch {}
    }
  }
  return signatures.sort((a, b) => a.path.localeCompare(b.path));
}

function staticAuditCacheKey() {
  return JSON.stringify({
    version: 2,
    projectId: LOCAL_DEV_CONFIG.projectId,
    ports: {
      allowedLocalPorts: LOCAL_DEV_CONFIG.allowedLocalPorts,
      ownedHttpPorts: LOCAL_DEV_CONFIG.ownedHttpPorts,
      requiredFreePorts: LOCAL_DEV_CONFIG.requiredFreePorts,
      commonDefaultPorts: LOCAL_DEV_CONFIG.commonDefaultPorts,
      safeLocalUrlExceptions: LOCAL_DEV_CONFIG.safeLocalUrlExceptions,
    },
    rootFiles: [
      "package.json",
      ".project-identity.json",
      ".project-boundary.json",
      "scripts/local-dev-config.cjs",
      "scripts/audit-local-port-isolation.cjs",
    ].map(fileSignature),
    sourceFiles: walkFiles(root).map(fileSignatureForPath),
    siblings: siblingConfigSignatures(),
  });
}

function readFreshStaticAuditCache() {
  if (truthyEnv("LOCAL_PORT_AUDIT_FORCE")) return null;
  try {
    const cached = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (cached.status !== "passed") return null;
    if (Date.parse(cached.expiresAt) <= Date.now()) return null;
    return cached;
  } catch {
    return null;
  }
}

function isHotStaticAuditCache(cached) {
  const auditScriptMtimeMs = Math.round(fs.statSync(__filename).mtimeMs);
  return cached.auditScriptMtimeMs === auditScriptMtimeMs && Date.now() - Date.parse(cached.createdAt) <= hotCacheTtlMs;
}

function writeStaticAuditCache(key, cachedWarnings) {
  try {
    fs.mkdirSync(localDir, { recursive: true });
    const now = Date.now();
    const auditScriptMtimeMs = Math.round(fs.statSync(__filename).mtimeMs);
    fs.writeFileSync(cachePath, `${JSON.stringify({
      status: "passed",
      key,
      warnings: cachedWarnings,
      auditScriptMtimeMs,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + cacheTtlMs).toISOString(),
    }, null, 2)}\n`);
  } catch (error) {
    warn(`Could not write port audit cache: ${error.message}`);
  }
}

function assertRepoRoot() {
  const cwd = process.cwd();
  const gitRoot = git(["rev-parse", "--show-toplevel"], cwd);
  if (!gitRoot || normalizePath(gitRoot) !== normalizePath(root)) {
    fail(`Current directory must resolve to this Git root. cwd=${cwd}; gitRoot=${gitRoot || "(missing)"}; expected=${root}`);
  }
}

function powershellJson(script) {
  const output = execFileSync("powershell", ["-NoProfile", "-Command", script], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 15_000,
    windowsHide: true,
  }).trim();
  if (!output) return [];
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function listeningPidRowsFromNetstat(ports) {
  const wanted = new Set(ports.map((port) => Number(port)));
  const rows = [];
  try {
    const output = execFileSync("netstat", ["-ano", "-p", "tcp"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5_000,
      windowsHide: true,
    });
    for (const line of output.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5 || parts[0].toUpperCase() !== "TCP" || parts[3].toUpperCase() !== "LISTENING") continue;
      const port = Number(parts[1].match(/:(\d+)$/)?.[1]);
      const pid = Number(parts[4]);
      if (wanted.has(port) && Number.isInteger(pid)) rows.push({ port, pid });
    }
  } catch {}
  return rows;
}

function getWindowsProcessDetails(pids) {
  const uniquePids = [...new Set(pids.map((pid) => Number(pid)).filter((pid) => Number.isInteger(pid) && pid > 0))];
  const byPid = new Map();
  if (!uniquePids.length) return byPid;
  const script = `
$pids = @(${uniquePids.join(",")})
$rows = foreach ($id in $pids) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
  $parent = if ($proc) { Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue } else { $null }
  [pscustomobject]@{
    pid = $id
    name = $proc.Name
    commandLine = $proc.CommandLine
    parentCommandLine = $parent.CommandLine
  }
}
$rows | ConvertTo-Json -Compress
`;
  try {
    for (const detail of powershellJson(script)) byPid.set(Number(detail.pid), detail);
  } catch {}
  return byPid;
}

function getWindowsPortOwnersForPorts(ports) {
  const uniquePorts = [...new Set(ports.map((port) => Number(port)).filter((port) => Number.isInteger(port) && port > 0))];
  const byPort = new Map(uniquePorts.map((port) => [port, []]));
  if (!uniquePorts.length) return byPort;
  const listeners = listeningPidRowsFromNetstat(uniquePorts);
  for (const listener of listeners) {
    byPort.set(listener.port, [
      ...(byPort.get(listener.port) ?? []),
      {
        port: listener.port,
        pid: listener.pid,
      },
    ]);
  }
  return byPort;
}

function getWindowsPortOwners(port) {
  if (!windowsPortOwnerCache) {
    windowsPortOwnerCache = getWindowsPortOwnersForPorts([
      ...LOCAL_DEV_CONFIG.ownedHttpPorts,
      ...LOCAL_DEV_CONFIG.requiredFreePorts,
    ]);
  }
  return windowsPortOwnerCache.get(Number(port)) ?? [];
}

function getUnixPortOwners(port) {
  const portPattern = new RegExp(`(^|[\\s\\[])(?:[\\w.*:-]+|\\[[^\\]]+\\]):${Number(port)}\\b`);
  for (const command of [
    ["lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"]],
    ["ss", ["-ltnp"]],
    ["netstat", ["-anp", "tcp"]],
  ]) {
    try {
      const output = execFileSync(command[0], command[1], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const matchingLines = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /\bLISTEN\b|\(LISTEN\)/.test(line) && portPattern.test(line));
      if (!matchingLines.length) continue;
      return [{ port, pid: null, name: command[0], commandLine: matchingLines.slice(0, 6).join(" ") }];
    } catch {}
  }
  return [];
}

function getPortOwners(port) {
  return process.platform === "win32" ? getWindowsPortOwners(port) : getUnixPortOwners(port);
}

function ownerText(owner) {
  hydrateOwnerDetails(owner);
  return [owner.commandLine, owner.parentCommandLine].filter(Boolean).map(redact).join("\n");
}

function hydrateOwnerDetails(owner) {
  if (process.platform !== "win32" || !owner?.pid || owner.commandLine || owner.name) return;
  if (!windowsProcessDetailCache.has(owner.pid)) {
    windowsProcessDetailCache.set(owner.pid, getWindowsProcessDetails([owner.pid]).get(owner.pid) ?? {});
  }
  const detail = windowsProcessDetailCache.get(owner.pid);
  owner.name = detail.name;
  owner.commandLine = detail.commandLine;
  owner.parentCommandLine = detail.parentCommandLine;
}

function ownerMentionsRoot(owner) {
  const haystack = ownerText(owner).replaceAll("/", "\\").toLowerCase();
  const needle = path.normalize(root).replaceAll("/", "\\").toLowerCase();
  return haystack.includes(needle);
}

function requestJson(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(`${url}${url.includes("?") ? "&" : "?"}identityCheck=${Date.now()}`, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        if ((response.statusCode ?? 0) < 200 || (response.statusCode ?? 0) >= 300) {
          reject(new Error(`HTTP ${response.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

function isPortListening(port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: LOCAL_DEV_CONFIG.host, port: Number(port) });
    let settled = false;
    function finish(value) {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    }
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.on("connect", () => finish(true));
    socket.on("error", () => finish(false));
  });
}

async function verifyOwnedHttpPort(port) {
  const url = port === LOCAL_DEV_CONFIG.devPort
    ? LOCAL_DEV_CONFIG.identityUrl
    : `http://${LOCAL_DEV_CONFIG.host}:${port}/api/healthz`;
  try {
    const payload = await requestJson(url);
    if (payload.projectId !== LOCAL_DEV_CONFIG.projectId) {
      fail(`Port ${port} responded but projectId was "${payload.projectId ?? "(missing)"}", expected "${LOCAL_DEV_CONFIG.projectId}".`);
      return false;
    }
    return true;
  } catch (error) {
    warn(`Port ${port} is listening but identity endpoint could not be verified at ${url}: ${error.message}`);
    return false;
  }
}

async function auditLivePorts() {
  for (const port of LOCAL_DEV_CONFIG.ownedHttpPorts) {
    if (!(await isPortListening(port))) {
      console.log(`[port-isolation] port ${port}: free`);
      continue;
    }
    console.log(`[port-isolation] port ${port}: listening`);
    const verified = await verifyOwnedHttpPort(port);
    if (verified) {
      console.log(`[port-isolation] port ${port}: identity verified for ${LOCAL_DEV_CONFIG.projectId}`);
      continue;
    }
    const owners = getPortOwners(port);
    if (!owners.length) {
      fail(`Port ${port} is listening but process ownership could not be resolved and HTTP identity did not verify.`);
      continue;
    }
    for (const owner of owners) {
      const detail = `port ${port} PID ${owner.pid ?? "unknown"} ${owner.name ?? ""}: ${ownerText(owner) || "(command unavailable)"}`;
      if (ownerMentionsRoot(owner)) fail(`Port ${port} is owned by this repo but HTTP identity did not verify; restart it with npm run dev:safe. ${detail}`);
      else fail(`DANGEROUS SERVER IDENTITY MISMATCH: ${detail}`);
    }
  }

  for (const port of LOCAL_DEV_CONFIG.requiredFreePorts) {
    if (!(await isPortListening(port))) {
      console.log(`[port-isolation] fixture/proof port ${port}: free`);
      continue;
    }
    const owners = getPortOwners(port);
    if (!owners.length) {
      fail(`Fixture/proof port ${port} must be free before Playwright/proof runs, but it is listening and process ownership could not be resolved.`);
      continue;
    }
    for (const owner of owners) {
      fail(`Fixture/proof port ${port} must be free before Playwright/proof runs. Occupied by PID ${owner.pid ?? "unknown"} ${owner.name ?? ""}: ${ownerText(owner) || "(command unavailable)"}`);
    }
  }
}

function shouldSkipDir(name) {
  return excludedDirs.has(name) || excludedDirPrefixes.some((prefix) => name.startsWith(prefix));
}

function walkFiles(start) {
  const files = [];
  const stack = [start];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!shouldSkipDir(entry.name)) stack.push(filePath);
      } else if (entry.isFile()) {
        const stats = fs.statSync(filePath);
        const ext = path.extname(entry.name).toLowerCase();
        if (stats.size <= 2_000_000 && (sourceExtensions.has(ext) || docExtensions.has(ext) || entry.name.startsWith("."))) {
          files.push(filePath);
        }
      }
    }
  }
  return files;
}

function isSafeException(fileRel, port, line) {
  return LOCAL_DEV_CONFIG.safeLocalUrlExceptions.some((exception) => {
    if (Number(exception.port) !== Number(port)) return false;
    if (exception.file && exception.file !== fileRel) return false;
    if (exception.contains && !line.includes(exception.contains)) return false;
    return true;
  });
}

function auditHardcodedPorts() {
  for (const filePath of walkFiles(root)) {
    const fileRel = rel(filePath);
    if (/^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb)$/i.test(fileRel)) continue;
    const ext = path.extname(filePath).toLowerCase();
    const text = fs.readFileSync(filePath, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const match of line.matchAll(localUrlPattern)) {
        const port = Number(match[1]);
        if (LOCAL_DEV_CONFIG.allowedLocalPorts.includes(port)) continue;
        if (isSafeException(fileRel, port, line)) continue;
        const lineRef = `${fileRel}:${index + 1}`;
        if (LOCAL_DEV_CONFIG.commonDefaultPorts.includes(port) && sensitiveRuntimeFilePattern.test(fileRel)) {
          fail(`${lineRef}: unsafe hardcoded common local port ${port}. Use scripts/local-dev-config.cjs or document a safe exception.`);
        } else if (!docExtensions.has(ext) && sensitiveRuntimeFilePattern.test(fileRel)) {
          warn(`${lineRef}: hardcoded local URL port ${port} is not listed as an allowed local port.`);
        }
      }
    });
  }
}

function readCandidateFile(candidate, relativePath) {
  const fullPath = path.join(candidate, relativePath);
  if (!fs.existsSync(fullPath)) return "";
  try {
    return fs.readFileSync(fullPath, "utf8");
  } catch {
    return "";
  }
}

function readCandidateJson(candidate, relativePath) {
  const text = readCandidateFile(candidate, relativePath);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isSameProjectVerificationSibling(candidate, entryName) {
  const currentName = path.basename(root);
  const expectedNames = [...verificationSiblingSuffixes].map((suffix) => `${currentName}-${suffix}`.toLowerCase());
  if (!expectedNames.includes(entryName.toLowerCase())) return false;

  const identity = readCandidateJson(candidate, ".project-identity.json");
  const packageJson = readCandidateJson(candidate, "package.json");
  return (
    identity?.projectId === LOCAL_DEV_CONFIG.projectId &&
    identity?.packageName === LOCAL_DEV_CONFIG.packageName &&
    packageJson?.name === LOCAL_DEV_CONFIG.packageName
  );
}

function extractPorts(text) {
  const ports = new Set();
  for (const match of text.matchAll(/\b(?:localhost|127\.0\.0\.1):(\d+)\b/g)) ports.add(Number(match[1]));
  for (const match of text.matchAll(/\b(?:port|PORT|expectedDevPort|expectedLocalPort)\s*[:=]\s*["']?(\d{2,5})["']?/g)) ports.add(Number(match[1]));
  return [...ports].filter((port) => Number.isInteger(port) && port > 0 && port <= 65535);
}

function auditSiblingProjects() {
  const parent = path.dirname(root);
  if (!fs.existsSync(parent)) return;
  const currentName = path.basename(root);
  const required = new Set([LOCAL_DEV_CONFIG.devPort, LOCAL_DEV_CONFIG.apiPort, ...LOCAL_DEV_CONFIG.requiredFreePorts]);
  const collisions = [];
  const siblingSummaries = [];

  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === currentName || inactiveSiblingPattern.test(entry.name)) continue;
    const candidate = path.join(parent, entry.name);
    const packageText = readCandidateFile(candidate, "package.json");
    const identityText = readCandidateFile(candidate, ".project-identity.json");
    const boundaryText = readCandidateFile(candidate, ".project-boundary.json");
    if (!packageText && !identityText && !boundaryText) continue;
    const configText = [
      packageText,
      identityText,
      boundaryText,
      readCandidateFile(candidate, "vite.config.ts"),
      readCandidateFile(candidate, "vite.config.js"),
      readCandidateFile(candidate, "next.config.js"),
      readCandidateFile(candidate, "playwright.config.ts"),
      readCandidateFile(candidate, "docker-compose.yml"),
      readCandidateFile(candidate, ".env.example"),
    ].join("\n");
    const ports = extractPorts(configText);
    const packageName = (() => {
      try {
        return packageText ? JSON.parse(packageText).name : "(unknown)";
      } catch {
        return "(unknown)";
      }
    })();
    const isVerificationSibling = isSameProjectVerificationSibling(candidate, entry.name);
    siblingSummaries.push({ path: candidate, packageName, ports });
    for (const port of ports) {
      if (isVerificationSibling && required.has(port)) continue;
      if (required.has(port)) collisions.push(`${candidate} (${packageName}) config references current-project port ${port}`);
    }
  }

  for (const summary of siblingSummaries) {
    console.log(`[port-isolation] sibling ${summary.path}: ${summary.packageName}; ports ${summary.ports.length ? summary.ports.join(", ") : "(none detected)"}`);
  }
  if (collisions.length) {
    for (const collision of collisions) fail(`Sibling port collision: ${collision}`);
  }
}

async function main() {
  assertRepoRoot();
  console.log(`[port-isolation] project: ${LOCAL_DEV_CONFIG.projectId}`);
  console.log(`[port-isolation] dev URL: ${LOCAL_DEV_CONFIG.devUrl}`);
  console.log(`[port-isolation] fixture/proof ports: ${LOCAL_DEV_CONFIG.requiredFreePorts.join(", ")}`);
  const freshCache = readFreshStaticAuditCache();
  const cacheKey = freshCache && isHotStaticAuditCache(freshCache) ? null : staticAuditCacheKey();
  const cached = freshCache && (cacheKey === null || freshCache.key === cacheKey) ? freshCache : null;
  if (cached) {
    console.log(`[port-isolation] static audit cache hit; live port ownership will still be checked.`);
    for (const message of cached.warnings ?? []) warn(message);
  } else {
    if (truthyEnv("LOCAL_PORT_AUDIT_FORCE")) {
      console.log("[port-isolation] static audit cache bypassed by LOCAL_PORT_AUDIT_FORCE=1.");
    }
    auditHardcodedPorts();
    auditSiblingProjects();
    if (!failures.length) writeStaticAuditCache(cacheKey, [...warnings]);
  }
  await auditLivePorts();

  for (const message of warnings) console.warn(`[port-isolation] warning: ${message}`);
  if (failures.length) {
    console.error("\nLocal port isolation audit failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("Local port isolation audit passed.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error("[port-isolation] audit crashed:", error.stack || error.message);
    process.exit(1);
  });
}

module.exports = {
  isSameProjectVerificationSibling,
};
