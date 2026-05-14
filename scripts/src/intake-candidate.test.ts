import { describe, expect, it } from "vitest";
import { validateIntakeCandidate } from "./intake-candidate.js";

const validPayload = {
  name: "Test Drug",
  class: "Example class",
  subclass: "Example subclass",
  category: "Example",
  accent: "#2563eb",
  tag: "TEST",
  schedule: "S4",
  stats: [
    { label: "Onset", value: "1 hour" },
    { label: "Half-life", value: "12 hours" },
  ],
  quick: [{ label: "Adult", value: "Use only after review" }],
  sections: [
    {
      title: "Summary",
      type: "summary",
      rows: [{ key: "Role", val: "Example reviewed entry for testing." }],
    },
    {
      title: "Sources",
      type: "src",
      rows: [{ key: "Source", val: "Local test reference." }],
    },
  ],
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    candidateVersion: 1,
    status: "approved",
    decision: "add_after_rewrite",
    target: { mode: "create" },
    source: {
      title: "Test source",
      references: [{ title: "Test reference", origin: "Unit test" }],
    },
    appraisal: {
      confidence: "high",
      riskLevel: "low",
      scores: {
        relevance: 4,
        evidence: 4,
        novelty: 3,
        safety: 4,
        clarity: 4,
        structureFit: 4,
        overall: 4,
      },
      rationale: ["Useful and fits structure."],
      risks: [],
      requiredVerification: [],
      decisionReason: "Approved test candidate.",
    },
    payload: validPayload,
    ...overrides,
  };
}

describe("validateIntakeCandidate", () => {
  it("allows a sourced, approved, schema-valid candidate", () => {
    const result = validateIntakeCandidate(candidate());
    expect(result.canApply).toBe(true);
    expect(result.findings.filter((f) => f.level === "fail")).toHaveLength(0);
  });

  it("blocks approved candidates with unresolved verification items", () => {
    const result = validateIntakeCandidate(
      candidate({
        appraisal: {
          ...(candidate().appraisal as Record<string, unknown>),
          requiredVerification: ["Check dosing against local source."],
        },
      }),
    );
    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.field === "appraisal.requiredVerification")).toBe(true);
  });

  it("blocks payloads that exceed app caps", () => {
    const result = validateIntakeCandidate(
      candidate({
        payload: {
          ...validPayload,
          stats: [
            { label: "A", value: "1" },
            { label: "B", value: "2" },
            { label: "C", value: "3" },
            { label: "D", value: "4" },
            { label: "E", value: "5" },
          ],
        },
      }),
    );
    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.field.startsWith("payload.stats"))).toBe(true);
  });

  it("blocks approved high-risk candidates without a named clinical reviewer", () => {
    const result = validateIntakeCandidate(
      candidate({
        appraisal: {
          ...(candidate().appraisal as Record<string, unknown>),
          riskLevel: "high",
          clinicalReviewer: undefined,
        },
      }),
    );

    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.field === "appraisal.clinicalReviewer")).toBe(true);
  });

  it("blocks approved payloads without a source section", () => {
    const result = validateIntakeCandidate(
      candidate({
        payload: {
          ...validPayload,
          sections: [
            {
              title: "Summary",
              type: "summary",
              rows: [{ key: "Role", val: "Example reviewed entry for testing." }],
            },
          ],
        },
      }),
    );

    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.field === "payload.sections")).toBe(true);
  });

  it("blocks invalid badge placement in approved payloads", () => {
    const result = validateIntakeCandidate(
      candidate({
        payload: {
          ...validPayload,
          sections: [
            {
              title: "Summary",
              type: "summary",
              rows: [{ key: "Role", val: "Example reviewed entry.", tags: ["PBS"] }],
            },
            {
              title: "Sources",
              type: "src",
              rows: [{ key: "Source", val: "Local test reference." }],
            },
          ],
        },
      }),
    );

    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.msg.includes("tags are only allowed on ind"))).toBe(true);
  });

  it("blocks invalid patient metadata in approved payloads", () => {
    const result = validateIntakeCandidate(
      candidate({
        payload: {
          ...validPayload,
          sections: [
            {
              title: "Contraindications",
              type: "contra",
              rows: [
                {
                  key: "Renal",
                  val: "ABSOLUTE — Avoid in severe renal impairment.",
                  patient: { factors: ["not-a-factor"], action: "contraindication", severity: "danger" },
                },
              ],
            },
            {
              title: "Sources",
              type: "src",
              rows: [{ key: "Source", val: "Local test reference." }],
            },
          ],
        },
      }),
    );

    expect(result.canApply).toBe(false);
    expect(result.findings.some((f) => f.field.includes("patient"))).toBe(true);
  });
});
