import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

interface Finding { file: string; message: string }

const findings: Finding[] = [];

function rel(file: string): string {
  return relative(ROOT, file).replace(/\\/g, "/");
}

function fail(file: string, message: string): void {
  findings.push({ file: rel(file), message });
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const file = join(dir, entry);
    const r = rel(file);
    // `.local` is gitignored harness scratch (e.g. orphaned verification
    // worktrees from other branches) — not part of the tracked Medications
    // export this audit guards, so skip it like the build dirs. `.claude` is
    // NOT gitignored, so it stays in scope: any tracked file there is exported
    // and must still be scanned for unrelated-app markers.
    if (["node_modules", "dist", ".git", "playwright-report", "test-results", "reports", ".local"].includes(entry)) continue;
    if (r === "docs/extraction-report.md" || r === "scripts/src/identity-audit.ts") continue;
    const stat = statSync(file);
    if (stat.isDirectory()) walk(file, acc);
    else acc.push(file);
  }
  return acc;
}

for (const dir of ["artifacts/drug-guide", "artifacts/mockup-sandbox"]) {
  const abs = resolve(ROOT, dir);
  if (existsSync(abs)) fail(abs, "Excluded app root is present in the clean Medications export.");
}

for (const file of [".replit", ".replitignore", "replit.nix", "replit.md", "database-dump.sql.gz", ".pnpm-debug.log"]) {
  const abs = resolve(ROOT, file);
  if (existsSync(abs)) fail(abs, "Excluded source/export artifact is present in the clean Medications export.");
}

const blockedPatterns = [
  /Replit Agent is building/i,
  /Mockup Canvas/i,
  /mockup-sandbox/i,
  /Psychiatry Services Navigator/i,
  /psychiatry-master-pwa/i,
];

for (const file of walk(ROOT)) {
  if (!/\.(ts|tsx|js|mjs|json|md|yaml|yml|html|css|txt|ps1|Dockerfile)$/.test(file) && !file.endsWith("Dockerfile")) continue;
  const body = readFileSync(file, "utf8");
  for (const pattern of blockedPatterns) {
    if (pattern.test(body)) fail(file, "Blocked unrelated-app marker found: " + pattern);
  }
}

if (findings.length > 0) {
  console.error("Identity audit failed:");
  for (const finding of findings) console.error("- " + finding.file + ": " + finding.message);
  process.exit(1);
}

console.log("Identity audit passed: clean Medications export contains no known unrelated app roots or markers.");
