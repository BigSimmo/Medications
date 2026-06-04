/**
 * Validate converted drug JSON against the website's contract.
 *
 * Reads one or more JSON files (or a directory of .json files) and runs every
 * drug entry through the EXACT same Zod schema used by the API server, plus
 * renderer-aware lint rules derived from the live drug-guide.js constants.
 *
 * Checks performed (in order) — see drug-contract.ts lintEntry():
 *   1. Zod drugCreateSchema  — the real server schema (artifacts/api-server/src/drug-schema.ts)
 *   2. Schedule allowlist    — must be UNSCHEDULED or one of S2|S3|…|S10
 *   3. Accent palette        — must be a renderer C_* palette hex
 *   4. Stat cap              — ≤ STAT_CAP tiles
 *   5. Quick cap             — ≤ QUICK_CAP rows
 *   6. Section type          — must be a known SEC_CLS code
 *   7. Severity placement    — prefixes only in risk|contra|inter|mon|spec|safe
 *   8. Severity word         — word must be a recognised pill style
 *   9. Tags placement        — only on ind rows; only PBS|TGA|OFF
 *   10. Patient metadata     — row-level metadata must match the shared API schema
 *   11. Placeholder text     — no TODO/TBD/FIXME style placeholder rows
 *
 * Exit codes:
 *   0  All entries valid
 *   1  One or more violations found
 *   2  Tooling failure (unreadable file, invalid JSON)
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run validate-drug-json -- <file.json>
 *   pnpm --filter @workspace/scripts run validate-drug-json -- ./dir/
 *   pnpm --filter @workspace/scripts run validate-drug-json -- a.json b.json
 */

import { readFileSync, statSync, readdirSync } from "fs";
import { resolve, extname, basename } from "path";
import { lintEntry } from "./drug-contract.js";

// ─── File loading helpers ─────────────────────────────────────────────────

function collectJsonFiles(inputPath: string): string[] {
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(inputPath);
  } catch {
    console.error(`ERROR: "${inputPath}" not found or permission denied.`);
    process.exit(2);
  }
  if (st.isDirectory()) {
    const files = readdirSync(inputPath)
      .filter((f) => extname(f).toLowerCase() === ".json")
      .map((f) => resolve(inputPath, f))
      .sort();
    if (files.length === 0) {
      console.error(`ERROR: No .json files found in "${inputPath}".`);
      process.exit(2);
    }
    return files;
  }
  return [resolve(inputPath)];
}

function loadEntries(filePath: string): unknown[] {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (err) {
    console.error(`ERROR: Cannot read "${filePath}": ${err}`);
    process.exit(2);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    console.error(`ERROR: Invalid JSON in "${filePath}": ${err}`);
    process.exit(2);
  }
  return Array.isArray(parsed) ? parsed : [parsed];
}

// ─── Main ─────────────────────────────────────────────────────────────────

const verbose = process.env.VALIDATE_DRUG_JSON_VERBOSE === "1" || process.argv.includes("--verbose");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));

if (args.length === 0) {
  console.error(
    "Usage: pnpm --filter @workspace/scripts run validate-drug-json -- <file.json|dir/> [file2.json …]",
  );
  process.exit(2);
}

const filePaths = args.flatMap(collectJsonFiles);

let totalEntries = 0;
let totalViolations = 0;

for (const filePath of filePaths) {
  const label = basename(filePath);
  const entries = loadEntries(filePath);

  for (let i = 0; i < entries.length; i++) {
    totalEntries++;
    const entry = entries[i];
    const d = entry as Record<string, unknown>;
    const name = typeof d.name === "string" ? d.name : `entry[${i}]`;
    const violations = lintEntry(entry);

    if (violations.length === 0 && verbose) {
      console.log(`  ✓  ${name}  (${label})`);
    } else if (violations.length > 0) {
      totalViolations += violations.length;
      console.log(`  ✗  ${name}  (${label}) — ${violations.length} violation(s):`);
      for (const v of violations) {
        console.log(`       [${v.field}] ${v.msg}`);
      }
    }
  }
}

console.log(
  `\n${totalEntries} entr${totalEntries === 1 ? "y" : "ies"} checked — ` +
    (totalViolations === 0 ? `all valid.` : `${totalViolations} violation(s) found.`),
);

process.exit(totalViolations > 0 ? 1 : 0);
