import { describe, expect, it } from "vitest";
import {
  SOURCE_REVIEW_POLICY_VERSION,
  sourceReviewEvidenceFileSchema,
  validateProposedEditsWithSources,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";

const source: SourceEvidence = {
  sourceId: "acamprosate-tga-pi",
  drugSlug: "acamprosate",
  sourceType: "tga-pi",
  title: "Acamprosate Product Information",
  url: "https://www.tga.gov.au/example",
  checkedAt: "2026-05-10",
  lookupTerm: "acamprosate",
  supports: ["slug:acamprosate", "contraindications"],
  limitations: [],
};

describe("source review policy", () => {
  it("accepts a valid evidence file", () => {
    const parsed = sourceReviewEvidenceFileSchema.safeParse({
      evidenceVersion: SOURCE_REVIEW_POLICY_VERSION,
      sources: [source],
      proposedEdits: [],
    });

    expect(parsed.success).toBe(true);
  });

  it("rejects clinical edits without source IDs", () => {
    const edit: ProposedSnapshotEdit = {
      slug: "acamprosate",
      location: "sections[0].contra.rows[0]",
      currentText: "Existing text",
      proposedText: "Revised text",
      reason: "Clinical correction",
      sourceIds: [],
      evidenceType: "tga-pi",
      confidence: "high",
      riskLevel: "clinical",
      humanClinicalReviewRequired: true,
    };

    const errors = validateProposedEditsWithSources([edit], [source]);
    expect(errors.join("\n")).toContain("Clinical and regulatory edits require at least one sourceId");
  });

  it("rejects edits that reference unknown sources", () => {
    const edit: ProposedSnapshotEdit = {
      slug: "acamprosate",
      location: "sections[0].contra.rows[0]",
      currentText: "Existing text",
      proposedText: "Revised text",
      reason: "Clinical correction",
      sourceIds: ["missing-source"],
      evidenceType: "tga-pi",
      confidence: "high",
      riskLevel: "clinical",
      humanClinicalReviewRequired: true,
    };

    const errors = validateProposedEditsWithSources([edit], [source]);
    expect(errors).toEqual(['proposedEdits[0] references unknown sourceId "missing-source".']);
  });

  it("allows formatting edits without source IDs", () => {
    const edit: ProposedSnapshotEdit = {
      slug: "acamprosate",
      location: "sections[0].summary.rows[0]",
      currentText: "Double  space",
      proposedText: "Double space",
      reason: "Whitespace cleanup",
      sourceIds: [],
      confidence: "high",
      riskLevel: "formatting",
      humanClinicalReviewRequired: false,
    };

    expect(validateProposedEditsWithSources([edit], [source])).toEqual([]);
  });
});
