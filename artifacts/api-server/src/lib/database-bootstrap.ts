import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { db as Db } from "@workspace/db";
import type * as Schema from "@workspace/db/schema";

type DbClient = typeof Db;
type DbSchema = typeof Schema;

interface DrugStat {
  label: string;
  value: string;
  cls?: string;
  flag?: string;
}

interface DrugSectionRow {
  key: string;
  val: string;
  tags?: string[];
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
  quick?: DrugQuickRow[] | null;
}

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS public.drugs (
    id serial PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    class text NOT NULL,
    subclass text NOT NULL,
    category text NOT NULL,
    accent text NOT NULL,
    tag text NOT NULL,
    schedule text NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS drugs_name_idx ON public.drugs (name);`,
  `CREATE INDEX IF NOT EXISTS drugs_category_idx ON public.drugs (category);`,
  `CREATE TABLE IF NOT EXISTS public.drug_stats (
    id serial PRIMARY KEY,
    drug_id integer NOT NULL REFERENCES public.drugs(id) ON DELETE cascade,
    label text NOT NULL,
    value text NOT NULL,
    cls text NOT NULL DEFAULT '',
    flag text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS drug_stats_drug_id_idx ON public.drug_stats (drug_id);`,
  `CREATE TABLE IF NOT EXISTS public.drug_sections (
    id serial PRIMARY KEY,
    drug_id integer NOT NULL REFERENCES public.drugs(id) ON DELETE cascade,
    section_title text NOT NULL,
    section_type text NOT NULL,
    section_sort integer NOT NULL DEFAULT 0,
    row_key text NOT NULL,
    row_val text NOT NULL,
    row_tags text[] NOT NULL DEFAULT '{}',
    row_patient jsonb DEFAULT NULL,
    row_sort integer NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS drug_sections_drug_id_idx ON public.drug_sections (drug_id);`,
  `ALTER TABLE public.drug_sections ADD COLUMN IF NOT EXISTS row_patient jsonb;`,
  `CREATE TABLE IF NOT EXISTS public.drug_quick (
    id serial PRIMARY KEY,
    drug_id integer NOT NULL REFERENCES public.drugs(id) ON DELETE cascade,
    label text NOT NULL,
    value text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS drug_quick_drug_id_idx ON public.drug_quick (drug_id);`,
];

function envEnabled(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return !["0", "false", "no", "off"].includes(value);
}

function snapshotPathCandidates(): string[] {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return [
    path.resolve(process.cwd(), "scripts/src/drugs-snapshot.json"),
    path.resolve(process.cwd(), "../../scripts/src/drugs-snapshot.json"),
    path.resolve(moduleDir, "../../../scripts/src/drugs-snapshot.json"),
  ];
}

async function readSnapshot(): Promise<DrugRecord[]> {
  const snapshotPath = snapshotPathCandidates().find((candidate) => existsSync(candidate));
  if (!snapshotPath) {
    throw new Error("Unable to locate scripts/src/drugs-snapshot.json for empty database seeding.");
  }

  const raw = JSON.parse(readFileSync(snapshotPath, "utf8")) as DrugRecord[];
  const { drugCreateSchema } = await import("../drug-schema.js");

  const failures: string[] = [];
  for (const drug of raw) {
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
      failures.push(
        `${drug.slug}: ${parsed.error.issues
          .map((i) => `${i.path.join(".") || "<root>"} ${i.message}`)
          .join("; ")}`,
      );
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `Snapshot failed API schema validation:\n${failures.slice(0, 20).join("\n")}`,
    );
  }

  return raw;
}

async function ensureSchema(pool: { query: (sql: string, params?: unknown[]) => Promise<unknown> }): Promise<void> {
  for (const statement of schemaStatements) {
    await pool.query(statement);
  }
}

async function seedSnapshotIfEmpty(
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: { count: string }[] }> },
  db: DbClient,
  schema: DbSchema,
): Promise<number> {
  const { rows } = await pool.query("select count(*)::text as count from public.drugs");
  const [{ count = "0" } = { count: "0" }] = rows;
  if (Number(count) > 0) return Number(count);

  const snapshot = await readSnapshot();
  await db.transaction(async (tx) => {
    for (const drug of snapshot) {
      const [inserted] = await tx
        .insert(schema.drugs)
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
        .returning({ id: schema.drugs.id });

      if (!inserted) throw new Error(`Failed to insert drug ${drug.slug}.`);

      if (drug.stats.length > 0) {
        await tx.insert(schema.drugStats).values(
          drug.stats.map((stat, index) => ({
            drugId: inserted.id,
            label: stat.label,
            value: stat.value,
            cls: stat.cls || "",
            flag: stat.flag || "",
            sortOrder: index,
          })),
        );
      }

      const sectionRows = drug.sections.flatMap((section, sectionIndex) =>
        section.rows.map((row, rowIndex) => ({
          drugId: inserted.id,
          sectionTitle: section.title,
          sectionType: section.type,
          sectionSort: sectionIndex,
          rowKey: row.key,
          rowVal: row.val,
          rowTags: Array.isArray(row.tags) ? row.tags : [],
          rowPatient: row.patient ?? null,
          rowSort: rowIndex,
        })),
      );
      if (sectionRows.length > 0) await tx.insert(schema.drugSections).values(sectionRows);

      const quick = drug.quick ?? [];
      if (quick.length > 0) {
        await tx.insert(schema.drugQuick).values(
          quick.map((row, index) => ({
            drugId: inserted.id,
            label: row.label,
            value: row.value,
            sortOrder: index,
          })),
        );
      }
    }
  });

  return snapshot.length;
}

export async function prepareDatabaseForRuntime(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) return;
  if (!envEnabled("AUTO_ENSURE_DB_SCHEMA", true)) return;

  const [{ pool, db }, schema] = await Promise.all([
    import("@workspace/db"),
    import("@workspace/db/schema"),
  ]);

  // Serialize first-run schema/seed so parallel startups don't race and crash on unique constraints.
  const BOOTSTRAP_LOCK_KEY = 924_112_431;

  await pool.query("SELECT pg_advisory_lock($1)", [BOOTSTRAP_LOCK_KEY]);
  try {
    await ensureSchema(pool);

    if (envEnabled("AUTO_SEED_DRUGS_IF_EMPTY", true)) {
      await seedSnapshotIfEmpty(pool, db, schema);
    }
  } finally {
    await pool.query("SELECT pg_advisory_unlock($1)", [BOOTSTRAP_LOCK_KEY]);
  }
}
