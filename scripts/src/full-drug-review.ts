import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lintEntry, loadRendererConstants, type Violation } from "./drug-contract.js";
import { indicationTagSet, scheduleBadgeSet } from "./badge-policy.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "../..");

const DEFAULT_SNAPSHOT = path.resolve(__dirname, "./drugs-snapshot.json");
const DEFAULT_OUT_DIR = path.resolve(ROOT, "reports");

const args = new Set(process.argv.slice(2));
const failOnAutoFixable = args.has("--fail-on-auto-fixable");

function argValue(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const snapshotPath = path.resolve(ROOT, argValue("--snapshot", DEFAULT_SNAPSHOT));
const outDir = path.resolve(ROOT, argValue("--out-dir", DEFAULT_OUT_DIR));

type FindingSeverity = "fail" | "warn" | "info";
type FindingBucket = "auto-fixable" | "needs-manual-source-review" | "source-independent-check";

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

interface ReviewFinding {
  severity: FindingSeverity;
  bucket: FindingBucket;
  location: string;
  issue: string;
  suggestedAction: string;
}

interface SourceGap {
  section: string;
  reason: string;
  recommendedPublicSources: string[];
}

interface DrugReviewEntry {
  slug: string;
  name: string;
  reviewedDate: string;
  publicSourcesChecked: string[];
  sourceStatus: "not-source-verified";
  sectionsReviewed: string[];
  findings: ReviewFinding[];
  changesProposed: string[];
  changesApplied: string[];
  unresolvedSourceGaps: SourceGap[];
}

const PLACEHOLDER_RE = /\b(?:TBD|TODO|FIXME|PLACEHOLDER|REPLACE ME|N\/A\?)\b/i;
const CLINICAL_SOURCE_SECTION_TYPES = new Set([
  "summary",
  "risk",
  "dose",
  "form",
  "ind",
  "contra",
  "inter",
  "mon",
  "pearl",
  "evid",
  "spec",
  "sel",
  "comp",
  "safe",
]);

function tgaSearchUrl(drugName: string): string {
  return `https://www.tga.gov.au/search?keywords=${encodeURIComponent(drugName)}`;
}

function pbsSearchUrl(drugName: string): string {
  return `https://www.pbs.gov.au/pbs/search?term=${encodeURIComponent(drugName)}`;
}

function sourceGapForDrug(drug: DrugRecord): SourceGap {
  return {
    section: "clinical-data",
    reason:
      "Clinical facts, dosing, contraindications, monitoring, indication tags, schedule, and safety wording were not changed because no public source evidence ledger was supplied for this run.",
    recommendedPublicSources: [
      tgaSearchUrl(drug.name),
      pbsSearchUrl(drug.name),
      "https://www.tga.gov.au/products/regulations-all-products/about-australian-register-therapeutic-goods-artg",
      "https://data.pbs.gov.au/api/pbs-api.html",
    ],
  };
}

function findingFromViolation(violation: Violation): ReviewFinding {
  return {
    severity: "fail",
    bucket: "auto-fixable",
    location: violation.field,
    issue: violation.msg,
    suggestedAction: "Fix the snapshot value, then re-run validate-drug-json and drug:review.",
  };
}

function duplicateIndexes(values: string[]): Array<{ value: string; indexes: number[] }> {
  const seen = new Map<string, number[]>();
  values.forEach((value, index) => {
    const key = value.trim().toLowerCase();
    if (!key) return;
    seen.set(key, [...(seen.get(key) ?? []), index]);
  });
  return [...seen.entries()]
    .filter(([, indexes]) => indexes.length > 1)
    .map(([value, indexes]) => ({ value, indexes }));
}

function reviewDrug(drug: DrugRecord, reviewedDate: string): DrugReviewEntry {
  const constants = loadRendererConstants();
  const findings: ReviewFinding[] = lintEntry(drug).map(findingFromViolation);
  const allowedSchedules = scheduleBadgeSet();
  const allowedTags = indicationTagSet();

  if (!allowedSchedules.has(drug.schedule)) {
    findings.push({
      severity: "fail",
      bucket: "auto-fixable",
      location: "schedule",
      issue: `Unsupported schedule "${drug.schedule}".`,
      suggestedAction: "Use only UNSCHEDULED or S2-S10 after source verification.",
    });
  }

  const actualSectionTypes = drug.sections.map((section) => section.type);
  const expectedOrder = actualSectionTypes
    .slice()
    .sort((a, b) => constants.CANONICAL_ORDER.indexOf(a) - constants.CANONICAL_ORDER.indexOf(b));
  if (actualSectionTypes.join("|") !== expectedOrder.join("|")) {
    findings.push({
      severity: "warn",
      bucket: "auto-fixable",
      location: "sections",
      issue: "Section order differs from the renderer canonical order.",
      suggestedAction: "Create a source-independent proposed edit, dry-run content:apply-proposed, then apply through the guarded source-backed path.",
    });
  }

  const statLabels = duplicateIndexes((drug.stats ?? []).map((stat) => stat.label));
  for (const duplicate of statLabels) {
    findings.push({
      severity: "warn",
      bucket: "source-independent-check",
      location: "stats",
      issue: `Duplicate stat label "${duplicate.value}" at positions ${duplicate.indexes.join(", ")}.`,
      suggestedAction: "Review whether the duplicate improves scanning or should be merged.",
    });
  }

  const quickLabels = duplicateIndexes((drug.quick ?? []).map((row) => row.label));
  for (const duplicate of quickLabels) {
    findings.push({
      severity: "warn",
      bucket: "source-independent-check",
      location: "quick",
      issue: `Duplicate quick-card label "${duplicate.value}" at positions ${duplicate.indexes.join(", ")}.`,
      suggestedAction: "Review whether the duplicate quick-card row should be merged.",
    });
  }

  drug.sections.forEach((section, sectionIndex) => {
    const sectionLocation = `sections[${sectionIndex}] ${section.type}/${section.title}`;
    if (!constants.SECTION_CODES.has(section.type)) {
      findings.push({
        severity: "fail",
        bucket: "auto-fixable",
        location: sectionLocation,
        issue: `Unknown section type "${section.type}".`,
        suggestedAction: "Map this section to a supported renderer section type.",
      });
    }

    const duplicateKeys = duplicateIndexes(section.rows.map((row) => row.key));
    for (const duplicate of duplicateKeys) {
      findings.push({
        severity: "warn",
        bucket: "source-independent-check",
        location: sectionLocation,
        issue: `Duplicate row key "${duplicate.value}" at row positions ${duplicate.indexes.join(", ")}.`,
        suggestedAction: "Review for accidental duplication or split into clearer row keys.",
      });
    }

    section.rows.forEach((row, rowIndex) => {
      const rowLocation = `${sectionLocation} row[${rowIndex}]`;
      if (!row.key.trim()) {
        findings.push({
          severity: "fail",
          bucket: "auto-fixable",
          location: rowLocation,
          issue: "Empty row key.",
          suggestedAction: "Add a concise row key or remove the row if it is not useful.",
        });
      }
      if (!row.val.trim()) {
        findings.push({
          severity: "fail",
          bucket: "auto-fixable",
          location: rowLocation,
          issue: "Empty row value.",
          suggestedAction: "Add reviewed content or remove the empty row.",
        });
      }
      if (PLACEHOLDER_RE.test(row.key) || PLACEHOLDER_RE.test(row.val)) {
        findings.push({
          severity: "fail",
          bucket: "auto-fixable",
          location: rowLocation,
          issue: "Placeholder text remains in the snapshot.",
          suggestedAction: "Replace with reviewed content or remove the placeholder row.",
        });
      }
      for (const tag of row.tags ?? []) {
        if (!allowedTags.has(tag)) {
          findings.push({
            severity: "fail",
            bucket: "auto-fixable",
            location: rowLocation,
            issue: `Unsupported indication tag "${tag}".`,
            suggestedAction: "Use only PBS, TGA, or OFF after source-backed review.",
          });
        }
      }
    });
  });

  const sourceRelevantSections = drug.sections
    .filter((section) => CLINICAL_SOURCE_SECTION_TYPES.has(section.type) && section.rows.length > 0)
    .map((section) => section.type);

  return {
    slug: drug.slug,
    name: drug.name,
    reviewedDate,
    publicSourcesChecked: [],
    sourceStatus: "not-source-verified",
    sectionsReviewed: [
      "snapshot schema contract",
      "badge policy placement",
      "schedule allowlist",
      "section order",
      "duplicate row keys",
      "empty placeholders",
      "quick/stat duplicate labels",
      ...[...new Set(sourceRelevantSections)].map((section) => `source gap marker: ${section}`),
    ],
    findings,
    changesProposed: [],
    changesApplied: [],
    unresolvedSourceGaps: [sourceGapForDrug(drug)],
  };
}

function writeJson(filePath: string, value: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function markdownReport(report: {
  generatedAt: string;
  snapshotPath: string;
  drugCount: number;
  sourceStatus: string;
  summary: Record<string, number>;
  entries: DrugReviewEntry[];
}): string {
  const lines: string[] = [
    "# Full Drug Review",
    "",
    `Generated: ${report.generatedAt}`,
    `Snapshot: ${path.relative(ROOT, report.snapshotPath).replace(/\\/g, "/")}`,
    `Drugs reviewed: ${report.drugCount}`,
    "",
    "## Summary",
    "",
    `- Auto-fixable findings: ${report.summary.autoFixableFindings}`,
    `- Source-independent review findings: ${report.summary.sourceIndependentFindings}`,
    `- Manual source-review gaps: ${report.summary.manualSourceReviewGaps}`,
    `- Clinical data changes applied: 0`,
    "",
    "Clinical facts were not changed by this script. Public source evidence must be added to a review ledger before dosing, contraindication, monitoring, indication, interaction, pregnancy/lactation, renal/hepatic, schedule, PBS/TGA/OFF, or safety wording changes are applied.",
    "",
    "## Source-Independent Findings",
    "",
  ];

  const withFindings = report.entries.filter((entry) => entry.findings.length > 0);
  if (withFindings.length === 0) {
    lines.push("No source-independent findings were identified.");
  } else {
    for (const entry of withFindings) {
      lines.push(`### ${entry.name} (${entry.slug})`, "");
      for (const finding of entry.findings) {
        lines.push(
          `- ${finding.severity.toUpperCase()} | ${finding.bucket} | ${finding.location}: ${finding.issue} ${finding.suggestedAction}`,
        );
      }
      lines.push("");
    }
  }

  lines.push("## Source Review Coverage", "");
  lines.push("Every entry is marked `not-source-verified` until public source evidence is recorded.");
  return `${lines.join("\n")}\n`;
}

function unresolvedGapsMarkdown(entries: DrugReviewEntry[]): string {
  const lines = [
    "# Unresolved Source Gaps From Full Review",
    "",
    "This source-gap marker report is not the current appraiser coverage ledger. Use `reports/appraiser-coverage.md` for the global implemented/source-gap coverage status.",
    "",
    "These gaps are intentional. They prevent silent clinical drift: clinical facts remain unchanged unless a future review records public source evidence.",
    "",
  ];

  for (const entry of entries) {
    lines.push(`- ${entry.name} (${entry.slug}): needs public source review. Suggested lookups: ${entry.unresolvedSourceGaps[0].recommendedPublicSources.slice(0, 2).join(" ; ")}`);
  }

  return `${lines.join("\n")}\n`;
}

const generatedAt = new Date().toISOString();
const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as DrugRecord[];
if (!Array.isArray(snapshot) || snapshot.length === 0) {
  throw new Error(`Snapshot did not contain a drug array: ${snapshotPath}`);
}

const entries = snapshot.map((drug) => reviewDrug(drug, generatedAt));
const summary = {
  autoFixableFindings: entries.reduce(
    (count, entry) => count + entry.findings.filter((finding) => finding.bucket === "auto-fixable").length,
    0,
  ),
  sourceIndependentFindings: entries.reduce(
    (count, entry) => count + entry.findings.filter((finding) => finding.bucket === "source-independent-check").length,
    0,
  ),
  manualSourceReviewGaps: entries.reduce((count, entry) => count + entry.unresolvedSourceGaps.length, 0),
  entriesWithFindings: entries.filter((entry) => entry.findings.length > 0).length,
};

const report = {
  generatedAt,
  snapshotPath,
  drugCount: snapshot.length,
  sourceStatus: "public-source-evidence-not-supplied",
  summary,
  entries,
};

const ledger = {
  generatedAt,
  policy:
    "Clinical facts, dosing, contraindications, monitoring, indications, schedules, PBS/TGA/OFF tags, interactions, pregnancy/lactation, renal/hepatic advice, and safety wording require public source evidence before changes are applied.",
  entries: entries.map((entry) => ({
    slug: entry.slug,
    name: entry.name,
    reviewedDate: entry.reviewedDate,
    publicSourcesChecked: entry.publicSourcesChecked,
    sourceStatus: entry.sourceStatus,
    sectionsReviewed: entry.sectionsReviewed,
    changesProposed: entry.changesProposed,
    changesApplied: entry.changesApplied,
    unresolvedSourceGaps: entry.unresolvedSourceGaps,
  })),
};

mkdirSync(outDir, { recursive: true });
writeJson(path.join(outDir, "full-drug-review.json"), report);
writeFileSync(path.join(outDir, "full-drug-review.md"), markdownReport(report), "utf8");
writeJson(path.join(outDir, "source-review-ledger.json"), ledger);
writeFileSync(path.join(outDir, "unresolved-source-gaps.md"), unresolvedGapsMarkdown(entries), "utf8");

console.log(
  `Full drug review generated for ${snapshot.length} drugs.\n` +
    `  Auto-fixable findings       : ${summary.autoFixableFindings}\n` +
    `  Source-independent findings : ${summary.sourceIndependentFindings}\n` +
    `  Manual source-review gaps   : ${summary.manualSourceReviewGaps}\n` +
    `  Reports written to          : ${path.relative(ROOT, outDir).replace(/\\/g, "/")}`,
);

if (failOnAutoFixable && summary.autoFixableFindings > 0) {
  process.exit(1);
}
