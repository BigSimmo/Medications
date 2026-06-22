/**
 * Canonical DDL statements for the Medications database schema.
 *
 * Shared by:
 *  - scripts/src/ensure-db-schema.ts  (standalone schema-setup script)
 *  - artifacts/api-server/src/lib/database-bootstrap.ts  (startup bootstrap)
 *
 * Keep this file as the single source of truth so both consumers stay in sync
 * as the Drizzle schema evolves.
 */
export const schemaStatements: readonly string[] = [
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
