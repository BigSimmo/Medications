/**
 * Unit tests for drug-contract.ts — lintEntry() and loadRendererConstants().
 *
 * Uses dynamic values from loadRendererConstants() so the tests stay green
 * automatically if the renderer palette, schedules, or section codes change.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { lintEntry, loadRendererConstants, type RendererConstants } from "./drug-contract.js";

// ─── Shared renderer constants ─────────────────────────────────────────────

let C: RendererConstants;

beforeAll(() => {
  C = loadRendererConstants();
});

// ─── Fixture builder ──────────────────────────────────────────────────────

function validDrug(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "Test Drug",
    class: "Test Class",
    subclass: "Test Subclass",
    category: "Test Category",
    accent: [...C.PALETTE_HEXES][0],
    tag: "AUD",
    schedule: [...C.SCHEDULE_CODES][0],
    sections: [
      {
        title: "Summary",
        type: "summary",
        rows: [{ key: "Overview", val: "Short overview text." }],
      },
    ],
    ...overrides,
  };
}

// ─── Drift guard ──────────────────────────────────────────────────────────

describe("loadRendererConstants()", () => {
  it("returns expected shapes and known values", () => {
    expect(C.SECTION_CODES).toBeInstanceOf(Set);
    expect(C.CANONICAL_ORDER).toBeInstanceOf(Array);
    expect(C.SCHEDULE_CODES).toBeInstanceOf(Set);
    expect(C.PALETTE_HEXES).toBeInstanceOf(Set);
    expect(C.SEVERITY_WORDS).toBeInstanceOf(Set);
    expect(C.SEVERITY_TYPES).toBeInstanceOf(Set);
    expect(C.TAGS_ALLOWLIST).toBeInstanceOf(Set);

    expect(C.SECTION_CODES.size).toBeGreaterThan(0);
    expect(C.CANONICAL_ORDER.length).toBeGreaterThan(0);
    expect(C.SCHEDULE_CODES.size).toBeGreaterThan(0);
    expect(C.PALETTE_HEXES.size).toBeGreaterThan(0);
    expect(C.SEVERITY_WORDS.size).toBeGreaterThan(0);
    expect(C.SEVERITY_TYPES.size).toBeGreaterThan(0);
    expect(C.TAGS_ALLOWLIST.size).toBeGreaterThan(0);

    expect(C.SECTION_CODES.has("summary")).toBe(true);
    expect(C.SECTION_CODES.has("risk")).toBe(true);
    expect(C.SCHEDULE_CODES.has("S4")).toBe(true);
    expect(C.CANONICAL_ORDER[0]).toBe("summary");
    expect(C.TAGS_ALLOWLIST.has("PBS")).toBe(true);
    expect(C.TAGS_ALLOWLIST.has("TGA")).toBe(true);
    expect(C.TAGS_ALLOWLIST.has("OFF")).toBe(true);

    expect(C.STAT_CAP).toBe(4);
    expect(C.QUICK_CAP).toBe(11);
  });

  it("returns the same object on subsequent calls (memoised)", () => {
    const a = loadRendererConstants();
    const b = loadRendererConstants();
    expect(a).toBe(b);
  });
});

// ─── lintEntry() — 9 rules ────────────────────────────────────────────────

describe("lintEntry()", () => {
  // Rule 1 — valid entry → zero violations
  it("rule 1: returns no violations for a valid entry", () => {
    const v = lintEntry(validDrug());
    expect(v).toHaveLength(0);
  });

  it("rule 1: accepts a valid entry with all optional fields populated", () => {
    const entry = validDrug({
      stats: [{ label: "Onset", value: "30 min" }],
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Some text." }],
        },
        {
          title: "Risk Profile",
          type: "risk",
          rows: [{ key: "Hepatic", val: "MODERATE — Monitor LFTs." }],
        },
        {
          title: "Indications",
          type: "ind",
          rows: [{ key: "Hypertension", val: "First-line agent.", tags: ["PBS"] }],
        },
      ],
      quick: [{ label: "Adult dose", value: "5 mg daily" }],
    });
    expect(lintEntry(entry)).toHaveLength(0);
  });

  // Rule 2 — missing required field → Zod violation
  it("rule 2: missing required field produces a Zod violation", () => {
    const { name: _omit, ...noName } = validDrug() as { name: string } & Record<string, unknown>;
    const violations = lintEntry(noName);
    expect(violations.length).toBeGreaterThan(0);
    const fields = violations.map((v) => v.field);
    expect(fields).toContain("name");
  });

  it("rule 2: missing accent field produces a Zod violation", () => {
    const { accent: _omit, ...noAccent } = validDrug() as { accent: string } & Record<
      string,
      unknown
    >;
    const violations = lintEntry(noAccent);
    expect(violations.some((v) => v.field === "accent")).toBe(true);
  });

  it("rule 2: malformed accent (bad hex) produces a Zod violation", () => {
    const violations = lintEntry(validDrug({ accent: "not-a-hex" }));
    expect(violations.some((v) => v.field === "accent")).toBe(true);
  });

  // Rule 3 — invalid schedule
  it("rule 3: invalid schedule produces a schedule violation", () => {
    const violations = lintEntry(validDrug({ schedule: "OTC" }));
    expect(violations.some((v) => v.field === "schedule")).toBe(true);
  });

  it("rule 3: composite schedule produces a schedule violation", () => {
    const violations = lintEntry(validDrug({ schedule: "S3/S4" }));
    expect(violations.some((v) => v.field === "schedule")).toBe(true);
  });

  it("rule 3: UNSCHEDULED produces no schedule violation", () => {
    const violations = lintEntry(validDrug({ schedule: "UNSCHEDULED" }));
    expect(violations.some((v) => v.field === "schedule")).toBe(false);
  });

  it("rule 3: any valid schedule code produces no schedule violation", () => {
    const validSchedule = [...C.SCHEDULE_CODES][0];
    const violations = lintEntry(validDrug({ schedule: validSchedule }));
    expect(violations.some((v) => v.field === "schedule")).toBe(false);
  });

  // Rule 4 — invalid accent palette hex
  it("rule 4: hex not in renderer palette produces an accent violation", () => {
    const violations = lintEntry(validDrug({ accent: "#ffffff" }));
    expect(violations.some((v) => v.field === "accent")).toBe(true);
  });

  it("rule 4: any known palette hex produces no accent violation", () => {
    const knownHex = [...C.PALETTE_HEXES][0];
    const violations = lintEntry(validDrug({ accent: knownHex }));
    expect(violations.some((v) => v.field === "accent")).toBe(false);
  });

  // Rule 5 — stat cap
  it("rule 5: more than STAT_CAP stat tiles produces a stats violation", () => {
    const overLimitStats = Array.from({ length: C.STAT_CAP + 1 }, (_, i) => ({
      label: `Stat ${i + 1}`,
      value: `${i + 1}`,
    }));
    const violations = lintEntry(validDrug({ stats: overLimitStats }));
    expect(violations.some((v) => v.field === "stats")).toBe(true);
  });

  it("rule 5: exactly STAT_CAP stat tiles produces no stats violation", () => {
    const atCapStats = Array.from({ length: C.STAT_CAP }, (_, i) => ({
      label: `Stat ${i + 1}`,
      value: `${i + 1}`,
    }));
    const violations = lintEntry(validDrug({ stats: atCapStats }));
    expect(violations.some((v) => v.field === "stats")).toBe(false);
  });

  // Rule 6 — unknown section type
  it("rule 6: unknown section type code produces a section type violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Unknown Section",
          type: "totally_unknown",
          rows: [{ key: "Key", val: "Value." }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.field === "section type")).toBe(true);
  });

  // Rule 7 — severity prefix in wrong section type
  it("rule 7: severity prefix in summary section produces a placement violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Clinical Focus", val: "CRITICAL — Should not be here." }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.some((v) => v.field.startsWith("summary/"))).toBe(true);
    expect(violations.some((v) => v.msg.includes("severity prefix"))).toBe(true);
  });

  it("rule 7: severity prefix in dose section is allowed for dose-changing warnings", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Dosing",
          type: "dose",
          rows: [{ key: "Adult", val: "MANDATORY — 10 mg/day." }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.field.startsWith("dose/"))).toBe(false);
    expect(violations.some((v) => v.msg.includes("severity prefix"))).toBe(false);
  });

  it("rule 7: severity prefix in an eligible section (risk) is not a placement violation", () => {
    const word = [...C.SEVERITY_WORDS][0];
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Risk Profile",
          type: "risk",
          rows: [{ key: "Hepatic", val: `${word} — Monitor closely.` }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("severity prefix"))).toBe(false);
  });

  // Rule 8 — unrecognised severity word in eligible section
  it("rule 8: unrecognised severity word in risk section produces a word violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Risk Profile",
          type: "risk",
          rows: [{ key: "Hepatic", val: "EXTREMELYBAD — Something." }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("unrecognised severity word"))).toBe(true);
  });

  it("rule 8: recognised severity word in contra section produces no word violation", () => {
    const word = [...C.SEVERITY_WORDS][0];
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Contraindications",
          type: "contra",
          rows: [{ key: "Renal failure", val: `${word} — Avoid.` }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("severity"))).toBe(false);
  });

  // Rule 9 — tags placement and allowlist
  it("rule 9: tags on a non-ind section produce a tags violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine.", tags: ["PBS"] }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("tags are only allowed on ind"))).toBe(true);
  });

  it("rule 9: unknown tag value on an ind section produces an allowlist violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Indications",
          type: "ind",
          rows: [{ key: "Hypertension", val: "First-line.", tags: ["NOTREAL"] }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("not in the allowlist"))).toBe(true);
  });

  it("rule 9: valid PBS tag on ind section produces no tags violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Summary",
          type: "summary",
          rows: [{ key: "Overview", val: "Fine." }],
        },
        {
          title: "Indications",
          type: "ind",
          rows: [{ key: "Hypertension", val: "First-line.", tags: ["PBS"] }],
        },
      ],
    });
    const violations = lintEntry(entry);
    expect(violations.some((v) => v.msg.includes("tags"))).toBe(false);
  });

  it("patient metadata: invalid factors produce a schema violation", () => {
    const entry = validDrug({
      sections: [
        {
          title: "Contraindications",
          type: "contra",
          rows: [
            {
              key: "Renal",
              val: "ABSOLUTE — Avoid in severe renal impairment.",
              patient: { factors: ["not-real"], action: "contraindication", severity: "danger" },
            },
          ],
        },
      ],
    });

    const violations = lintEntry(entry);
    expect(violations.some((v) => v.field.includes("patient"))).toBe(true);
  });

  it("placeholder text: TODO/TBD rows produce a placeholder violation", () => {
    const violations = lintEntry(
      validDrug({
        sections: [
          {
            title: "Summary",
            type: "summary",
            rows: [{ key: "TODO", val: "Replace me" }],
          },
        ],
      }),
    );

    expect(violations.some((v) => v.msg.includes("placeholder text"))).toBe(true);
  });

  // Quick cap (rule 5b)
  it("quick cap: more than QUICK_CAP rows produces a quick violation", () => {
    const overLimit = Array.from({ length: C.QUICK_CAP + 1 }, (_, i) => ({
      label: `Row ${i + 1}`,
      value: `Value ${i + 1}`,
    }));
    const violations = lintEntry(validDrug({ quick: overLimit }));
    expect(violations.some((v) => v.field === "quick")).toBe(true);
  });

  it("quick cap: exactly QUICK_CAP rows produces no quick violation", () => {
    const atCap = Array.from({ length: C.QUICK_CAP }, (_, i) => ({
      label: `Row ${i + 1}`,
      value: `Value ${i + 1}`,
    }));
    const violations = lintEntry(validDrug({ quick: atCap }));
    expect(violations.some((v) => v.field === "quick")).toBe(false);
  });
});
