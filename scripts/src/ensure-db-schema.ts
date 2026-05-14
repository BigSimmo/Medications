import { pool } from "../../lib/db/src/index.js";

await pool.query("ALTER TABLE public.drug_sections ADD COLUMN IF NOT EXISTS row_patient jsonb;");

const result = await pool.query(
  "select 1 from information_schema.columns where table_schema=$1 and table_name=$2 and column_name=$3",
  ["public", "drug_sections", "row_patient"],
);

await pool.end();

if (result.rowCount !== 1) {
  throw new Error("row_patient migration did not apply.");
}

console.log("row_patient exists");
