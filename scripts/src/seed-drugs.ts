import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "@workspace/db";
import { drugs, drugStats, drugSections, drugQuick } from "@workspace/db/schema";
import { drugCreateSchema } from "../../artifacts/api-server/src/drug-schema.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SNAPSHOT_PATH = path.resolve(__dirname, "./drugs-snapshot.json");

interface DrugStat {
  label: string;
  value: string;
  cls: string;
  flag: string;
}

interface DrugSectionRow {
  key: string;
  val: string;
  tags: string[];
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
  class: string;
  subclass: string;
  category: string;
  accent: string;
  tag: string;
  schedule: string;
  stats: DrugStat[];
  sections: DrugSection[];
  quick: DrugQuickRow[] | null;
}

function validateSnapshot(rawData: DrugRecord[]): void {
  const failures: string[] = [];
  for (const drug of rawData) {
    const parsed = drugCreateSchema.safeParse({
      name: drug.name,
      class: drug.class,
      subclass: drug.subclass,
      category: drug.category,
      accent: drug.accent,
      tag: drug.tag,
      schedule: drug.schedule,
      stats: drug.stats,
      sections: drug.sections,
      quick: drug.quick ?? undefined,
    });
    if (!parsed.success) {
      failures.push(`${drug.name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "<root>"} ${i.message}`).join("; ")}`);
    }
  }

  if (failures.length > 0) {
    throw new Error(`Snapshot failed API schema validation:\n${failures.slice(0, 20).join("\n")}`);
  }
}

async function seed() {
  console.log(`Loading drug data from snapshot: ${SNAPSHOT_PATH}`);
  const rawData = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf-8")) as DrugRecord[];
  console.log(`Found ${rawData.length} drugs in snapshot`);
  validateSnapshot(rawData);

  console.log("Clearing existing drug data...");
  await db.delete(drugQuick);
  await db.delete(drugSections);
  await db.delete(drugStats);
  await db.delete(drugs);

  console.log("Inserting drugs...");
  let inserted = 0;

  for (const drug of rawData) {
    const [dbDrug] = await db
      .insert(drugs)
      .values({
        slug: drug.slug,
        name: drug.name,
        class: drug.class,
        subclass: drug.subclass,
        category: drug.category,
        accent: drug.accent,
        tag: drug.tag,
        schedule: drug.schedule,
      })
      .returning({ id: drugs.id });

    if (drug.stats && drug.stats.length > 0) {
      await db.insert(drugStats).values(
        drug.stats.map((s, i) => ({
          drugId: dbDrug.id,
          label: s.label,
          value: s.value,
          cls: s.cls || "",
          flag: s.flag || "",
          sortOrder: i,
        })),
      );
    }

    const sectionRows: typeof drugSections.$inferInsert[] = [];
    if (drug.sections && drug.sections.length > 0) {
      drug.sections.forEach((sec, secIdx) => {
        if (!sec.rows || sec.rows.length === 0) return;
        sec.rows.forEach((row, rowIdx) => {
          sectionRows.push({
            drugId: dbDrug.id,
            sectionTitle: sec.title,
            sectionType: sec.type,
            sectionSort: secIdx,
            rowKey: row.key,
            rowVal: row.val,
            rowTags: Array.isArray(row.tags) ? row.tags : [],
            rowPatient: row.patient ?? null,
            rowSort: rowIdx,
          });
        });
      });
    }
    if (sectionRows.length > 0) {
      await db.insert(drugSections).values(sectionRows);
    }

    if (drug.quick && drug.quick.length > 0) {
      await db.insert(drugQuick).values(
        drug.quick.map((q, i) => ({
          drugId: dbDrug.id,
          label: q.label,
          value: q.value,
          sortOrder: i,
        })),
      );
    }

    inserted++;
    if (inserted % 50 === 0) {
      console.log(`  Inserted ${inserted}/${rawData.length}...`);
    }
  }

  console.log(`\nDone! Inserted ${inserted} drugs.`);

  const perindopril = rawData.find((d) => d.name === "Perindopril");
  if (perindopril) {
    console.log(`\nSpot-check: Perindopril slug = "${perindopril.slug}"`);
    console.log(`  Sections: ${perindopril.sections.length}`);
    console.log(`  Quick rows: ${perindopril.quick ? perindopril.quick.length : 0}`);
    console.log(`  Stats: ${perindopril.stats.length}`);
  }

  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
