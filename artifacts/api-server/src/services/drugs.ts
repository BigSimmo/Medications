import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@workspace/db";
import { drugs, drugQuick, drugSections, drugStats } from "@workspace/db/schema";

import { patientMetadataSchema } from "../drug-schema.js";
import {
  sourceReviewFromRows,
  type SourceReviewPayload,
  type SourceReviewRowLike,
} from "../drug-source-review.js";
import {
  type DrugCategoriesResponse,
  type DrugCategoryItem,
  type DrugCreateRequest,
  type DrugListItemWithSourceReview,
  type DrugUpdateRequest,
  type GetDrugResponse,
  type DrugWriteResult,
} from "../contracts/drugs.js";

const SLUG_WRITE_ATTEMPTS = 3;
type DrugResponseRow = GetDrugResponse["sections"][number]["rows"][number];

// Normalises whitespace only — preserves **bold** and !!caution!! markers so
// the API returns faithful data. The renderer applies plainClinicalText() at
// display time to strip markers for plain-text contexts (search snippets,
// sibling card subtitles), and parseMarkdown() for rich-text rendering.
function normalizeSectionText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "drug"
  );
}

function slugWithSuffix(baseSlug: string): string {
  return `${baseSlug}-${randomUUID().slice(0, 8)}`;
}

