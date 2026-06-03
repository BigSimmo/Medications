import { describe, it, expect, beforeAll } from "vitest";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type DrugGuideUtils = {
  MECHANISM_SYNONYMS: Record<string, string[]>;
  mergeMechanismSynonyms: (
    mechanismIndex: Map<string, Set<string>>,
    synonyms: Record<string, string[]>,
  ) => void;
};

let utils: DrugGuideUtils;

beforeAll(async () => {
  const corePath = path.resolve(__dirname, "../../static/drug-guide-core.js");
  const provenancePath = path.resolve(__dirname, "../../static/drug-guide-provenance.js");
  const modulePath = path.resolve(__dirname, "../../static/drug-guide.js");
  await import(new URL(`file://${corePath}`).href);
  await import(new URL(`file://${provenancePath}`).href);
  const moduleUrl = new URL(`file://${modulePath}`).href;
  await import(moduleUrl);
  utils = (globalThis as unknown as { drugGuideUtils: DrugGuideUtils })
    .drugGuideUtils;
});

// ─────────────────────────────────────────────────────────────────────────────
// Test helper
// ─────────────────────────────────────────────────────────────────────────────

/** Build a minimal mechanismIndex as bootstrapApp would from a drug database. */
function buildMechIndex(
  drugs: Array<{ id: string; class: string; subclass?: string }>,
): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  drugs.forEach((d) => {
    [d.class, d.subclass ?? ""].forEach((mech) => {
      if (!mech) return;
      const key = mech.toLowerCase().trim().replace(/-/g, " ");
      if (!key) return;
      if (!index.has(key)) index.set(key, new Set());
      index.get(key)!.add(d.id);
    });
  });
  return index;
}

// ─────────────────────────────────────────────────────────────────────────────
// MECHANISM_SYNONYMS shape
// ─────────────────────────────────────────────────────────────────────────────

