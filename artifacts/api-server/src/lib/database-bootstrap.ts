import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { db as Db } from "@workspace/db";
import type * as Schema from "@workspace/db/schema";
import { schemaStatements } from "@workspace/db/schema";

type DbClient = typeof Db;
type DbSchema = typeof Schema;

export type DatabaseBootstrapState = "not-required" | "pending" | "retrying" | "ready" | "failed";

export interface DatabaseBootstrapStatus {
  status: DatabaseBootstrapState;
  required: boolean;
  attempts: number;
  maxAttempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  completedAt: string | null;
  lastError: string | null;
}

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

function envEnabled(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return !["0", "false", "no", "off"].includes(value);
}

function parsePositiveIntegerEnv(name: string, fallback: number): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function databaseBootstrapRequired(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim()) && envEnabled("AUTO_ENSURE_DB_SCHEMA", true);
}

function retryConfig() {
  const maxAttempts = parsePositiveIntegerEnv("DB_BOOTSTRAP_MAX_ATTEMPTS", 12);
  const initialDelayMs = parsePositiveIntegerEnv("DB_BOOTSTRAP_INITIAL_DELAY_MS", 1_000);
  const maxDelayMs = parsePositiveIntegerEnv("DB_BOOTSTRAP_MAX_DELAY_MS", 15_000);
  return { maxAttempts, initialDelayMs, maxDelayMs };
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function publicBootstrapError(_error: unknown): string {
  return "Database bootstrap attempt failed.";
}

let bootstrapStatus: DatabaseBootstrapStatus = {
  status: databaseBootstrapRequired() ? "pending" : "not-required",
  required: databaseBootstrapRequired(),
  attempts: 0,
  maxAttempts: retryConfig().maxAttempts,
  lastAttemptAt: null,
  nextRetryAt: null,
  completedAt: null,
  lastError: null,
};

function setBootstrapStatus(next: Partial<DatabaseBootstrapStatus>): void {
  bootstrapStatus = {
    ...bootstrapStatus,
    ...next,
  };
}

export function getDatabaseBootstrapStatus(): DatabaseBootstrapStatus {
  return { ...bootstrapStatus };
}

export function isDatabaseBootstrapReadyForRequests(): boolean {
  return !bootstrapStatus.required || bootstrapStatus.status === "ready";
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

async function ensureSchema(client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }): Promise<void> {
  for (const statement of schemaStatements) {
    await client.query(statement);
  }
}

async function seedSnapshotIfEmpty(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: { count: string }[] }> },
  db: DbClient,
  schema: DbSchema,
): Promise<number> {
  const { rows } = await client.query("select count(*)::text as count from public.drugs");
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

async function prepareDatabaseOnce(): Promise<void> {
  const [{ pool, db }, schema] = await Promise.all([
    import("@workspace/db"),
    import("@workspace/db/schema"),
  ]);

  // Acquire a dedicated client so that pg_advisory_lock and pg_advisory_unlock
  // are guaranteed to run on the same session-scoped connection. Using pool.query
  // can route each call to a different pooled connection, which would cause the
  // unlock to silently no-op and leak the lock across future pool connections.
  const BOOTSTRAP_LOCK_KEY = 924_112_431;
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [BOOTSTRAP_LOCK_KEY]);
    try {
      await ensureSchema(client);

      if (envEnabled("AUTO_SEED_DRUGS_IF_EMPTY", true)) {
        await seedSnapshotIfEmpty(client, db, schema);
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [BOOTSTRAP_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

export async function prepareDatabaseForRuntime(): Promise<void> {
  const required = databaseBootstrapRequired();
  const config = retryConfig();
  setBootstrapStatus({
    required,
    maxAttempts: config.maxAttempts,
    attempts: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    completedAt: null,
    lastError: null,
    status: required ? "pending" : "not-required",
  });

  if (!required) return;

  let delayMs = config.initialDelayMs;
  let lastError: unknown;

  for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
    setBootstrapStatus({
      attempts: attempt,
      lastAttemptAt: new Date().toISOString(),
      nextRetryAt: null,
      status: attempt === 1 ? "pending" : "retrying",
      lastError: attempt === 1 ? null : bootstrapStatus.lastError,
    });

    try {
      await prepareDatabaseOnce();
      setBootstrapStatus({
        status: "ready",
        completedAt: new Date().toISOString(),
        nextRetryAt: null,
        lastError: null,
      });
      return;
    } catch (error) {
      lastError = error;
      const exhausted = attempt >= config.maxAttempts;
      const nextRetryAt = exhausted ? null : new Date(Date.now() + delayMs).toISOString();
      setBootstrapStatus({
        status: exhausted ? "failed" : "retrying",
        lastError: publicBootstrapError(error),
        nextRetryAt,
      });

      if (exhausted) break;

      await wait(delayMs);
      delayMs = Math.min(delayMs * 2, config.maxDelayMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Database bootstrap failed.");
}
