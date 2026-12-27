#!/usr/bin/env node
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const OPENAPI_PATH = "openapi.yaml";
const DEFAULT_REF_CANDIDATES = ["origin/main", "main"];
const DEFAULT_FORCE = process.env.MEDICATIONS_API_CODEGEN_FORCE === "1";
const DEFAULT_STRICT_MISSING_REFS = process.env.MEDICATIONS_API_CODEGEN_STRICT_MISSING_REFS === "1";
const DEFAULT_BASE = process.env.MEDICATIONS_API_CODEGEN_BASE;
const DEFAULT_HEAD = process.env.MEDICATIONS_API_CODEGEN_HEAD;

const cliArgs = process.argv.slice(2);
const options = {
  base: null,
  head: "HEAD",
  force: false,
  checkOnly: false,
  strictMissingRefs: DEFAULT_STRICT_MISSING_REFS,
  showUsage: false,
};

for (let i = 0; i < cliArgs.length; i += 1) {
  const arg = cliArgs[i];

  if (arg === "--") {
    continue;
  }

  if (arg === "--force") {
    options.force = true;
    continue;
  }

  if (arg === "--head" || arg === "--base") {
    if (i + 1 >= cliArgs.length) {
      console.error(`[api-spec:codegen] ${arg} requires a reference value.`);
      process.exit(1);
    }
    options[arg.slice(2)] = cliArgs[i + 1];
    i += 1;
    continue;
  }

  if (arg.startsWith("--head=")) {
    options.head = arg.slice("--head=".length);
    continue;
  }

  if (arg.startsWith("--base=")) {
    options.base = arg.slice("--base=".length);
    continue;
  }

  if (arg === "--help" || arg === "-h") {
    options.showUsage = true;
    continue;
  }

  if (arg === "--check-only") {
    options.checkOnly = true;
    continue;
  }

  if (arg === "--strict-missing-refs" || arg === "--strict-missing-ref") {
    options.strictMissingRefs = true;
    continue;
  }

  console.error(`[api-spec:codegen] Unknown option: ${arg}`);
  process.exit(1);
}

if (options.showUsage) {
  console.log(`Usage:
  pnpm --filter @workspace/api-spec run codegen [-- --base <ref>] [-- --head <ref>] [--force] [--check-only]

  --base <ref>   Optional commit/branch reference to compare contract changes against
                 (defaults to upstream branch, then origin/main, then main).
  --head <ref>   Optional head reference to compare from (defaults to HEAD).
  --force        Always run Orval, even when contract is unchanged.
  --check-only   Exit 1 if openapi.yaml differs from base, even when clients were regenerated; changes nothing.
                 Missing refs only fail in strict mode.
  --strict-missing-refs
                 In check-only mode, fail fast if base/head refs are missing.
`);
  process.exit(0);
}

if (!options.base) options.base = DEFAULT_BASE || null;
if (options.head === "HEAD" && DEFAULT_HEAD) options.head = DEFAULT_HEAD;
if (DEFAULT_FORCE) options.force = true;

function runGit(args, allowFailure = false) {
  const result = spawnSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.status !== 0) {
    if (allowFailure) return null;
    const output = (result.stderr || "").toString().trim();
    const detail = output ? `\n${output}` : "";
    console.error(`[api-spec:codegen] git command failed: git ${args.join(" ")}${detail}`);
    process.exit(result.status ?? 1);
  }

  return (result.stdout || "").toString().trim();
}

function hasGitRef(ref) {
  return Boolean(runGit(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], true));
}

function gitDiffFiles(base, head, path) {
  const range = `${base}...${head}`;
  const output = runGit(["diff", "--relative", "--name-only", range, "--", path]);
  if (!output) return false;
  return output.split(/\r?\n/).some((line) => line.trim() === OPENAPI_PATH);
}

function workingTreeContractChanges(path) {
  const unstaged = runGit(["diff", "--relative", "--name-only", "--", path]);
  if (unstaged?.split(/\r?\n/).some((line) => line === path)) return true;

  const staged = runGit(["diff", "--relative", "--cached", "--name-only", "--", path]);
  if (staged?.split(/\r?\n/).some((line) => line === path)) return true;

  return false;
}

