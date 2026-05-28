const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");

const root = LOCAL_DEV_CONFIG.repoRoot;
const failures = [];
const warnings = [];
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
    windowsHide: true,
  }).trim();
  if (!output) return [];
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function getWindowsPortOwners(port) {
  const script = `
$listeners = @(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue)
$rows = foreach ($listener in $listeners) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
  $parent = if ($proc) { Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue } else { $null }
  [pscustomobject]@{
    port = $listener.LocalPort
    pid = $listener.OwningProcess
    name = $proc.Name
    commandLine = $proc.CommandLine
    parentCommandLine = $parent.CommandLine
  }
}
$rows | ConvertTo-Json -Compress
`;
  try {
    return powershellJson(script);
  } catch {
    return [];
  }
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
  return [owner.commandLine, owner.parentCommandLine].filter(Boolean).map(redact).join("\n");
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
    const owners = getPortOwners(port);
    if (!owners.length) {
      console.log(`[port-isolation] port ${port}: free`);
      continue;
    }
    console.log(`[port-isolation] port ${port}: listening`);
    const verified = await verifyOwnedHttpPort(port);
    if (verified) {
      console.log(`[port-isolation] port ${port}: identity verified for ${LOCAL_DEV_CONFIG.projectId}`);
      continue;
    }
    for (const owner of owners) {
      const detail = `port ${port} PID ${owner.pid ?? "unknown"} ${owner.name ?? ""}: ${ownerText(owner) || "(command unavailable)"}`;
      if (ownerMentionsRoot(owner)) fail(`Port ${port} is owned by this repo but HTTP identity did not verify; restart it with npm run dev:safe. ${detail}`);
      else fail(`DANGEROUS SERVER IDENTITY MISMATCH: ${detail}`);
    }
  }

  for (const port of LOCAL_DEV_CONFIG.requiredFreePorts) {
    const owners = getPortOwners(port);
    if (!owners.length) {
      console.log(`[port-isolation] fixture/proof port ${port}: free`);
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
    if (!entry.isDirectory() || entry.name === currentName) continue;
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
    siblingSummaries.push({ path: candidate, packageName, ports });
    for (const port of ports) {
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
  auditHardcodedPorts();
  auditSiblingProjects();
  await auditLivePorts();

  for (const message of warnings) console.warn(`[port-isolation] warning: ${message}`);
  if (failures.length) {
    console.error("\nLocal port isolation audit failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("Local port isolation audit passed.");
}

main().catch((error) => {
  console.error("[port-isolation] audit crashed:", error.stack || error.message);
  process.exit(1);
});
