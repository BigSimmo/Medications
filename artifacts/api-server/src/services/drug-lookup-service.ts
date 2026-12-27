/**
 * DrugLookupService — single-drug retrieval by identifier (numeric ID or slug).
 */

import { asc, eq } from "drizzle-orm";

import { db } from "@workspace/db";
import { drugs, drugStats, drugSections, drugQuick } from "@workspace/db/schema";

import { patientMetadataSchema } from "../drug-schema.js";
import { sourceReviewFromRows } from "../drug-source-review.js";
import { validDrugIdentifier, type GetDrugResponse } from "../contracts/drugs.js";

type DrugResponseRow = GetDrugResponse["sections"][number]["rows"][number];

export async function getDrugByIdentifier(identifier: string): Promise<GetDrugResponse | null> {
  if (!validDrugIdentifier(identifier)) return null;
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
