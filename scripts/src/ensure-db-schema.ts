import { pool } from "../../lib/db/src/index.js";

const statements = [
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

for (const statement of statements) {
  await pool.query(statement);
}

const requiredTables = ["drugs", "drug_stats", "drug_sections", "drug_quick"];
const tableResult = await pool.query<{ table_name: string }>(
  `select table_name
   from information_schema.tables
   where table_schema = 'public'
     and table_name = any($1::text[])`,
  [requiredTables],
);

const columnResult = await pool.query(
  `select 1
   from information_schema.columns
   where table_schema=$1
     and table_name=$2
     and column_name=$3`,
  ["public", "drug_sections", "row_patient"],
);

await pool.end();

const existingTables = new Set(tableResult.rows.map((row) => row.table_name));
const missingTables = requiredTables.filter((table) => !existingTables.has(table));
if (missingTables.length > 0) {
  throw new Error(`Required tables missing after schema setup: ${missingTables.join(", ")}`);
}

if (columnResult.rowCount !== 1) {
  throw new Error("row_patient migration did not apply.");
}

console.log("Database schema is ready.");
