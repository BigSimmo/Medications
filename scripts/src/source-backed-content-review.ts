import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_EVIDENCE_PATH,
  DEFAULT_SNAPSHOT_PATH,
  ROOT,
  readJsonFile,
  readOptionalEvidenceFile,
  resolveFromRoot,
} from "./content-workflow-files.js";
import { lintEntry } from "./drug-contract.js";
import {
  PUBLIC_SOURCE_PRIORITY,
  SOURCE_BACKED_REVIEW_PROMPT,
  SOURCE_REVIEW_POLICY_VERSION,
  classifySourceReviewStatus,
  recommendedPublicSourcesForDrug,
  sourceReviewEvidenceFileSchema,
  validateProposedEditsWithSources,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";

const DEFAULT_OUT_DIR = path.resolve(ROOT, "reports");

function argValue(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

interface DrugStat {
  label: string;
  value: string;
  cls: string;
  flag: string;
}

interface DrugSectionRow {
  key: string;
  val: string;
  tags?: string[];
  patient?: Record<string, unknown>;
}

interface DrugSection {
  title: string;
  type: string;
  rows: DrugSectionRow[];
}

interface DrugQuickRow {
  label: string;
  value: string;
}

interface DrugRecord {
  slug: string;
  name: string;
  class: string;
  subclass: string;
  category: string;
  accent: string;
  tag: string;
  schedule: string;
  stats: DrugStat[];
  sections: DrugSection[];
  quick?: DrugQuickRow[] | null;
}

interface ContentFinding {
  severity: "fail" | "warn" | "info";
  bucket: "source-independent" | "needs-manual-source-review" | "source-backed-proposal";
  location: string;
  issue: string;
  action: string;
}

interface ContentReviewEntry {
  slug: string;
  name: string;
  reviewedAt: string;
  sourceStatus: ReturnType<typeof classifySourceReviewStatus>;
  publicSourcesChecked: SourceEvidence[];
  sectionsReviewed: string[];
  findings: ContentFinding[];
  proposedEdits: ProposedSnapshotEdit[];
  unresolvedSourceGaps: Array<{ location: string; reason: string; suggestedSources: string[] }>;
}

const snapshotPath = resolveFromRoot(argValue("--snapshot", DEFAULT_SNAPSHOT_PATH));
const evidencePath = resolveFromRoot(argValue("--evidence", DEFAULT_EVIDENCE_PATH));
const outDir = path.resolve(ROOT, argValue("--out-dir", DEFAULT_OUT_DIR));

function writeJson(filePath: string, payload: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function locationForRow(section: DrugSection, sectionIndex: number, row: DrugSectionRow, rowIndex: number): string {
  return `sections[${sectionIndex}].${section.type}.${section.title}.rows[${rowIndex}].${row.key}`;
}

function reviewDrug(
  drug: DrugRecord,
  reviewedAt: string,
  evidenceBySlug: Map<string, SourceEvidence[]>,
  editsBySlug: Map<string, ProposedSnapshotEdit[]>,
): ContentReviewEntry {
  const entrySources = evidenceBySlug.get(drug.slug) ?? [];
  const proposedEdits = editsBySlug.get(drug.slug) ?? [];
  const findings: ContentFinding[] = lintEntry(drug).map((violation) => ({
    severity: "fail",
    bucket: "source-independent",
    location: violation.field,
    issue: violation.msg,
    action: "Fix the snapshot structure, then re-run content review and validate-drug-json.",
  }));

  for (const edit of proposedEdits) {
    findings.push({
      severity: edit.humanClinicalReviewRequired ? "warn" : "info",
      bucket: "source-backed-proposal",
      location: edit.location,
      issue: `Proposed ${edit.riskLevel} edit is ready for review.`,
      action: "Review source evidence, then approve or reject before applying to the snapshot.",
    });
  }

  const sectionsReviewed = [
    "identity fields",
    "schedule",
    "stats",
    "quick prescribing card",
    ...drug.sections.map((section) => `${section.type}: ${section.title}`),
  ];

  const unresolvedSourceGaps = [
    {
      location: "entry",
      reason:
        entrySources.length === 0
          ? "No exact public source evidence has been recorded for this entry, so clinical facts were not changed."
          : "Only recorded source-backed proposals may change clinical or regulatory content.",
      suggestedSources: recommendedPublicSourcesForDrug(drug.name).map((source) => source.url),
    },
  ];

  for (const [sectionIndex, section] of drug.sections.entries()) {
    for (const [rowIndex, row] of section.rows.entries()) {
      if (!row.key.trim() || !row.val.trim()) continue;
      if (entrySources.length === 0 && ["dose", "contra", "inter", "mon", "risk", "safe", "spec", "ind"].includes(section.type)) {
        findings.push({
          severity: "info",
          bucket: "needs-manual-source-review",
          location: locationForRow(section, sectionIndex, row, rowIndex),
          issue: "Clinically sensitive row needs public source verification before content changes.",
          action: "Record source evidence or leave unchanged.",
        });
      }
    }
  }

  return {
    slug: drug.slug,
    name: drug.name,
    reviewedAt,
    sourceStatus: classifySourceReviewStatus(entrySources, proposedEdits),
    publicSourcesChecked: entrySources,
    sectionsReviewed,
    findings,
    proposedEdits,
    unresolvedSourceGaps,
  };
}

function markdownReport(report: {
  generatedAt: string;
  snapshotPath: string;
  evidencePath: string;
  summary: Record<string, number>;
  entries: ContentReviewEntry[];
}): string {
  const lines = [
    "# Full Drug Content Review",
    "",
    `Generated: ${report.generatedAt}`,
    `Snapshot: ${path.relative(ROOT, report.snapshotPath).replace(/\\/g, "/")}`,
    `Evidence file: ${path.relative(ROOT, report.evidencePath).replace(/\\/g, "/")}`,
    "",
    "## Summary",
    "",
    `- Drugs reviewed: ${report.summary.drugsReviewed}`,
    `- Source-reviewed entries: ${report.summary.sourceReviewedEntries}`,
    `- Source-triaged entries: ${report.summary.sourceTriagedEntries}`,
    `- Entries with proposed edits: ${report.summary.entriesWithProposedEdits}`,
    `- Proposed edits: ${report.summary.proposedEdits}`,
    `- Source-independent failures: ${report.summary.sourceIndependentFailures}`,
    `- Manual source-review markers: ${report.summary.manualSourceReviewMarkers}`,
    "",
    "## Safety Rule",
    "",
    "No clinical or regulatory content is changed by this report. Proposed edits must be reviewed, validated, and approved before snapshot or database changes.",
    "",
    "## Proposed Edits",
    "",
  ];

  const entriesWithEdits = report.entries.filter((entry) => entry.proposedEdits.length > 0);
  if (entriesWithEdits.length === 0) {
    lines.push("No source-backed proposed edits were supplied.");
  } else {
    for (const entry of entriesWithEdits) {
      lines.push(`### ${entry.name} (${entry.slug})`, "");
      for (const edit of entry.proposedEdits) {
        lines.push(`- ${edit.riskLevel.toUpperCase()} | ${edit.location}: ${edit.reason}`);
      }
      lines.push("");
    }
  }

  lines.push("", "## Entries Needing Source Review", "");
  for (const entry of report.entries.filter((item) => item.sourceStatus === "not-source-verified")) {
    lines.push(`- ${entry.name} (${entry.slug})`);
  }

  return `${lines.join("\n")}\n`;
}

function unresolvedGapsMarkdown(entries: ContentReviewEntry[]): string {
  const lines = [
    "# Unresolved Source Gaps From Content Review",
    "",
    "This marker-scan report is not the current appraiser coverage ledger. Use `reports/appraiser-coverage.md` for the global implemented/source-gap coverage status.",
    "",
    "Clinical and regulatory content remains unchanged where exact public source evidence has not been recorded for a source-backed proposed edit.",
    "",
  ];

  for (const entry of entries) {
    for (const gap of entry.unresolvedSourceGaps) {
      lines.push(`- ${entry.name} (${entry.slug}) ${gap.location}: ${gap.reason}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

const generatedAt = new Date().toISOString();
const snapshot = readJsonFile<DrugRecord[]>(snapshotPath);
if (!Array.isArray(snapshot) || snapshot.length === 0) throw new Error(`Snapshot did not contain drug entries: ${snapshotPath}`);

let sources: SourceEvidence[] = [];
let suppliedEdits: ProposedSnapshotEdit[] = [];
const evidenceFile = readOptionalEvidenceFile<unknown>(evidencePath);
if (evidenceFile) {
  const parsed = sourceReviewEvidenceFileSchema.safeParse(evidenceFile);
  if (!parsed.success) {
    throw new Error(
      `Source evidence file is invalid:\n${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n")}`,
    );
  }
  sources = parsed.data.sources;
  suppliedEdits = parsed.data.proposedEdits;
}

const editErrors = validateProposedEditsWithSources(suppliedEdits, sources);
if (editErrors.length > 0) throw new Error(`Proposed edit source validation failed:\n${editErrors.join("\n")}`);

const evidenceBySlug = new Map<string, SourceEvidence[]>();
for (const source of sources) {
  const slug = source.drugSlug ?? source.supports.find((item) => item.startsWith("slug:"))?.slice("slug:".length);
  if (!slug) continue;
  evidenceBySlug.set(slug, [...(evidenceBySlug.get(slug) ?? []), source]);
}

const editsBySlug = new Map<string, ProposedSnapshotEdit[]>();
for (const edit of suppliedEdits) {
  editsBySlug.set(edit.slug, [...(editsBySlug.get(edit.slug) ?? []), edit]);
}

const entries = snapshot.map((drug) => reviewDrug(drug, generatedAt, evidenceBySlug, editsBySlug));
const sourceIndependentFailures = entries.reduce(
  (count, entry) => count + entry.findings.filter((finding) => finding.bucket === "source-independent" && finding.severity === "fail").length,
  0,
);
const manualSourceReviewMarkers = entries.reduce(
  (count, entry) => count + entry.findings.filter((finding) => finding.bucket === "needs-manual-source-review").length,
  0,
);

const report = {
  generatedAt,
  policyVersion: SOURCE_REVIEW_POLICY_VERSION,
  snapshotPath,
  evidencePath,
  prompt: SOURCE_BACKED_REVIEW_PROMPT,
  sourcePriority: PUBLIC_SOURCE_PRIORITY,
  summary: {
    drugsReviewed: entries.length,
    sourceReviewedEntries: entries.filter((entry) => entry.sourceStatus === "source-reviewed" || entry.sourceStatus === "partially-source-reviewed").length,
    sourceTriagedEntries: entries.filter((entry) => entry.sourceStatus === "source-triaged").length,
    entriesWithProposedEdits: entries.filter((entry) => entry.proposedEdits.length > 0).length,
    proposedEdits: suppliedEdits.length,
    sourceIndependentFailures,
    manualSourceReviewMarkers,
  },
  entries,
};

const proposedEditsPayload = {
  generatedAt,
  policyVersion: SOURCE_REVIEW_POLICY_VERSION,
  status: suppliedEdits.length > 0 ? "pending-review" : "empty-no-source-backed-edits-supplied",
  edits: suppliedEdits,
};

const cacheManifest = {
  generatedAt,
  policyVersion: SOURCE_REVIEW_POLICY_VERSION,
  sourcePriority: PUBLIC_SOURCE_PRIORITY,
  sourceEvidenceFile: path.relative(ROOT, evidencePath).replace(/\\/g, "/"),
  sourceCount: sources.length,
  cacheRule: "Download/cache public PBS/TGA source data once and record sourceIds before proposing clinical or regulatory edits.",
  sources: sources.map((source) => ({
    sourceId: source.sourceId,
    drugSlug: source.drugSlug ?? null,
    sourceType: source.sourceType,
    title: source.title,
    url: source.url,
    cachePath: source.cachePath ?? null,
    checkedAt: source.checkedAt,
    lookupTerm: source.lookupTerm,
    limitations: source.limitations,
  })),
  recommendedStaticSources: [
    "https://www.tga.gov.au/products/regulations-all-products/about-australian-register-therapeutic-goods-artg",
    "https://www.tga.gov.au/products/australian-register-therapeutic-goods-artg/product-information-pi",
    "https://www.tga.gov.au/business-services/tga-business-services-tbs/tga-business-services-databases",
    "https://data.pbs.gov.au/api/pbs-api.html",
  ],
};

mkdirSync(outDir, { recursive: true });
writeJson(path.join(outDir, "full-drug-content-review.json"), report);
writeFileSync(path.join(outDir, "full-drug-content-review.md"), markdownReport(report), "utf8");
writeJson(path.join(outDir, "proposed-drug-snapshot-edits.json"), proposedEditsPayload);
writeFileSync(path.join(outDir, "unresolved-source-gaps.md"), unresolvedGapsMarkdown(entries), "utf8");
writeJson(path.join(outDir, "source-cache-manifest.json"), cacheManifest);

console.log(
  `Source-backed content review generated.\n` +
    `  Drugs reviewed              : ${entries.length}\n` +
    `  Source evidence records     : ${sources.length}\n` +
    `  Source-backed proposed edits: ${suppliedEdits.length}\n` +
    `  Manual source-review markers: ${manualSourceReviewMarkers}\n` +
    `  Reports written to          : ${path.relative(ROOT, outDir).replace(/\\/g, "/")}`,
);
