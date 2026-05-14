import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";

export type ProposedPatient = NonNullable<ProposedSnapshotEdit["proposedPatient"]>;

export interface DrugStat {
  label: string;
  value: string;
  cls?: string;
  flag?: string;
}

export interface DrugSectionRow {
  key: string;
  val: string;
  tags?: string[];
  patient?: ProposedPatient;
}

export interface DrugSection {
  title: string;
  type: string;
  rows: DrugSectionRow[];
}

export interface DrugQuickRow {
  label: string;
  value: string;
}

export interface DrugRecord {
  slug: string;
  name: string;
  category?: string;
  stats: DrugStat[];
  sections: DrugSection[];
  quick?: DrugQuickRow[] | null;
}

export interface TrialEvidence {
  sources: SourceEvidence[];
  proposedEdits: ProposedSnapshotEdit[];
}

export type SourceReviewAppraiser = (drug: DrugRecord, checkedAt: string) => TrialEvidence;
