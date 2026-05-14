import { describe, expect, it } from "vitest";
import { applyProposedEditsToSnapshot } from "./source-review-apply-proposed.js";
import {
  classifySourceReviewStatus,
  sourceReviewEvidenceFileSchema,
  validateProposedEditsWithSources,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";

const source: SourceEvidence = {
  sourceId: "test-tga-pi",
  drugSlug: "test-drug",
  sourceType: "tga-pi",
  title: "Test Product Information",
  url: "https://www.tga.gov.au/example",
  checkedAt: "2026-05-10",
  lookupTerm: "test drug",
  supports: ["slug:test-drug", "contraindications"],
  limitations: [],
};

const clinicalEdit: ProposedSnapshotEdit = {
  slug: "test-drug",
  location: "sections[1].contra.Contraindications.rows[0].Renal",
  currentText: "Existing contraindication.",
  proposedText: "ABSOLUTE — Revised contraindication.",
  reason: "Source-backed clinical correction.",
  sourceIds: ["test-tga-pi"],
  evidenceType: "tga-pi",
  confidence: "high",
  riskLevel: "clinical",
  humanClinicalReviewRequired: true,
};

function validSnapshot() {
  return [
    {
      slug: "test-drug",
      name: "Test Drug",
      class: "Example class",
      subclass: "Example subclass",
      category: "Example",
      accent: "#2563eb",
      tag: "TEST",
      schedule: "S4",
      stats: [{ label: "Half-life", value: "12 h" }],
      quick: [{ label: "Adult", value: "Use after source review." }],
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Role", val: "Example reviewed entry." }],
        },
        {
          title: "Contraindications",
          type: "contra",
          rows: [{ key: "Renal", val: "Existing contraindication." }],
        },
        {
          title: "Sources",
          type: "src",
          rows: [{ key: "Source Review", val: "Reviewed against test source." }],
        },
      ],
    },
  ];
}

function evidenceWith(edits: ProposedSnapshotEdit[]) {
  return sourceReviewEvidenceFileSchema.parse({
    evidenceVersion: 1,
    sources: [source],
    proposedEdits: edits,
  });
}

describe("source-backed content workflow", () => {
  it("rejects low-confidence clinical edits before apply", () => {
    const errors = validateProposedEditsWithSources(
      [{ ...clinicalEdit, confidence: "low" }],
      [source],
    );

    expect(errors.join("\n")).toContain("Low-confidence clinical or regulatory edits");
  });

  it("refuses proposed edits when currentText no longer matches", () => {
    const snapshot = validSnapshot();
    snapshot[0].sections[1].rows[0].val = "Different current value.";

    const summary = applyProposedEditsToSnapshot(snapshot, evidenceWith([clinicalEdit]));

    expect(summary.results).toMatchObject([
      {
        slug: "test-drug",
        status: "failed",
        message: "Snapshot value no longer matches proposed-edit currentText.",
      },
    ]);
  });

  it("treats already-applied proposed edits as idempotent", () => {
    const snapshot = validSnapshot();
    snapshot[0].sections[1].rows[0].val = clinicalEdit.proposedText;

    const summary = applyProposedEditsToSnapshot(snapshot, evidenceWith([clinicalEdit]));

    expect(summary.results).toMatchObject([
      {
        slug: "test-drug",
        status: "already-applied",
      },
    ]);
  });

  it("can apply a source-backed row insertion with patient metadata", () => {
    const snapshot = validSnapshot();
    const rowInsert: ProposedSnapshotEdit = {
      ...clinicalEdit,
      operation: "upsertRow",
      location: "sections[1].contra.Contraindications.rows[+].Elderly",
      currentText: "<missing row>",
      proposedText: "AVOID — Do not use in older patients.",
      proposedPatient: {
        factors: ["elderly"],
        action: "caution",
        severity: "danger",
        match: { age: { gt: 65 } },
        note: "Source-backed age caution.",
      },
    };

    const summary = applyProposedEditsToSnapshot(snapshot, evidenceWith([rowInsert]));

    expect(summary.results).toMatchObject([{ status: "applied" }]);
    expect(snapshot[0].sections[1].rows.at(-1)).toMatchObject({
      key: "Elderly",
      val: "AVOID — Do not use in older patients.",
      patient: {
        factors: ["elderly"],
        action: "caution",
        severity: "danger",
        match: { age: { gt: 65 } },
      },
    });
  });

  it("rejects invalid proposed patient metadata", () => {
    const errors = validateProposedEditsWithSources(
      [
        {
          ...clinicalEdit,
          operation: "upsertRow",
          location: "sections[1].contra.Contraindications.rows[+].Elderly",
          currentText: "<missing row>",
          proposedPatient: {
            factors: ["not-a-factor"],
            action: "caution",
            severity: "danger",
          } as unknown as ProposedSnapshotEdit["proposedPatient"],
        },
      ],
      [source],
    );

    expect(errors.join("\n")).toContain("proposedPatient");
  });

  it("requires a source section after clinical or regulatory edits", () => {
    const snapshot = validSnapshot();
    snapshot[0].sections = snapshot[0].sections.filter((section) => section.type !== "src");

    const summary = applyProposedEditsToSnapshot(snapshot, evidenceWith([clinicalEdit]));

    expect(summary.results[0].status).toBe("applied");
    expect(summary.missingSourceSections).toEqual(["test-drug"]);
  });

  it("does not treat source-triaged evidence as source-reviewed", () => {
    expect(classifySourceReviewStatus([], [])).toBe("not-source-verified");
    expect(classifySourceReviewStatus([source], [])).toBe("source-triaged");
    expect(classifySourceReviewStatus([source], [clinicalEdit])).toBe("partially-source-reviewed");
    expect(
      classifySourceReviewStatus(
        [{ ...source, supports: [...source.supports, "reviewed-full-entry"] }],
        [],
      ),
    ).toBe("source-reviewed");
  });
});
