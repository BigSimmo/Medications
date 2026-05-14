/**
 * Validate reviewed intake candidate files.
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run intake:validate -- data/intake/candidates/acme.candidate.json
 *   pnpm --filter @workspace/scripts run intake:validate -- data/intake/candidates
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { validateIntakeCandidate } from "./intake-candidate.js";

const ROOT = resolve(import.meta.dirname, "../..");

function resolveInputPath(inputPath: string): string {
  try {
    statSync(resolve(inputPath));
    return resolve(inputPath);
  } catch {
    return resolve(ROOT, inputPath);
  }
}

function collectJsonFiles(inputPath: string): string[] {
  const fullPath = resolveInputPath(inputPath);
  const stat = statSync(fullPath);
  if (!stat.isDirectory()) return [fullPath];

  return readdirSync(fullPath)
    .filter((name) => extname(name).toLowerCase() === ".json")
    .map((name) => join(fullPath, name))
    .sort();
}

const inputs = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (inputs.length === 0) {
  console.error("Usage: intake:validate -- <candidate.json|directory> [more files]");
  process.exit(2);
}

let files: string[] = [];
try {
  files = inputs.flatMap(collectJsonFiles);
} catch (err) {
  console.error(`ERROR: ${(err as Error).message}`);
  process.exit(2);
}

let totalFailures = 0;
let totalWarnings = 0;

for (const filePath of files) {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (err) {
    console.error(`✗ ${basename(filePath)}: invalid JSON: ${(err as Error).message}`);
    totalFailures++;
    continue;
  }

  const result = validateIntakeCandidate(raw);
  const failures = result.findings.filter((f) => f.level === "fail");
  const warnings = result.findings.filter((f) => f.level === "warn");
  totalFailures += failures.length;
  totalWarnings += warnings.length;

  const name = result.candidate?.payload && typeof result.candidate.payload === "object"
    ? ((result.candidate.payload as { name?: unknown }).name ?? basename(filePath))
    : basename(filePath);

  if (failures.length === 0) {
    console.log(`✓ ${String(name)} — ${result.canApply ? "ready to apply" : "valid but gated"}`);
  } else {
    console.log(`✗ ${String(name)} — ${failures.length} failure(s)`);
  }

  for (const finding of result.findings) {
    console.log(`   [${finding.level}] ${finding.field}: ${finding.msg}`);
  }
}

console.log(
  `\n${files.length} candidate file${files.length === 1 ? "" : "s"} checked — ` +
    `${totalFailures} failure(s), ${totalWarnings} warning(s).`,
);

process.exit(totalFailures > 0 ? 1 : 0);
