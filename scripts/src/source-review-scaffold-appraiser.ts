import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildAppraiserCoverageReport } from "./source-review-coverage.js";
import { buildSources, resolveBatch } from "./source-review-seed-batch.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");
const SCAFFOLD_DIR = path.resolve(ROOT, "reports/appraiser-scaffolds");

interface SnapshotDrug {
  slug: string;
  name: string;
  category?: string;
  stats?: Array<{ label: string; value: string }>;
  quick?: Array<{ label: string; value: string }> | null;
  sections?: Array<{ title: string; type: string; rows: Array<{ key: string; val: string }> }>;
}

function argValue(name: string, fallback = ""): string {
  const args = process.argv.slice(2);
  const prefix = `${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")) return args[index + 1];
  return fallback;
}

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

function readSnapshot(): SnapshotDrug[] {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as SnapshotDrug[];
}

function functionNameForSlug(slug: string): string {
  return `${slug.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase()).replace(/[^a-zA-Z0-9]/g, "")}Evidence`;
}

function commentLines(lines: string[]): string {
  return lines.map((line) => `// ${line}`).join("\n");
}

function renderReviewAnchors(drug: SnapshotDrug): string {
  const lines = [
    `Snapshot anchors for ${drug.slug} / ${drug.name}:`,
    "Stats:",
    ...(drug.stats ?? []).map((stat) => `- ${stat.label}: ${stat.value}`),
    "Quick rows:",
    ...(drug.quick ?? []).map((row) => `- ${row.label}: ${row.value}`),
    "Sections:",
    ...(drug.sections ?? []).flatMap((section) => [
      `- ${section.type} / ${section.title}`,
      ...section.rows.map((row) => `  - ${row.key}: ${row.val}`),
    ]),
  ];
  return commentLines(lines);
}

export function templateContainsPlaceholderMarkers(template: string): boolean {
  return template.includes("TODO") || template.includes("example.invalid") || template.includes("replace-with-public-source");
}

function renderTemplate(drug: SnapshotDrug, batch: string, checkedAt: string, sourceIds: string[], requiredSourceTypes: string[], nextRequiredSources: string[]): string {
  const fnName = functionNameForSlug(drug.slug);
  const sourceComments = sourceIds.length > 0 ? sourceIds.map((sourceId) => `// - ${sourceId}`).join("\n") : "// - none recorded yet";
  const requiredComments = requiredSourceTypes.map((sourceType) => `// - ${sourceType}`).join("\n");
  const nextComments = nextRequiredSources.length > 0 ? nextRequiredSources.map((item) => `// - ${item}`).join("\n") : "// - Review existing source records and extract claims.";
  return `import type { SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  quickEdit,
  rowEdit,
  sourceReviewEdit,
  statEdit,
  upsertRowEdit,
} from "./source-review-appraiser-helpers.js";

// Batch: ${batch}
// Required source types before clinical/regulatory edits:
${requiredComments}
// Existing source IDs from current cache:
${sourceComments}
// Next required source work:
${nextComments}
//
// Review checklist:
// - identity/access
// - dose and maximum dose
// - renal/hepatic advice
// - pregnancy/lactation advice
// - contraindications/populations
// - interactions
// - monitoring/cautions
// - counselling/pearls
// - patient metadata
// - Source Review row
//
${renderReviewAnchors(drug)}

export function ${fnName}(drug: DrugRecord, checkedAt = "${checkedAt}"): TrialEvidence {
  const ids = {
    // TODO: replace with exact public Australian source identifiers.
    pi: appraiserSourceId("${drug.slug}", "tga-pi", checkedAt),
    pbs: appraiserSourceId("${drug.slug}", "pbs", checkedAt),
  };
  const cachePath = appraiserSourceCachePath("${drug.slug}");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.pi,
      drugSlug: "${drug.slug}",
      sourceType: "tga-pi",
      title: "TODO: ${drug.name} Australian Product Information",
      url: "https://example.invalid/replace-with-public-source",
      cachePath,
      checkedAt,
      lookupTerm: "${drug.name} Australian Product Information",
      supports: ["slug:${drug.slug}", "TODO: reviewed source claims"],
      limitations: ["TODO: replace before registering this appraiser. Placeholder sources must never be used for edits."],
    },
  ];

  const edits = [
    // TODO: add exact before/after edits only after source claims are reviewed.
    // statEdit(drug, "Half-life", "TODO", "TODO source-backed reason.", [ids.pi]),
    // quickEdit(drug, "Avoid / Cautions", "TODO", "TODO source-backed reason.", [ids.pi], "tga-pi"),
    // rowEdit(drug, "summary", "Clinical Focus", "TODO", "TODO source-backed reason.", [ids.pi], "clinical", "tga-pi"),
    // upsertRowEdit(drug, "contra", "Renal", "TODO", undefined, "TODO source-backed reason.", [ids.pi], "clinical", "tga-pi"),
    // sourceReviewEdit(drug, \`Source Check — TODO sources checked \${checkedAt} for this entry.\`, "Adds source-review trail.", [ids.pi]),
  ].filter(Boolean);

  return { sources, proposedEdits: edits };
}

// Batch: ${batch}
// Registration step after completion:
// 1. Move this function into the correct source-review-appraisers-<batch>.ts module.
// 2. Add it to SOURCE_REVIEW_APPRAISERS only after placeholder source URLs and TODO edits are removed.
// 3. Run content:coverage and content:verify:edited.
`;
}

function runCli(): void {
  const slug = argValue("--slug");
  if (!slug) throw new Error("Missing --slug <drug-slug>.");
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const snapshot = readSnapshot();
  const drug = snapshot.find((entry) => entry.slug === slug);
  if (!drug) throw new Error(`Could not find "${slug}" in scripts/src/drugs-snapshot.json.`);
  const coverageReport = buildAppraiserCoverageReport(checkedAt, {}, snapshot);
  const coverage = coverageReport.records.find((record) => record.slug === slug);
  if (!coverage) throw new Error(`Could not resolve coverage batch for "${slug}".`);
  const batch = resolveBatch(coverage.batch, snapshot);
  const sourceIds = buildSources(batch, new Map(snapshot.map((entry) => [entry.slug, entry])), checkedAt)
    .filter((source) => source.drugSlug === slug)
    .map((source) => source.sourceId);
  const template = renderTemplate(drug, coverage.batch, checkedAt, sourceIds, coverage.requiredSourceTypes, coverage.nextRequiredSources);

  if (!hasFlag("--write")) {
    console.log(template);
    return;
  }

  if (templateContainsPlaceholderMarkers(template)) {
    throw new Error(
      "Appraiser scaffold contains placeholder markers. Replace all TODO fields and example.invalid URLs with exact public Australian sources before writing.",
    );
  }

  mkdirSync(SCAFFOLD_DIR, { recursive: true });
  const outPath = path.resolve(SCAFFOLD_DIR, `${slug}.appraiser.ts`);
  writeFileSync(outPath, template, "utf8");
  console.log(`Appraiser scaffold written: ${path.relative(ROOT, outPath).replace(/\\/g, "/")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
