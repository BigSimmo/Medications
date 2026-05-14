import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lintEntry } from "./drug-contract.js";
import {
  sourceReviewEvidenceFileSchema,
  validateProposedEditsWithSources,
  type ProposedSnapshotEdit,
  type SourceReviewEvidenceFile,
} from "./source-review-policy.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_SNAPSHOT = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");
const DEFAULT_EVIDENCE = path.resolve(ROOT, "reports/source-review-evidence.json");
const DEFAULT_APPLY_REPORT = path.resolve(ROOT, "reports/source-review-apply.json");

interface DrugStat {
  label: string;
  value: string;
  cls?: string;
  flag?: string;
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
  stats?: DrugStat[];
  sections?: DrugSection[];
  quick?: DrugQuickRow[] | null;
}

interface ApplyResult {
  slug: string;
  location: string;
  status: "applied" | "already-applied" | "failed";
  message: string;
}

export interface ProposedEditApplySummary {
  snapshot: DrugRecord[];
  results: ApplyResult[];
  lintFailures: string[];
  missingSourceSections: string[];
}

function argValue(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function assertCurrent(actual: string, expected: string, location: string): "pending" | "already-applied" {
  if (normalize(actual) === normalize(expected)) return "pending";
  return "already-applied";
}

function samePatient(actual: Record<string, unknown> | undefined, expected: Record<string, unknown> | undefined): boolean {
  return JSON.stringify(actual ?? null) === JSON.stringify(expected ?? null);
}

function applyStat(drug: DrugRecord, edit: ProposedSnapshotEdit): ApplyResult {
  const match = edit.location.match(/^stats\[(\d+)\]\.(.+)$/);
  if (!match) return fail(edit, "Stat location did not match expected format.");
  const index = Number(match[1]);
  const label = match[2];
  const stat = drug.stats?.[index];
  if (!stat || stat.label !== label) return fail(edit, `Missing stat ${edit.location}.`);
  if (normalize(stat.value) === normalize(edit.proposedText)) return alreadyApplied(edit);
  const state = assertCurrent(stat.value, edit.currentText, edit.location);
  if (state === "already-applied") return fail(edit, "Snapshot value no longer matches proposed-edit currentText.");
  stat.value = edit.proposedText;
  return applied(edit);
}

function applyQuick(drug: DrugRecord, edit: ProposedSnapshotEdit): ApplyResult {
  const match = edit.location.match(/^quick\[(\d+)\]\.(.+)$/);
  if (!match) return fail(edit, "Quick location did not match expected format.");
  const index = Number(match[1]);
  const label = match[2];
  const row = drug.quick?.[index];
  if (!row || row.label !== label) return fail(edit, `Missing quick row ${edit.location}.`);
  if (normalize(row.value) === normalize(edit.proposedText)) return alreadyApplied(edit);
  const state = assertCurrent(row.value, edit.currentText, edit.location);
  if (state === "already-applied") return fail(edit, "Snapshot value no longer matches proposed-edit currentText.");
  row.value = edit.proposedText;
  return applied(edit);
}

function applySectionRow(drug: DrugRecord, edit: ProposedSnapshotEdit): ApplyResult {
  if (edit.location === "sections[src].Source Review") {
    const sections = drug.sections ?? [];
    drug.sections = sections;
    const existing = sections.find((section) => section.type === "src");
    if (existing) {
      const row = existing.rows.find((item) => item.key === "Source Review");
      if (row) {
        if (normalize(row.val) === normalize(edit.proposedText)) return alreadyApplied(edit);
        if (edit.currentText === "<missing src section>") return fail(edit, "Existing source review row did not match missing-row expectation.");
        const state = assertCurrent(row.val, edit.currentText, edit.location);
        if (state === "already-applied") return fail(edit, "Existing source review row did not match currentText.");
        row.val = edit.proposedText;
      } else {
        if (edit.currentText !== "<missing src section>") return fail(edit, "Missing source review row did not match currentText.");
        existing.rows.push({ key: "Source Review", val: edit.proposedText });
      }
    } else {
      if (edit.currentText !== "<missing src section>") return fail(edit, "Missing source section did not match currentText.");
      sections.push({
        title: "Sources",
        type: "src",
        rows: [{ key: "Source Review", val: edit.proposedText }],
      });
    }
    return applied(edit);
  }

  const match = edit.location.match(/^sections\[(\d+)\]\.([^.]+)\..+\.rows\[(\d+|\+)\]\.(.+)$/);
  if (!match) return fail(edit, "Section row location did not match expected format.");
  const sectionIndex = Number(match[1]);
  const sectionType = match[2];
  const rowToken = match[3];
  const rowKey = match[4];
  const section = drug.sections?.[sectionIndex];
  if (!section || section.type !== sectionType) return fail(edit, `Missing section ${edit.location}.`);

  if (edit.operation === "upsertRow") {
    const existingIndex = section.rows.findIndex((item) => item.key === rowKey);
    const existing = existingIndex >= 0 ? section.rows[existingIndex] : undefined;
    if (existing) {
      if (normalize(existing.val) === normalize(edit.proposedText) && samePatient(existing.patient, edit.proposedPatient)) {
        return alreadyApplied(edit);
      }
      if (edit.currentText === "<missing row>") {
        return fail(edit, `Row "${rowKey}" already exists with different content.`);
      }
      const state = assertCurrent(existing.val, edit.currentText, edit.location);
      if (state === "already-applied") return fail(edit, "Snapshot value no longer matches proposed-edit currentText.");
      existing.val = edit.proposedText;
      if (edit.proposedPatient) existing.patient = edit.proposedPatient;
      else delete existing.patient;
      return applied(edit);
    }
    if (edit.currentText !== "<missing row>") return fail(edit, `Missing row "${rowKey}" did not match currentText.`);
    section.rows.push({ key: rowKey, val: edit.proposedText, tags: [], ...(edit.proposedPatient ? { patient: edit.proposedPatient } : {}) });
    return applied(edit);
  }

  if (rowToken === "+") return fail(edit, "Append row locations require operation \"upsertRow\".");
  const rowIndex = Number(rowToken);
  const row = section.rows[rowIndex];
  if (!row || row.key !== rowKey) return fail(edit, `Missing row ${edit.location}.`);
  if (normalize(row.val) === normalize(edit.proposedText) && samePatient(row.patient, edit.proposedPatient)) {
    return alreadyApplied(edit);
  }
  const state = assertCurrent(row.val, edit.currentText, edit.location);
  if (state === "already-applied") return fail(edit, "Snapshot value no longer matches proposed-edit currentText.");
  row.val = edit.proposedText;
  if (edit.proposedPatient) row.patient = edit.proposedPatient;
  else delete row.patient;
  return applied(edit);
}

function applied(edit: ProposedSnapshotEdit): ApplyResult {
  return { slug: edit.slug, location: edit.location, status: "applied", message: "Applied proposed text." };
}

function alreadyApplied(edit: ProposedSnapshotEdit): ApplyResult {
  return { slug: edit.slug, location: edit.location, status: "already-applied", message: "Snapshot already contains proposed text." };
}

function fail(edit: ProposedSnapshotEdit, message: string): ApplyResult {
  return { slug: edit.slug, location: edit.location, status: "failed", message };
}

function applyEdit(snapshot: DrugRecord[], edit: ProposedSnapshotEdit): ApplyResult {
  const drug = snapshot.find((entry) => entry.slug === edit.slug);
  if (!drug) return fail(edit, `Missing drug slug ${edit.slug}.`);
  if (edit.location.startsWith("stats[")) return applyStat(drug, edit);
  if (edit.location.startsWith("quick[")) return applyQuick(drug, edit);
  if (edit.location.startsWith("sections[")) return applySectionRow(drug, edit);
  return fail(edit, "Unsupported proposed-edit location.");
}

function hasSourceSection(drug: DrugRecord): boolean {
  return (drug.sections ?? []).some(
    (section) => section.type === "src" && section.rows.some((row) => row.key.trim() && row.val.trim()),
  );
}

export function applyProposedEditsToSnapshot(
  snapshot: DrugRecord[],
  evidence: SourceReviewEvidenceFile,
): ProposedEditApplySummary {
  const sourceErrors = validateProposedEditsWithSources(evidence.proposedEdits, evidence.sources);
  if (sourceErrors.length > 0) {
    throw new Error(`Proposed edit source validation failed:\n${sourceErrors.join("\n")}`);
  }

  const results = evidence.proposedEdits.map((edit) => applyEdit(snapshot, edit));
  const lintFailures = snapshot.flatMap((drug) =>
    lintEntry(drug).map((violation) => `${drug.slug}: ${violation.field}: ${violation.msg}`),
  );
  const sourceRequiredSlugs = new Set(
    evidence.proposedEdits
      .filter((edit) => edit.riskLevel === "clinical" || edit.riskLevel === "regulatory")
      .map((edit) => edit.slug),
  );
  const missingSourceSections = snapshot
    .filter((drug) => sourceRequiredSlugs.has(drug.slug) && !hasSourceSection(drug))
    .map((drug) => drug.slug);

  return { snapshot, results, lintFailures, missingSourceSections };
}

function runCli(): void {
  const snapshotPath = path.resolve(ROOT, argValue("--snapshot", DEFAULT_SNAPSHOT));
  const evidencePath = path.resolve(ROOT, argValue("--evidence", DEFAULT_EVIDENCE));
  const applyReportPath = path.resolve(ROOT, argValue("--report", DEFAULT_APPLY_REPORT));
  const write = hasFlag("--write");

  const evidence = sourceReviewEvidenceFileSchema.parse(readJson<unknown>(evidencePath));
  const snapshot = readJson<DrugRecord[]>(snapshotPath);
  const summary = applyProposedEditsToSnapshot(snapshot, evidence);
  const failed = summary.results.filter((result) => result.status === "failed");

  if (failed.length > 0) {
    writeFileSync(
      applyReportPath,
      `${JSON.stringify({ generatedAt: new Date().toISOString(), mode: write ? "write" : "dry-run", results: summary.results }, null, 2)}\n`,
      "utf8",
    );
    throw new Error(`Refused to apply proposed edits; ${failed.length} edit(s) failed. See ${path.relative(ROOT, applyReportPath)}.`);
  }

  if (summary.lintFailures.length > 0) {
    writeFileSync(
      applyReportPath,
      `${JSON.stringify({ generatedAt: new Date().toISOString(), mode: write ? "write" : "dry-run", results: summary.results, lintFailures: summary.lintFailures }, null, 2)}\n`,
      "utf8",
    );
    throw new Error(`Refused to write invalid snapshot:\n${summary.lintFailures.slice(0, 20).join("\n")}`);
  }

  if (summary.missingSourceSections.length > 0) {
    writeFileSync(
      applyReportPath,
      `${JSON.stringify({ generatedAt: new Date().toISOString(), mode: write ? "write" : "dry-run", results: summary.results, missingSourceSections: summary.missingSourceSections }, null, 2)}\n`,
      "utf8",
    );
    throw new Error(`Refused clinical/regulatory edit without a source section for: ${summary.missingSourceSections.join(", ")}`);
  }

  writeFileSync(
    applyReportPath,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        mode: write ? "write" : "dry-run",
        snapshotPath: path.relative(ROOT, snapshotPath).replace(/\\/g, "/"),
        evidencePath: path.relative(ROOT, evidencePath).replace(/\\/g, "/"),
        proposedEdits: evidence.proposedEdits.length,
        applied: summary.results.filter((result) => result.status === "applied").length,
        alreadyApplied: summary.results.filter((result) => result.status === "already-applied").length,
        failed: failed.length,
        results: summary.results,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  if (write) {
    writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  }

  console.log(
    `Source-backed proposed edits ${write ? "applied" : "checked"}.\n` +
      `  Mode           : ${write ? "WRITE" : "DRY RUN"}\n` +
      `  Proposed edits : ${evidence.proposedEdits.length}\n` +
      `  Applied        : ${summary.results.filter((result) => result.status === "applied").length}\n` +
      `  Already applied: ${summary.results.filter((result) => result.status === "already-applied").length}\n` +
      `  Report         : ${path.relative(ROOT, applyReportPath).replace(/\\/g, "/")}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
