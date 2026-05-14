import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

interface DrugRow {
  key: string;
  val: string;
  patient?: Record<string, unknown>;
}

interface DrugSection {
  type: string;
  rows: DrugRow[];
}

interface DrugRecord {
  slug: string;
  stats?: Array<{ label: string; value: string }>;
  sections?: DrugSection[];
  quick?: Array<{ label: string; value: string }>;
}

const snapshotPath = path.resolve(import.meta.dirname, "./drugs-snapshot.json");
const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as DrugRecord[];

function acamprosate(): DrugRecord {
  const drug = snapshot.find((entry) => entry.slug === "acamprosate");
  if (!drug) throw new Error("Acamprosate is missing from the snapshot.");
  return drug;
}

function section(type: string): DrugSection {
  const found = acamprosate().sections?.find((entry) => entry.type === type);
  if (!found) throw new Error(`Acamprosate section ${type} is missing.`);
  return found;
}

function rowValue(sectionType: string, key: string): string {
  const found = section(sectionType).rows.find((row) => row.key === key);
  if (!found) throw new Error(`Acamprosate row ${sectionType}/${key} is missing.`);
  return found.val;
}

describe("source-backed Acamprosate content regressions", () => {
  it("keeps renal contraindication tied to serum creatinine rather than unsupported eGFR thresholds", () => {
    const renalDose = rowValue("dose", "Renal Impairment");
    const absoluteContra = rowValue("contra", "Absolute");

    expect(renalDose).toContain("serum creatinine >120 micromol/L");
    expect(absoluteContra).toContain("serum creatinine >120 micromol/L");
    expect(`${renalDose}\n${absoluteContra}`).not.toMatch(/\beGFR\s*[<≤]\s*\d+/i);
  });

  it("keeps severe hepatic failure, pregnancy, and breastfeeding contraindications visible", () => {
    expect(rowValue("contra", "Hepatic")).toContain("Child-Pugh C");
    expect(rowValue("contra", "Pregnancy")).toContain("Pregnancy category B2");
    expect(rowValue("contra", "Pregnancy")).toContain("Breastfeeding");
  });

  it("keeps source-backed elderly and paediatric cautions with patient metadata", () => {
    const elderly = section("contra").rows.find((row) => row.key === "Elderly");
    const paediatric = section("contra").rows.find((row) => row.key === "Paediatric");

    expect(elderly?.val).toContain("older than 65 years");
    expect(elderly?.patient).toMatchObject({
      factors: ["elderly"],
      action: "caution",
      severity: "danger",
      match: { age: { gt: 65 } },
    });

    expect(paediatric?.val).toContain("younger than 18 years");
    expect(paediatric?.patient).toMatchObject({
      factors: ["paediatric"],
      action: "caution",
      severity: "danger",
      match: { age: { lt: 18 } },
    });
  });

  it("keeps the reviewed half-life and source-review row", () => {
    expect(acamprosate().stats?.find((stat) => stat.label === "Half-life")?.value).toBe("13-28.4 h");
    expect(rowValue("src", "Source Review")).toContain("TGA ARTG 286653");
    expect(rowValue("src", "Source Review")).toContain("CAMPRAL Australian PI");
    expect(rowValue("src", "Source Review")).toContain("PBS item 8357W");
    expect(rowValue("src", "Source Review")).toContain("Australian Prescriber");
    expect(rowValue("src", "Source Review")).toContain("DACAS");
  });
});
