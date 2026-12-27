#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const DEFAULT_BASE = "origin/main";
const DEFAULT_HEAD = "HEAD";
const cliArgs = process.argv.slice(2);

const options = {
  base: process.env.MEDICATIONS_API_CODEGEN_BASE ?? DEFAULT_BASE,
  head: process.env.MEDICATIONS_API_CODEGEN_HEAD ?? DEFAULT_HEAD,
  strictMissingRefs: false,
  showUsage: false,
};

for (let i = 0; i < cliArgs.length; i += 1) {
  const arg = cliArgs[i];

  if (arg === "--base" || arg === "--head") {
    if (i + 1 >= cliArgs.length) {
      console.error(`[codegen-drift-check] ${arg} requires a reference value.`);
      process.exit(1);
    }
    options[arg.slice(2)] = cliArgs[i + 1];
    i += 1;
    continue;
  }

  if (arg.startsWith("--base=")) {
    options.base = arg.slice("--base=".length);
    continue;
  }

  if (arg.startsWith("--head=")) {
    options.head = arg.slice("--head=".length);
    continue;
  }

  if (arg === "--strict-missing-refs" || arg === "--strict-missing-ref") {
    options.strictMissingRefs = true;
    continue;
  }

  if (arg === "--help" || arg === "-h") {
    options.showUsage = true;
    continue;
  }

  console.error(`[codegen-drift-check] Unknown option: ${arg}`);
  process.exit(1);
}

if (options.showUsage) {
  console.log(`Usage:
  node scripts/codegen-drift-check.mjs [--base <ref>] [--head <ref>] [--strict-missing-refs]

  --base <ref>   Base branch/ref to compare contract changes from. Defaults to origin/main.
  --head <ref>   Head branch/ref to compare to. Defaults to HEAD.
  --strict-missing-refs
                 In check-only mode, fail if base/head refs are missing. Without this flag,
                 missing refs are reported and the command remains non-fatal (fallback behavior).
`);
  process.exit(0);
}

const command = process.platform === "win32" ? (process.env.ComSpec ?? "cmd.exe") : "pnpm";
const codegenArgs = [
  ...(process.platform === "win32" ? ["/d", "/c", "pnpm"] : []),
  "--filter",
  "@workspace/api-spec",
  "run",
  "codegen",
  "--",
  "--check-only",
  "--base",
  options.base,
  "--head",
  options.head,
];

if (options.strictMissingRefs) {
  codegenArgs.push("--strict-missing-refs");
}

const result = spawnSync(command, codegenArgs, {
  encoding: "utf8",
  stdio: "inherit",
  shell: false,
});

if (result.error) {
  console.error(`[codegen-drift-check] Failed to invoke pnpm: ${result.error.message}`);
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
