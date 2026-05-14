import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inferPatientMetadata } from "./patient-context-policy.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(import.meta.dirname, "./drugs-snapshot.json");
const REPORT_DIR = path.resolve(ROOT, "reports");
const REPORT_PATH = path.resolve(REPORT_DIR, "patient-context-apply.json");
const WRITE = process.argv.includes("--write");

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

const drugs = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as DrugRecord[];
const changes: Array<{
  slug: string;
  drugName: string;
  sectionType: string;
  rowKey: string;
  patient: unknown;
}> = [];

for (const drug of drugs) {
  for (const section of drug.sections ?? []) {
    for (const row of section.rows ?? []) {
      if (row.patient) continue;
      const inferred = inferPatientMetadata(section.type, row);
      if (!inferred) continue;
      const { source: _source, ...patient } = inferred;
      row.patient = patient;
      changes.push({
        slug: drug.slug,
        drugName: drug.name,
        sectionType: section.type,
        rowKey: row.key,
        patient,
      });
    }
  }
}

mkdirSync(REPORT_DIR, { recursive: true });
writeFileSync(
  REPORT_PATH,
  JSON.stringify({ generatedAt: new Date().toISOString(), write: WRITE, changeCount: changes.length, changes }, null, 2) + "\n",
);

if (WRITE) {
  writeFileSync(SNAPSHOT_PATH, JSON.stringify(drugs, null, 2) + "\n");
  console.log(`Applied ${changes.length} patient metadata change(s) to ${SNAPSHOT_PATH}.`);
} else {
  console.log(`Dry run: ${changes.length} patient metadata change(s) would be applied. Use --write to update the snapshot.`);
}
console.log(`Report: ${REPORT_PATH}`);
