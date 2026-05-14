/**
 * Guarded local database refresh from scripts/src/drugs-snapshot.json.
 *
 * Default mode is dry-run. Use --write to refresh a local database.
 * Obvious hosted/remote URLs are refused unless --allow-remote is supplied.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drugCreateSchema } from "../../artifacts/api-server/src/drug-schema.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "../..");
const SNAPSHOT_PATH = path.resolve(__dirname, "./drugs-snapshot.json");
const WRITE = process.argv.includes("--write") || process.argv.includes("--apply");
const ALLOW_REMOTE = process.argv.includes("--allow-remote");

interface DrugStat {
  label: string;
  value: string;
  cls: string;
  flag: string;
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

type Db = typeof import("@workspace/db")["db"];
type Schema = typeof import("@workspace/db/schema");

function assertDatabaseUrlIsAllowed(): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL must be set.");

  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "host.docker.internal"]);
  const looksHosted =
    host.includes("railway") ||
    host.includes("rlwy.net") ||
    host.includes("neon.tech") ||
    host.includes("supabase") ||
    host.includes("render.com") ||
    host.includes("amazonaws.com");

  if (!ALLOW_REMOTE && !localHosts.has(host) && looksHosted) {
    throw new Error(
      `Refusing to refresh likely hosted database "${host}". ` +
        "Use a local DATABASE_URL, or pass --allow-remote only after explicit approval.",
    );
  }
}

function validateSnapshot(snapshot: DrugRecord[]): void {
  const failures: string[] = [];
  for (const drug of snapshot) {
    const result = drugCreateSchema.safeParse({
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
    if (!result.success) {
      failures.push(`${drug.slug}: ${result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
    }
  }
  if (failures.length) {
    throw new Error(`Snapshot failed validation:\n${failures.slice(0, 20).join("\n")}`);
  }
}

async function writeBackup(db: Db, schema: Schema): Promise<string> {
  const backupDir = path.resolve(ROOT, "data/backups");
  mkdirSync(backupDir, { recursive: true });
  const filePath = path.join(backupDir, `local-db-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const payload = {
    generatedAt: new Date().toISOString(),
    drugs: await db.select().from(schema.drugs),
    drugStats: await db.select().from(schema.drugStats),
    drugSections: await db.select().from(schema.drugSections),
    drugQuick: await db.select().from(schema.drugQuick),
  };
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return filePath;
}

async function refresh(db: Db, schema: Schema, snapshot: DrugRecord[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(schema.drugQuick);
    await tx.delete(schema.drugSections);
    await tx.delete(schema.drugStats);
    await tx.delete(schema.drugs);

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
}

const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as DrugRecord[];
validateSnapshot(snapshot);
assertDatabaseUrlIsAllowed();

const [{ db }, schema] = await Promise.all([import("@workspace/db"), import("@workspace/db/schema")]);
const currentRows = await db.select({ id: schema.drugs.id }).from(schema.drugs);
console.log(
  `Snapshot validated.\n` +
    `  Snapshot drugs : ${snapshot.length}\n` +
    `  Current DB rows: ${currentRows.length}\n` +
    `  Mode           : ${WRITE ? "WRITE" : "DRY RUN"}`,
);

if (!WRITE) {
  console.log("No database changes made. Re-run with --write to refresh a local database.");
  process.exit(0);
}

const backupPath = await writeBackup(db, schema);
console.log(`Backup written: ${path.relative(ROOT, backupPath).replace(/\\/g, "/")}`);
await refresh(db, schema, snapshot);
const refreshedRows = await db.select({ id: schema.drugs.id }).from(schema.drugs);
if (refreshedRows.length !== snapshot.length) {
  throw new Error(`Post-refresh count mismatch: expected ${snapshot.length}, got ${refreshedRows.length}.`);
}

console.log(`Local database refreshed from snapshot. Verified ${refreshedRows.length} drug rows.`);
