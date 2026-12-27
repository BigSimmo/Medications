import { pool } from "../../lib/db/src/index.js";
import { schemaStatements } from "@workspace/db/schema";

try {
  for (const statement of schemaStatements) {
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

  const existingTables = new Set(tableResult.rows.map((row) => row.table_name));
  const missingTables = requiredTables.filter((table) => !existingTables.has(table));
  if (missingTables.length > 0) {
    throw new Error(`Required tables missing after schema setup: ${missingTables.join(", ")}`);
  }

  if (columnResult.rowCount !== 1) {
    throw new Error("row_patient migration did not apply.");
  }

  console.log("Database schema is ready.");
} finally {
  await pool.end();
}
