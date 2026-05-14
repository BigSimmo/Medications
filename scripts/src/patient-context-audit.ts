import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inferPatientMetadata, validatePatientMetadata } from "./patient-context-policy.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(import.meta.dirname, "./drugs-snapshot.json");
const REPORT_DIR = path.resolve(ROOT, "reports");
const JSON_REPORT = path.resolve(REPORT_DIR, "patient-context-review.json");
const MD_REPORT = path.resolve(REPORT_DIR, "patient-context-review.md");

interface DrugRow {
  key: string;
  val: string;
  tags?: string[];
  patient?: unknown;
}

interface DrugSection {
  title: string;
  type: string;
  rows: DrugRow[];
}

interface DrugRecord {
  slug: string;
  name: string;
  sections?: DrugSection[];
}

interface Finding {
  level: "fail" | "warn" | "info";
  bucket: "invalid-metadata" | "missing-metadata" | "review-existing";
  slug: string;
  drugName: string;
  sectionType: string;
  sectionTitle: string;
  rowKey: string;
  message: string;
  suggestedPatient?: unknown;
}

function loadSnapshot(): DrugRecord[] {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as DrugRecord[];
}

function audit(drugs: DrugRecord[]): Finding[] {
  const findings: Finding[] = [];
  for (const drug of drugs) {
    for (const section of drug.sections ?? []) {
      for (const row of section.rows ?? []) {
        if (row.patient) {
          const errors = validatePatientMetadata(row.patient);
          if (errors.length > 0) {
            findings.push({
              level: "fail",
              bucket: "invalid-metadata",
              slug: drug.slug,
              drugName: drug.name,
              sectionType: section.type,
              sectionTitle: section.title,
              rowKey: row.key,
              message: errors.join("; "),
            });
          }
          continue;
        }

        const inferred = inferPatientMetadata(section.type, row);
        if (inferred) {
          const { source: _source, ...suggestedPatient } = inferred;
          findings.push({
            level: "warn",
            bucket: "missing-metadata",
            slug: drug.slug,
            drugName: drug.name,
            sectionType: section.type,
            sectionTitle: section.title,
            rowKey: row.key,
            message: "Likely patient-context row has no structured patient metadata.",
            suggestedPatient,
          });
        }
      }
    }
  }
  return findings;
}

function writeReports(drugs: DrugRecord[], findings: Finding[]): void {
  mkdirSync(REPORT_DIR, { recursive: true });
  const summary = {
    generatedAt: new Date().toISOString(),
    drugCount: drugs.length,
    findingCount: findings.length,
    failCount: findings.filter((finding) => finding.level === "fail").length,
    missingMetadataCount: findings.filter((finding) => finding.bucket === "missing-metadata").length,
  };
  writeFileSync(JSON_REPORT, JSON.stringify({ summary, findings }, null, 2) + "\n");

  const lines = [
    "# Patient Context Review",
    "",
    `Generated: ${summary.generatedAt}`,
    `Drugs reviewed: ${summary.drugCount}`,
    `Findings: ${summary.findingCount}`,
    `Invalid metadata: ${summary.failCount}`,
    `Likely missing metadata: ${summary.missingMetadataCount}`,
    "",
  ];

  for (const finding of findings.slice(0, 250)) {
    lines.push(
      `- **${finding.level.toUpperCase()}** ${finding.drugName} (${finding.slug}) — ${finding.sectionType}/${finding.rowKey}: ${finding.message}`,
    );
  }
  if (findings.length > 250) lines.push(`- ${findings.length - 250} additional findings omitted from Markdown; see JSON report.`);
  writeFileSync(MD_REPORT, lines.join("\n") + "\n");
}

const drugs = loadSnapshot();
const findings = audit(drugs);
writeReports(drugs, findings);

const failCount = findings.filter((finding) => finding.level === "fail").length;
console.log(`Patient context audit: ${drugs.length} drugs, ${findings.length} finding(s), ${failCount} invalid metadata finding(s).`);
console.log(`Reports: ${JSON_REPORT}`);
process.exit(failCount > 0 ? 1 : 0);
