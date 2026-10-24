import type { ProposedSnapshotEdit } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient } from "./source-review-appraiser-types.js";
export type { ProposedPatient };

export function appraiserSourceId(slug: string, shortName: string, checkedAt: string): string {
  return `${slug}-${shortName}-${checkedAt}`;
}

export function appraiserSourceCachePath(slug: string): string {
  return `reports/source-cache/${slug}/source-cache.json`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function samePatient(actual: ProposedPatient | undefined, expected: ProposedPatient | undefined): boolean {
  return stableJson(actual ?? null) === stableJson(expected ?? null);
}

export function changedEdit(edit: ProposedSnapshotEdit, currentPatient?: ProposedPatient): ProposedSnapshotEdit | null {
  if (edit.currentText === edit.proposedText && samePatient(currentPatient, edit.proposedPatient)) return null;
  return edit;
}

export function rowEdit(
  drug: DrugRecord,
  sectionType: string,
  rowKey: string,
  proposedText: string,
  reason: string,
  sourceIds: string[],
  riskLevel: ProposedSnapshotEdit["riskLevel"],
  evidenceType: ProposedSnapshotEdit["evidenceType"],
  proposedPatient?: ProposedPatient,
  humanClinicalReviewRequired = true,
): ProposedSnapshotEdit | null {
  const sectionIndex = drug.sections.findIndex((section) => section.type === sectionType);
  if (sectionIndex < 0) throw new Error(`Missing ${sectionType} section in ${drug.slug}.`);
  const section = drug.sections[sectionIndex];
  const rowIndex = section.rows.findIndex((row) => row.key === rowKey);
  if (rowIndex < 0) throw new Error(`Missing ${sectionType} row "${rowKey}" in ${drug.slug}.`);
  const row = section.rows[rowIndex];
  return changedEdit(
    {
      slug: drug.slug,
      location: `sections[${sectionIndex}].${section.type}.${section.title}.rows[${rowIndex}].${row.key}`,
      currentText: row.val,
      proposedText,
      ...(proposedPatient ? { proposedPatient } : {}),
      reason,
      sourceIds,
      evidenceType,
      confidence: "high",
      riskLevel,
      humanClinicalReviewRequired,
    },
    row.patient,
  );
}

export function quickEdit(
  drug: DrugRecord,
  label: string,
  proposedText: string,
  reason: string,
  sourceIds: string[],
  evidenceType: ProposedSnapshotEdit["evidenceType"],
): ProposedSnapshotEdit | null {
  const quick = drug.quick ?? [];
  const rowIndex = quick.findIndex((row) => row.label === label);
  if (rowIndex < 0) throw new Error(`Missing quick row "${label}" in ${drug.slug}.`);
  return changedEdit({
    slug: drug.slug,
    location: `quick[${rowIndex}].${label}`,
    currentText: quick[rowIndex].value,
    proposedText,
    reason,
    sourceIds,
    evidenceType,
    confidence: "high",
    riskLevel: "clinical",
    humanClinicalReviewRequired: true,
  });
}

export function statEdit(
  drug: DrugRecord,
  label: string,
  proposedText: string,
  reason: string,
  sourceIds: string[],
  evidenceType: ProposedSnapshotEdit["evidenceType"] = "tga-pi",
): ProposedSnapshotEdit | null {
  const statIndex = drug.stats.findIndex((stat) => stat.label === label);
  if (statIndex < 0) throw new Error(`Missing stat "${label}" in ${drug.slug}.`);
  return changedEdit({
    slug: drug.slug,
    location: `stats[${statIndex}].${label}`,
    currentText: drug.stats[statIndex].value,
    proposedText,
    reason,
    sourceIds,
    evidenceType,
    confidence: "high",
    riskLevel: "clinical",
    humanClinicalReviewRequired: true,
  });
}

export function upsertRowEdit(
  drug: DrugRecord,
  sectionType: string,
  rowKey: string,
  proposedText: string,
  proposedPatient: ProposedPatient | undefined,
  reason: string,
  sourceIds: string[],
  riskLevel: ProposedSnapshotEdit["riskLevel"],
  evidenceType: ProposedSnapshotEdit["evidenceType"],
): ProposedSnapshotEdit | null {
  const sectionIndex = drug.sections.findIndex((section) => section.type === sectionType);
  if (sectionIndex < 0) throw new Error(`Missing ${sectionType} section in ${drug.slug}.`);
  const section = drug.sections[sectionIndex];
  const row = section.rows.find((item) => item.key === rowKey);
  if (row && row.val === proposedText && samePatient(row.patient, proposedPatient)) return null;

  return {
    operation: "upsertRow",
    slug: drug.slug,
    location: `sections[${sectionIndex}].${section.type}.${section.title}.rows[+].${rowKey}`,
    currentText: row?.val ?? "<missing row>",
    proposedText,
    ...(proposedPatient ? { proposedPatient } : {}),
    reason,
    sourceIds,
    evidenceType,
    confidence: "high",
    riskLevel,
    humanClinicalReviewRequired: true,
  };
}

// A Source Review row awaiting clinical sign-off was set by a human review (the PsychSift audit
// corrections). The appraiser must not propose replacing it with its older template text.
export function keepsLaterReview(currentText: string): boolean {
  return /awaiting clinical sign-off/i.test(currentText);
}

export function sourceReviewEdit(
  drug: DrugRecord,
  proposedText: string,
  reason: string,
  sourceIds: string[],
): ProposedSnapshotEdit | null {
  const section = drug.sections.find((entry) => entry.type === "src");
  const row = section?.rows.find((item) => item.key === "Source Review");
  if (row?.val === proposedText) return null;
  if (row && keepsLaterReview(row.val)) return null;

  return {
    slug: drug.slug,
    location: "sections[src].Source Review",
    currentText: row?.val ?? "<missing src section>",
    proposedText,
    reason,
    sourceIds,
    evidenceType: "tga-pi",
    confidence: "high",
    riskLevel: "data-contract",
    humanClinicalReviewRequired: false,
  };
}
