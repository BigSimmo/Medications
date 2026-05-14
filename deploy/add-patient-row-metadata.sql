alter table if exists public.drug_sections
  add column if not exists row_patient jsonb;
