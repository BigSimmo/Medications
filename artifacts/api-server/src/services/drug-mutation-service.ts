/**
 * DrugMutationService — create, update, and delete operations on drug records.
 *
 * All write operations are wrapped in database transactions.  Slug uniqueness
 * collisions are retried up to SLUG_WRITE_ATTEMPTS times before propagating.
 */

import { eq } from "drizzle-orm";

import { db } from "@workspace/db";
import { drugs, drugStats, drugSections, drugQuick } from "@workspace/db/schema";

import type {
  DrugCreateRequest,
  DrugUpdateRequest,
  DrugWriteResult,
} from "../contracts/drugs.js";
import {
  SLUG_WRITE_ATTEMPTS,
  slugify,
  slugWithSuffix,
  isUniqueViolation,
} from "./drug-helpers.js";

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