function isUniqueViolation(err: unknown): boolean {
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

const DRUG_LIST_SELECT = {
  id: drugs.id,
  slug: drugs.slug,
  name: drugs.name,
  class: drugs.class,
  subclass: drugs.subclass,
  category: drugs.category,
  accent: drugs.accent,
  tag: drugs.tag,
  schedule: drugs.schedule,
} as const;

async function fetchDrugIndex(): Promise<DrugListItemWithSourceReview[]> {
  return db
    .select(DRUG_LIST_SELECT)
    .from(drugs)
    .orderBy(asc(drugs.category), asc(drugs.name));
}

export async function getDrugList(): Promise<DrugListItemWithSourceReview[]> {
  const index = await fetchDrugIndex();

  const sourceReviewMap = await fetchSourceReviewMap(index.map((drug) => drug.id));
  return index.map((drug) => ({ ...drug, sourceReview: sourceReviewMap.get(drug.id) }));
}

export async function getDrugCategories(): Promise<DrugCategoriesResponse> {
  const index = await fetchDrugIndex();

  const indicationsMap = new Map<number, string[]>();
  const summaryMap = new Map<number, string>();
  let sourceReviewMap = new Map<number, SourceReviewPayload>();

  if (index.length > 0) {
    const ids = index.map((drug) => drug.id);
    const sectionRows = await db
      .select({
        drugId: drugSections.drugId,
        sectionType: drugSections.sectionType,
        rowKey: drugSections.rowKey,
        rowVal: drugSections.rowVal,
        rowSort: drugSections.rowSort,
      })
      .from(drugSections)
      .where(
        and(
          inArray(drugSections.drugId, ids),
          inArray(drugSections.sectionType, ["ind", "summary", "src"]),
        ),
      )
      .orderBy(asc(drugSections.drugId), asc(drugSections.rowSort));

    const sourceRowsByDrug = new Map<number, SourceReviewRowLike[]>();
    for (const row of sectionRows) {
      if (row.drugId == null) continue;
      if (row.sectionType === "src") {
        sourceRowsByDrug.set(row.drugId, [...(sourceRowsByDrug.get(row.drugId) ?? []), row]);
        continue;
      }

      const stripped = normalizeSectionText(row.rowVal);
      if (!stripped) continue;

      if (row.sectionType === "ind") {
        if (!indicationsMap.has(row.drugId)) indicationsMap.set(row.drugId, []);
        const list = indicationsMap.get(row.drugId)!;
        if (list.length < 3) list.push(stripped);
      } else if (row.sectionType === "summary" && !summaryMap.has(row.drugId)) {
        summaryMap.set(row.drugId, stripped);
      }
    }
    sourceReviewMap = new Map(
      ids.map((drugId) => [drugId, sourceReviewFromRows(sourceRowsByDrug.get(drugId) ?? [])]),
    );
  }

  const categoryMap = new Map<string, DrugCategoryItem[]>();
  for (const drug of index) {
    if (!categoryMap.has(drug.category)) categoryMap.set(drug.category, []);
    const list = categoryMap.get(drug.category)!;
    list.push({
      ...drug,
      indications: indicationsMap.get(drug.id) ?? [],
      summary: summaryMap.get(drug.id) ?? null,
      sourceReview: sourceReviewMap.get(drug.id),
    });
  }

  return Array.from(categoryMap.entries()).map(([category, items]) => ({
    category,
    drugs: items,
  }));
}

export async function getDrugByIdentifier(identifier: string): Promise<GetDrugResponse | null> {
  const numericId = /^\d+$/.test(identifier) ? Number.parseInt(identifier, 10) : null;

  const [drug] = numericId === null
    ? await db.select().from(drugs).where(eq(drugs.slug, identifier))
    : await db.select().from(drugs).where(eq(drugs.id, numericId));

  if (!drug) return null;

  const [stats, sectionRows, quick] = await Promise.all([
    db
      .select({
        label: drugStats.label,
        value: drugStats.value,
        cls: drugStats.cls,
        flag: drugStats.flag,
      })
      .from(drugStats)
      .where(eq(drugStats.drugId, drug.id))
      .orderBy(asc(drugStats.sortOrder)),
    db
      .select({
        sectionTitle: drugSections.sectionTitle,
        sectionType: drugSections.sectionType,
        sectionSort: drugSections.sectionSort,
        rowKey: drugSections.rowKey,
        rowVal: drugSections.rowVal,
        rowTags: drugSections.rowTags,
        rowPatient: drugSections.rowPatient,
        rowSort: drugSections.rowSort,
      })
      .from(drugSections)
      .where(eq(drugSections.drugId, drug.id))
      .orderBy(asc(drugSections.sectionSort), asc(drugSections.rowSort)),
    db
      .select({ label: drugQuick.label, value: drugQuick.value })
      .from(drugQuick)
      .where(eq(drugQuick.drugId, drug.id))
      .orderBy(asc(drugQuick.sortOrder)),
  ]);

  const sectionsMap = new Map<
    string,
    {
      title: string;
      type: string;
      sort: number;
      rows: {
        key: string;
        val: string;
        tags: string[];
        patient: DrugResponseRow["patient"] | null;
        sort: number;
      }[];
    }
  >();

  for (const row of sectionRows) {
    const key = `${row.sectionSort}__${row.sectionType}__${row.sectionTitle}`;
    if (!sectionsMap.has(key)) {
      sectionsMap.set(key, {
        title: row.sectionTitle,
        type: row.sectionType,
        sort: row.sectionSort,
        rows: [],
      });
    }

    const parsedPatient = patientMetadataSchema.safeParse(row.rowPatient);

    sectionsMap.get(key)!.rows.push({
      key: row.rowKey,
      val: row.rowVal,
      tags: row.rowTags,
      patient: parsedPatient.success ? parsedPatient.data : null,
      sort: row.rowSort,
    });
  }

  const sections = Array.from(sectionsMap.values())
    .sort((a, b) => a.sort - b.sort)
    .map(({ title, type, rows }) => ({
      title,
      type,
      rows: rows
        .sort((a, b) => a.sort - b.sort)
        .map(({ key, val, tags, patient }) => ({
          key,
          val,
          tags,
          ...(patient ? { patient } : {}),
        })),
    }));

  return {
    ...drug,
    sourceReview: sourceReviewFromRows(sectionRows.filter((row) => row.sectionType === "src")),
    stats,
    sections,
    quick: quick.length > 0 ? quick : null,
  };
}

async function fetchSourceReviewMap(
  drugIds: number[],
): Promise<Map<number, SourceReviewPayload>> {
  const sourceReviewMap = new Map<number, SourceReviewPayload>();
  if (drugIds.length === 0) return sourceReviewMap;

  const sectionRows = await db
    .select({
      drugId: drugSections.drugId,
      rowKey: drugSections.rowKey,
      rowVal: drugSections.rowVal,
      rowSort: drugSections.rowSort,
    })
    .from(drugSections)
    .where(and(inArray(drugSections.drugId, drugIds), eq(drugSections.sectionType, "src")))
    .orderBy(asc(drugSections.drugId), asc(drugSections.rowSort));

  const rowsByDrug = new Map<number, SourceReviewRowLike[]>();
  for (const row of sectionRows) {
    if (row.drugId == null) continue;
    rowsByDrug.set(row.drugId, [...(rowsByDrug.get(row.drugId) ?? []), row]);
  }

  for (const drugId of drugIds) {
    sourceReviewMap.set(drugId, sourceReviewFromRows(rowsByDrug.get(drugId) ?? []));
  }

  return sourceReviewMap;
}

export async function createDrug(payload: DrugCreateRequest): Promise<DrugWriteResult> {
  const slug = slugify(payload.name);

  for (let attempt = 0; attempt < SLUG_WRITE_ATTEMPTS; attempt++) {
    const candidateSlug = attempt === 0 ? slug : slugWithSuffix(slug);

    try {
      const inserted = await db.transaction(async (tx) => {
        const [conflict] = await tx
          .select({ id: drugs.id })
          .from(drugs)
          .where(eq(drugs.slug, candidateSlug));
        const finalSlug = conflict ? slugWithSuffix(slug) : candidateSlug;

        const [drugRecord] = await tx
          .insert(drugs)
          .values({
            slug: finalSlug,
            name: payload.name,
            class: payload.class,
            subclass: payload.subclass,
            category: payload.category,
            accent: payload.accent,
            tag: payload.tag,
            schedule: payload.schedule,
          })
          .returning();

        if (!drugRecord) {
          throw new Error("Failed to persist new drug");
        }

        if (payload.stats && payload.stats.length > 0) {
          await tx.insert(drugStats).values(
            payload.stats.map((stat, index) => ({
              drugId: drugRecord.id,
              label: stat.label,
              value: stat.value,
              cls: stat.cls || "",
              flag: stat.flag || "",
              sortOrder: index,
            })),
          );
        }

        if (payload.sections && payload.sections.length > 0) {
          const rows: (typeof drugSections.$inferInsert)[] = [];
          payload.sections.forEach((section, sectionIndex) => {
            if (!section.rows || section.rows.length === 0) return;
            section.rows.forEach((row, rowIndex) => {
              rows.push({
                drugId: drugRecord.id,
                sectionTitle: section.title,
                sectionType: section.type,
                sectionSort: sectionIndex,
                rowKey: row.key,
                rowVal: row.val,
                rowTags: row.tags || [],
                rowPatient: row.patient ?? null,
                rowSort: rowIndex,
              });
            });
          });
          if (rows.length > 0) {
            await tx.insert(drugSections).values(rows);
          }
        }

        if (payload.quick && payload.quick.length > 0) {
          await tx.insert(drugQuick).values(
            payload.quick.map((quickRow, index) => ({
              drugId: drugRecord.id,
              label: quickRow.label,
              value: quickRow.value,
              sortOrder: index,
            })),
          );
        }

        return drugRecord;
      });

      return {
        id: inserted.id,
        slug: inserted.slug,
        name: inserted.name,
      };
    } catch (err) {
      if (isUniqueViolation(err) && attempt < SLUG_WRITE_ATTEMPTS - 1) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Failed to create drug after slug retry attempts");
}

export async function updateDrug(
  id: number,
  payload: DrugUpdateRequest,
): Promise<DrugWriteResult | null> {
  const [existing] = await db.select({ id: drugs.id }).from(drugs).where(eq(drugs.id, id));
  if (!existing) {
    return null;
  }

  const baseUpdates: {
    name?: string;
    class?: string;
    subclass?: string;
    category?: string;
    accent?: string;
    tag?: string;
    schedule?: string;
    slug?: string;
  } = {};

  if (payload.name !== undefined) baseUpdates.name = payload.name;
  if (payload.class !== undefined) baseUpdates.class = payload.class;
  if (payload.subclass !== undefined) baseUpdates.subclass = payload.subclass;
  if (payload.category !== undefined) baseUpdates.category = payload.category;
  if (payload.accent !== undefined) baseUpdates.accent = payload.accent;
  if (payload.tag !== undefined) baseUpdates.tag = payload.tag;
  if (payload.schedule !== undefined) baseUpdates.schedule = payload.schedule;

  for (let attempt = 0; attempt < SLUG_WRITE_ATTEMPTS; attempt++) {
    try {
      const updated = await db.transaction(async (tx) => {
        const updates = { ...baseUpdates };

        if (payload.name !== undefined) {
          const newSlug = slugify(payload.name);
          const candidateSlug = attempt === 0 ? newSlug : slugWithSuffix(newSlug);
          const [conflict] = await tx
            .select({ id: drugs.id })
            .from(drugs)
            .where(eq(drugs.slug, candidateSlug));

          updates.slug =
            conflict && conflict.id !== id ? slugWithSuffix(newSlug) : candidateSlug;
        }

        if (Object.keys(updates).length > 0) {
          await tx.update(drugs).set(updates).where(eq(drugs.id, id));
        }

        if (payload.stats !== undefined) {
          await tx.delete(drugStats).where(eq(drugStats.drugId, id));
          if (payload.stats.length > 0) {
            await tx.insert(drugStats).values(
              payload.stats.map((stat, index) => ({
                drugId: id,
                label: stat.label,
                value: stat.value,
                cls: stat.cls || "",
                flag: stat.flag || "",
                sortOrder: index,
              })),
            );
          }
        }

        if (payload.sections !== undefined) {
          await tx.delete(drugSections).where(eq(drugSections.drugId, id));
          const rows: (typeof drugSections.$inferInsert)[] = [];
          payload.sections.forEach((section, sectionIndex) => {
            if (!section.rows || section.rows.length === 0) return;
            section.rows.forEach((row, rowIndex) => {
              rows.push({
                drugId: id,
                sectionTitle: section.title,
                sectionType: section.type,
                sectionSort: sectionIndex,
                rowKey: row.key,
                rowVal: row.val,
                rowTags: row.tags || [],
                rowPatient: row.patient ?? null,
                rowSort: rowIndex,
              });
            });
          });
          if (rows.length > 0) {
            await tx.insert(drugSections).values(rows);
          }
        }

        if (payload.quick !== undefined) {
          await tx.delete(drugQuick).where(eq(drugQuick.drugId, id));
          if (payload.quick.length > 0) {
            await tx.insert(drugQuick).values(
              payload.quick.map((item, index) => ({
                drugId: id,
                label: item.label,
                value: item.value,
                sortOrder: index,
              })),
            );
          }
        }

        const [row] = await tx.select().from(drugs).where(eq(drugs.id, id));
        return row;
      });

      if (!updated) {
        return null;
      }

      return {
        id: updated.id,
        slug: updated.slug,
        name: updated.name,
      };
    } catch (err) {
      if (isUniqueViolation(err) && attempt < SLUG_WRITE_ATTEMPTS - 1) {
        continue;
      }
      throw err;
    }
  }

  return null;
}

export async function deleteDrugById(id: number): Promise<boolean> {
  const [removed] = await db
    .delete(drugs)
    .where(eq(drugs.id, id))
    .returning({ id: drugs.id });
  return removed !== undefined;
}
