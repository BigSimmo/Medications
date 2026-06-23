/**
 * DrugListService — read-only operations that return drug index data.
 *
 * Provides the flat drug list and the category-grouped view used by the
 * Clinical Drug Guide landing page.
 */

import { asc, and, inArray } from "drizzle-orm";

import { db } from "@workspace/db";
import { drugSections } from "@workspace/db/schema";

import {
  sourceReviewFromRows,
} from "../drug-source-review.js";
import type {
  DrugCategoriesResponse,
  DrugCategoryItem,
  DrugListItemWithSourceReview,
} from "../contracts/drugs.js";
import {
  fetchDrugIndex,
  fetchSourceReviewMap,
  stripSectionText,
} from "./drug-helpers.js";

export async function getDrugList(): Promise<DrugListItemWithSourceReview[]> {
  const index = await fetchDrugIndex();

  const sourceReviewMap = await fetchSourceReviewMap(index.map((drug) => drug.id));
  return index.map((drug) => ({ ...drug, sourceReview: sourceReviewMap.get(drug.id) }));
}

export async function getDrugCategories(): Promise<DrugCategoriesResponse> {
  const index = await fetchDrugIndex();

  const indicationsMap = new Map<number, string[]>();
  const summaryMap = new Map<number, string>();
  let sourceReviewMap = new Map<number, ReturnType<typeof sourceReviewFromRows>>();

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

    const sourceRowsByDrug = new Map<number, Parameters<typeof sourceReviewFromRows>[0]>();
    for (const row of sectionRows) {
      if (row.drugId == null) continue;
      if (row.sectionType === "src") {
        sourceRowsByDrug.set(row.drugId, [...(sourceRowsByDrug.get(row.drugId) ?? []), row]);
        continue;
      }

      const stripped = stripSectionText(row.rowVal);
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