function resolveDefaultBase() {
  const upstream = runGit(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], true);
  if (upstream && hasGitRef(upstream)) return upstream;

  for (const candidate of DEFAULT_REF_CANDIDATES) {
    if (hasGitRef(candidate)) return candidate;
  }

  return null;
}

function formatMissingRefs(missingRefs) {
  return missingRefs.map((entry) => `- ${entry}`).join("\n");
}

function finalize({ shouldRun, message, missingRefs = false }) {
  if (shouldRun) {
    console.log(message || "[api-spec:codegen] Contract changes detected; running Orval.");
    if (options.checkOnly) {
      console.log("[api-spec:codegen] check-only requested; skipping execution. Regenerate and review the clients.");
      process.exit(missingRefs ? 0 : 1);
    }
    runCodegen();
    process.exit(0);
  }

  console.log(message || "[api-spec:codegen] No contract changes detected; skipping generated artifact regeneration.");
  process.exit(0);
}

function runCodegen() {
  const orvalPath = resolve(
    process.cwd(),
    "node_modules",
    ".bin",
    process.platform === "win32" ? "orval.cmd" : "orval",
  );
  const command = existsSync(orvalPath) ? orvalPath : "orval";
  const result = spawnSync(command, ["--config", "./orval.config.ts"], {
    encoding: "utf8",
    stdio: "inherit",
    cwd: process.cwd(),
    shell: false,
  });

  if (result.status !== 0) {
    const fallbackCommand = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
    const fallback = spawnSync(fallbackCommand, ["exec", "orval", "--config", "./orval.config.ts"], {
      encoding: "utf8",
      stdio: "inherit",
      cwd: process.cwd(),
      shell: false,
    });

    if (fallback.status !== 0) {
      const message = (fallback.stderr || result.stderr || "").toString().trim();
      console.error(`[api-spec:codegen] Orval execution failed: ${message || "unknown error"}`);
      process.exit(fallback.status ?? result.status ?? 1);
    }
  }
}

let baseRef = options.base;
if (!baseRef) baseRef = resolveDefaultBase();
const headRef = options.head || "HEAD";

if (options.force) {
  finalize({ shouldRun: true, message: "[api-spec:codegen] Force flag set. Running Orval regardless of contract diff." });
}

const hasLocalContractChange = workingTreeContractChanges(OPENAPI_PATH);
if (hasLocalContractChange) {
  finalize({
    shouldRun: true,
    message: "[api-spec:codegen] openapi.yaml has working-tree changes; regenerating artifacts.",
  });
}

const missingRefs = [];
if (!hasGitRef(headRef)) {
  missingRefs.push(`head: ${JSON.stringify(headRef)}`);
}
if (!baseRef) {
  missingRefs.push(`base: no default base found (try --base, MEDICATIONS_API_CODEGEN_BASE, then origin/main, main)`);
} else if (!hasGitRef(baseRef)) {
  missingRefs.push(`base: ${JSON.stringify(baseRef)}`);
}

if (missingRefs.length > 0) {
  const missingMessage = `[api-spec:codegen] Missing references required for contract guard:\n${formatMissingRefs(missingRefs)}`;
  const strategyMessage = options.strictMissingRefs
    ? "[api-spec:codegen] strict-missing-refs is enabled; failing check-only so CI is deterministic."
    : "[api-spec:codegen] fallback behavior enabled; running generation for safety.";
  const message = `${missingMessage}\n${strategyMessage}`;

  if (options.strictMissingRefs && options.checkOnly) {
    console.error(message);
    process.exit(1);
  }

  finalize({
    shouldRun: true,
    missingRefs: true,
    message,
  });
}

if (baseRef === headRef) {
  finalize({
    shouldRun: false,
    message: `[api-spec:codegen] Base and head are both "${baseRef}". Skipping generation unless working-tree contract changes are present.`,
  });
}

const hasContractDiff = gitDiffFiles(baseRef, headRef, OPENAPI_PATH);
if (!hasContractDiff) {
  finalize({
    shouldRun: false,
    message: `[api-spec:codegen] No openapi.yaml diff between ${baseRef}...${headRef}; skipping api-client-react/api-zod artifact generation.`,
  });
}

finalize({
  shouldRun: true,
  message: `[api-spec:codegen] Contract drift detected for ${OPENAPI_PATH} between ${baseRef}...${headRef}; regenerating artifacts.`,
});