describe("MECHANISM_SYNONYMS", () => {
  it("is exported as an object", () => {
    expect(typeof utils.MECHANISM_SYNONYMS).toBe("object");
    expect(utils.MECHANISM_SYNONYMS).not.toBeNull();
  });

  it("has entries (is not empty)", () => {
    expect(Object.keys(utils.MECHANISM_SYNONYMS).length).toBeGreaterThan(0);
  });

  it("contains the key lay term 'water pill'", () => {
    expect(utils.MECHANISM_SYNONYMS["water pill"]).toBeDefined();
    expect(Array.isArray(utils.MECHANISM_SYNONYMS["water pill"])).toBe(true);
    expect(utils.MECHANISM_SYNONYMS["water pill"].length).toBeGreaterThan(0);
  });

  it("contains the key lay term 'blood thinner'", () => {
    expect(utils.MECHANISM_SYNONYMS["blood thinner"]).toBeDefined();
    expect(Array.isArray(utils.MECHANISM_SYNONYMS["blood thinner"])).toBe(true);
    expect(utils.MECHANISM_SYNONYMS["blood thinner"].length).toBeGreaterThan(0);
  });

  it("contains the key lay term 'sleeping pill'", () => {
    expect(utils.MECHANISM_SYNONYMS["sleeping pill"]).toBeDefined();
    expect(Array.isArray(utils.MECHANISM_SYNONYMS["sleeping pill"])).toBe(true);
    expect(utils.MECHANISM_SYNONYMS["sleeping pill"].length).toBeGreaterThan(0);
  });

  it("contains the key lay term 'nerve blocker'", () => {
    expect(utils.MECHANISM_SYNONYMS["nerve blocker"]).toBeDefined();
    expect(Array.isArray(utils.MECHANISM_SYNONYMS["nerve blocker"])).toBe(true);
    expect(utils.MECHANISM_SYNONYMS["nerve blocker"].length).toBeGreaterThan(0);
  });

  it("maps 'water pill' to diuretic-related targets", () => {
    const targets = utils.MECHANISM_SYNONYMS["water pill"];
    const hasLoopOrDiuretic = targets.some(
      (t) => t.includes("diuretic") || t === "loop diuretic",
    );
    expect(hasLoopOrDiuretic).toBe(true);
  });

  it("maps 'blood thinner' to anticoagulant targets", () => {
    const targets = utils.MECHANISM_SYNONYMS["blood thinner"];
    const hasAnticoag = targets.some((t) => t.includes("anticoagulant"));
    expect(hasAnticoag).toBe(true);
  });

  it("maps 'nerve blocker' to local anaesthetic targets", () => {
    const targets = utils.MECHANISM_SYNONYMS["nerve blocker"];
    const hasAnaesthetic = targets.some((t) => t.includes("anaesthetic"));
    expect(hasAnaesthetic).toBe(true);
  });

  it("maps 'sleeping pill' to benzodiazepine or z-drug targets", () => {
    const targets = utils.MECHANISM_SYNONYMS["sleeping pill"];
    const hasHypnotic = targets.some(
      (t) => t.includes("benzodiazepine") || t.includes("z drug"),
    );
    expect(hasHypnotic).toBe(true);
  });

  it("all target arrays contain only non-empty strings", () => {
    Object.entries(utils.MECHANISM_SYNONYMS).forEach(([, targets]) => {
      expect(Array.isArray(targets)).toBe(true);
      targets.forEach((t) => {
        expect(typeof t).toBe("string");
        expect(t.trim().length).toBeGreaterThan(0);
      });
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeMechanismSynonyms — production function from drug-guide.js
// ─────────────────────────────────────────────────────────────────────────────

describe("mergeMechanismSynonyms (production function)", () => {
  it("is exported as a function", () => {
    expect(typeof utils.mergeMechanismSynonyms).toBe("function");
  });

  it("adds a synonym key mapping drugs from multiple targets", () => {
    const index = buildMechIndex([
      { id: "frusemide", class: "Loop Diuretic" },
      { id: "hydrochlorothiazide", class: "Thiazide Diuretic" },
    ]);
    utils.mergeMechanismSynonyms(index, {
      "water pill": ["loop diuretic", "thiazide diuretic"],
    });

    expect(index.has("water pill")).toBe(true);
    expect(index.get("water pill")!.has("frusemide")).toBe(true);
    expect(index.get("water pill")!.has("hydrochlorothiazide")).toBe(true);
  });

  it("does not add a synonym key when no target key exists in the index", () => {
    const index = buildMechIndex([{ id: "metformin", class: "Biguanide" }]);
    utils.mergeMechanismSynonyms(index, {
      "sleeping pill": ["benzodiazepine", "z drug"],
    });
    expect(index.has("sleeping pill")).toBe(false);
  });

  it("merges into an existing synonym key rather than replacing it", () => {
    const index = buildMechIndex([
      { id: "warfarin", class: "Vitamin K Antagonist" },
      { id: "heparin", class: "Unfractionated Heparin" },
    ]);
    index.set("blood thinner", new Set(["warfarin"]));

    utils.mergeMechanismSynonyms(index, {
      "blood thinner": ["unfractionated heparin"],
    });

    expect(index.get("blood thinner")!.has("warfarin")).toBe(true);
    expect(index.get("blood thinner")!.has("heparin")).toBe(true);
  });

  it("normalises synonym keys: lowercases and replaces hyphens with spaces", () => {
    const index = buildMechIndex([
      { id: "lignocaine", class: "Local Anaesthetic" },
    ]);
    utils.mergeMechanismSynonyms(index, {
      "Nerve-Blocker": ["local anaesthetic"],
    });
    expect(index.has("nerve blocker")).toBe(true);
    expect(index.get("nerve blocker")!.has("lignocaine")).toBe(true);
  });

  it("unions drug IDs across multiple target keys", () => {
    const index = buildMechIndex([
      { id: "diazepam", class: "Benzodiazepine" },
      { id: "zolpidem", class: "Imidazopyridine / Z Drug" },
      { id: "zopiclone", class: "Cyclopyrrolone / Z Drug" },
    ]);
    utils.mergeMechanismSynonyms(index, {
      "sleeping pill": [
        "benzodiazepine",
        "imidazopyridine / z drug",
        "cyclopyrrolone / z drug",
      ],
    });

    const ids = index.get("sleeping pill")!;
    expect(ids.has("diazepam")).toBe(true);
    expect(ids.has("zolpidem")).toBe(true);
    expect(ids.has("zopiclone")).toBe(true);
  });

  it("deduplicates drug IDs when the same drug appears under multiple target keys", () => {
    const index = new Map<string, Set<string>>([
      ["beta blocker", new Set(["metoprolol", "atenolol"])],
      ["selective beta blocker", new Set(["metoprolol", "bisoprolol"])],
    ]);
    utils.mergeMechanismSynonyms(index, {
      "heart rate tablet": ["beta blocker", "selective beta blocker"],
    });

    const ids = index.get("heart rate tablet")!;
    expect([...ids].filter((id) => id === "metoprolol").length).toBe(1);
    expect(ids.has("atenolol")).toBe(true);
    expect(ids.has("bisoprolol")).toBe(true);
  });

  it("does not mutate the original target Sets in the mechanism index", () => {
    const betaBlockers = new Set(["metoprolol", "atenolol"]);
    const index = new Map<string, Set<string>>([
      ["beta blocker", betaBlockers],
    ]);
    utils.mergeMechanismSynonyms(index, { "heart pill": ["beta blocker"] });

    expect(betaBlockers.size).toBe(2);
    expect(betaBlockers.has("metoprolol")).toBe(true);
    expect(betaBlockers.has("atenolol")).toBe(true);
  });

  it("applies MECHANISM_SYNONYMS to a realistic mock index (integration smoke)", () => {
    // Simulate a subset of bootstrapApp's mechanismIndex built from real drug data
    const index = buildMechIndex([
      { id: "frusemide", class: "Diuretic", subclass: "Loop Diuretic" },
      { id: "spironolactone", class: "Diuretic", subclass: "Potassium Sparing Diuretic" },
      { id: "warfarin", class: "Anticoagulant", subclass: "Vitamin K Antagonist" },
      { id: "apixaban", class: "Anticoagulant", subclass: "DOAC" },
      { id: "lignocaine", class: "Local Anaesthetic", subclass: "Amide Anaesthetic" },
      { id: "temazepam", class: "Benzodiazepine" },
      { id: "zolpidem", class: "Imidazopyridine / Z Drug" },
    ]);

    // Apply the real production synonym map
    utils.mergeMechanismSynonyms(index, utils.MECHANISM_SYNONYMS);

    // "water pill" → diuretics must include frusemide and spironolactone
    expect(index.has("water pill")).toBe(true);
    expect(index.get("water pill")!.has("frusemide")).toBe(true);
    expect(index.get("water pill")!.has("spironolactone")).toBe(true);

    // "blood thinner" → anticoagulants must include warfarin and apixaban
    expect(index.has("blood thinner")).toBe(true);
    expect(index.get("blood thinner")!.has("warfarin")).toBe(true);
    expect(index.get("blood thinner")!.has("apixaban")).toBe(true);

    // "nerve blocker" → local anaesthetics must include lignocaine
    expect(index.has("nerve blocker")).toBe(true);
    expect(index.get("nerve blocker")!.has("lignocaine")).toBe(true);

    // "sleeping pill" → benzodiazepines and z-drugs must include temazepam and zolpidem
    expect(index.has("sleeping pill")).toBe(true);
    expect(index.get("sleeping pill")!.has("temazepam")).toBe(true);
    expect(index.get("sleeping pill")!.has("zolpidem")).toBe(true);
  });
});
