/**
 * Internal helpers shared across the drug service sub-modules.
 *
 * Nothing in this file is part of the public API of the services package.
 * Import from drug-list-service, drug-lookup-service, or drug-mutation-service
 * (or from the barrel services/drugs.ts) instead.
 */

import { randomUUID } from "node:crypto";

import { asc, and, eq, inArray } from "drizzle-orm";

import { db } from "@workspace/db";
import { drugs, drugSections } from "@workspace/db/schema";

import {
  sourceReviewFromRows,
  type SourceReviewPayload,
  type SourceReviewRowLike,
} from "../drug-source-review.js";
import type { DrugListItemWithSourceReview } from "../contracts/drugs.js";

export const SLUG_WRITE_ATTEMPTS = 3;

export const DRUG_LIST_SELECT = {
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

/** Strips markdown-style bold/highlight markers from a section text value. */
export function stripSectionText(value: unknown): string {
  return String(value ?? "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/!!(.*?)!!/g, "$1")
    .trim();
}

/** Converts a drug display name to a URL-safe slug. */
export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "drug"
  );
}

/** Appends a short random suffix to a slug to resolve uniqueness collisions. */
export function slugWithSuffix(baseSlug: string): string {
  return `${baseSlug}-${randomUUID().slice(0, 8)}`;
}

/** Returns true when a database error is a PostgreSQL unique-constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

/** Fetches the full drug index ordered by category then name. */
export async function fetchDrugIndex(): Promise<DrugListItemWithSourceReview[]> {
  return db
    .select(DRUG_LIST_SELECT)
    .from(drugs)
    .orderBy(asc(drugs.category), asc(drugs.name));
}

/**
 * Fetches source-review payloads for a set of drug IDs, keyed by drug ID.
 * Returns an empty map when the ID list is empty.
 */
export async function fetchSourceReviewMap(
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
