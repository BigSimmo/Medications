import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { drugs, drugStats, drugSections, drugQuick } from "@workspace/db/schema";
import { eq, asc, inArray, and } from "drizzle-orm";
import { requireApiKey } from "../middlewares/auth";
import { z } from "zod/v4";
import { drugCreateSchema, drugUpdateSchema } from "../drug-schema.js";
import { randomUUID } from "node:crypto";
import { sourceReviewFromRows, type SourceReviewPayload, type SourceReviewRowLike } from "../drug-source-review.js";

const router: IRouter = Router();
const SLUG_WRITE_ATTEMPTS = 3;

function parseNumericIdParam(idParam: string): number | null {
  if (!/^\d+$/.test(idParam)) return null;
  const numericId = Number(idParam);
  return Number.isSafeInteger(numericId) ? numericId : null;
}

function slugify(name: string): string {
  return (
    name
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

async function fetchDrugIndex() {
  return db
    .select({
      id: drugs.id,
      slug: drugs.slug,
      name: drugs.name,
      class: drugs.class,
      subclass: drugs.subclass,
      category: drugs.category,
      accent: drugs.accent,
      tag: drugs.tag,
      schedule: drugs.schedule,
    })
    .from(drugs)
    .orderBy(asc(drugs.category), asc(drugs.name));
}

async function fetchSourceReviewMap(drugIds: number[]): Promise<Map<number, SourceReviewPayload>> {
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

/**
 * @deprecated Use GET /api/drugs/categories instead.
 * Kept for backward compatibility with external consumers.
 * Returns the same drug records as a flat array.
 */
router.get("/drugs", async (req, res) => {
  try {
    const index = await fetchDrugIndex();
    const sourceReviewMap = await fetchSourceReviewMap(index.map((drug) => drug.id));
    const result = index.map((drug) => ({ ...drug, sourceReview: sourceReviewMap.get(drug.id) }));
    res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
    res.set("Surrogate-Key", "drug-list");
    res.set("Cache-Tag", "drug-list");
    res.set("Deprecation", "true");
    res.set("Link", '</api/drugs/categories>; rel="successor-version"');
    res.json(result);
  } catch (err) {
    req.log.error(err, "Failed to fetch drug index");
    if (!res.headersSent) res.status(500).json({ error: "Failed to fetch drug index" });
  }
});

router.get("/drugs/categories", async (req, res) => {
  try {
    const index = await fetchDrugIndex();

    let indicationsMap = new Map<number, string[]>();
    let summaryMap = new Map<number, string>();
    let sourceReviewMap = new Map<number, SourceReviewPayload>();
    if (index.length > 0) {
      const drugIds = index.map((d) => d.id);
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
            inArray(drugSections.drugId, drugIds),
            inArray(drugSections.sectionType, ["ind", "summary", "src"]),
          ),
        )
        .orderBy(asc(drugSections.drugId), asc(drugSections.rowSort));

      const sourceRowsByDrug = new Map<number, SourceReviewRowLike[]>();
      for (const row of sectionRows) {
        if (row.drugId == null || !row.rowVal) continue;
        if (row.sectionType === "src") {
          sourceRowsByDrug.set(row.drugId, [...(sourceRowsByDrug.get(row.drugId) ?? []), row]);
          continue;
        }
        const stripped = row.rowVal
          .replace(/\*\*(.*?)\*\*/g, "$1")
          .replace(/!!(.*?)!!/g, "$1")
          .trim();
        if (!stripped) continue;

        if (row.sectionType === "ind") {
          if (!indicationsMap.has(row.drugId)) indicationsMap.set(row.drugId, []);
          const list = indicationsMap.get(row.drugId)!;
          if (list.length < 3) list.push(stripped);
        } else if (row.sectionType === "summary" && !summaryMap.has(row.drugId)) {
          summaryMap.set(row.drugId, stripped);
        }
      }
      sourceReviewMap = new Map(drugIds.map((drugId) => [drugId, sourceReviewFromRows(sourceRowsByDrug.get(drugId) ?? [])]));
    }

    const categoryMap = new Map<string, typeof index>();
    for (const drug of index) {
      if (!categoryMap.has(drug.category)) categoryMap.set(drug.category, []);
      categoryMap.get(drug.category)!.push(drug);
    }

    const result = Array.from(categoryMap.entries()).map(([category, drugs]) => ({
      category,
      drugs: drugs.map((d) => ({
        ...d,
        indications: indicationsMap.get(d.id) ?? [],
        summary: summaryMap.get(d.id) ?? null,
        sourceReview: sourceReviewMap.get(d.id),
      })),
    }));

    res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
    res.set("Surrogate-Key", "drug-list");
    res.set("Cache-Tag", "drug-list");
    res.json(result);
  } catch (err) {
    req.log.error(err, "Failed to fetch drug categories");
    if (!res.headersSent) res.status(500).json({ error: "Failed to fetch drug categories" });
  }
});

router.get("/drugs/:id", async (req, res) => {
  const idParam = req.params.id;
  const numericId = parseNumericIdParam(idParam);

  try {
    let drug;
    if (numericId !== null) {
      [drug] = await db.select().from(drugs).where(eq(drugs.id, numericId));
    } else {
      [drug] = await db.select().from(drugs).where(eq(drugs.slug, idParam));
    }

    if (!drug) {
      res.status(404).json({ error: "Drug not found" });
      return;
    }

    const [stats, sectionRows, quick] = await Promise.all([
      db
        .select()
        .from(drugStats)
        .where(eq(drugStats.drugId, drug.id))
        .orderBy(asc(drugStats.sortOrder)),
      db
        .select()
        .from(drugSections)
        .where(eq(drugSections.drugId, drug.id))
        .orderBy(asc(drugSections.sectionSort), asc(drugSections.rowSort)),
      db
        .select()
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
        rows: { key: string; val: string; tags: string[]; patient: Record<string, unknown> | null; sort: number }[];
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
      sectionsMap.get(key)!.rows.push({
        key: row.rowKey,
        val: row.rowVal,
        tags: row.rowTags,
        patient: row.rowPatient ?? null,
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
          .map(({ key, val, tags, patient }) => ({ key, val, tags, ...(patient ? { patient } : {}) })),
      }));

    const surrogateKey = `drug-${drug.id} drug-list`;
    res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
    res.set("Surrogate-Key", surrogateKey);
    res.set("Cache-Tag", surrogateKey);
    res.json({
      ...drug,
      sourceReview: sourceReviewFromRows(sectionRows.filter((row) => row.sectionType === "src")),
      stats: stats.map(({ label, value, cls, flag }) => ({ label, value, cls, flag })),
      sections,
      quick: quick.length > 0 ? quick.map(({ label, value }) => ({ label, value })) : null,
    });
  } catch (err) {
    req.log.error(err, "Failed to fetch drug by id");
    if (!res.headersSent) res.status(500).json({ error: "Failed to fetch drug" });
  }
});

// requireApiKey applied to all write endpoints: POST, PUT, DELETE
router.post("/drugs", requireApiKey, async (req, res) => {
  const parsed = drugCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Validation failed", fields: z.flattenError(parsed.error).fieldErrors });
    return;
  }
  const body = parsed.data;

  const slug = slugify(body.name);

  try {
    let drug: typeof drugs.$inferSelect | undefined;

    for (let attempt = 0; attempt < SLUG_WRITE_ATTEMPTS; attempt++) {
      const candidateSlug = attempt === 0 ? slug : slugWithSuffix(slug);
      try {
        // Atomic: slug write + all child inserts commit together or not at all.
        drug = await db.transaction(async (tx) => {
          const [conflict] = await tx.select({ id: drugs.id }).from(drugs).where(eq(drugs.slug, candidateSlug));
          const finalSlug = conflict ? slugWithSuffix(slug) : candidateSlug;

          const [inserted] = await tx
            .insert(drugs)
            .values({
              slug: finalSlug,
              name: body.name,
              class: body.class,
              subclass: body.subclass,
              category: body.category,
              accent: body.accent,
              tag: body.tag,
              schedule: body.schedule,
            })
            .returning();

          if (body.stats && body.stats.length > 0) {
            await tx.insert(drugStats).values(
              body.stats.map((s, i) => ({
                drugId: inserted.id,
                label: s.label,
                value: s.value,
                cls: s.cls || "",
                flag: s.flag || "",
                sortOrder: i,
              })),
            );
          }

          if (body.sections && body.sections.length > 0) {
            const rowInserts: typeof drugSections.$inferInsert[] = [];
            body.sections.forEach((sec, secIdx) => {
              if (!sec.rows || sec.rows.length === 0) return;
              sec.rows.forEach((row, rowIdx) => {
                rowInserts.push({
                  drugId: inserted.id,
                  sectionTitle: sec.title,
                  sectionType: sec.type,
                  sectionSort: secIdx,
                  rowKey: row.key,
                  rowVal: row.val,
                  rowTags: row.tags || [],
                  rowPatient: row.patient ?? null,
                  rowSort: rowIdx,
                });
              });
            });
            if (rowInserts.length > 0) {
              await tx.insert(drugSections).values(rowInserts);
            }
          }

          if (body.quick && body.quick.length > 0) {
            await tx.insert(drugQuick).values(
              body.quick.map((q, i) => ({
                drugId: inserted.id,
                label: q.label,
                value: q.value,
                sortOrder: i,
              })),
            );
          }

          return inserted;
        });
        break;
      } catch (err) {
        if (isUniqueViolation(err) && attempt < SLUG_WRITE_ATTEMPTS - 1) continue;
        throw err;
      }
    }

    if (!drug) throw new Error("Failed to create drug after slug retry attempts");

    res.status(201).json({ id: drug.id, slug: drug.slug, name: drug.name });
  } catch (err) {
    req.log.error(err, "Failed to create drug");
    if (!res.headersSent) res.status(500).json({ error: "Failed to create drug" });
  }
});

router.put("/drugs/:id", requireApiKey, async (req, res) => {
  const idParam = req.params.id as string;
  const numericId = parseNumericIdParam(idParam);

  if (numericId === null) {
    res.status(400).json({ error: "Drug id must be a numeric value" });
    return;
  }

  const parsed = drugUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Validation failed", fields: z.flattenError(parsed.error).fieldErrors });
    return;
  }
  const body = parsed.data;

  try {
    const [existing] = await db.select({ id: drugs.id }).from(drugs).where(eq(drugs.id, numericId));
    if (!existing) {
      res.status(404).json({ error: "Drug not found" });
      return;
    }

    const baseUpdates: Partial<typeof drugs.$inferInsert> = {};
    if (body.name !== undefined) baseUpdates.name = body.name;
    if (body.class !== undefined) baseUpdates.class = body.class;
    if (body.subclass !== undefined) baseUpdates.subclass = body.subclass;
    if (body.category !== undefined) baseUpdates.category = body.category;
    if (body.accent !== undefined) baseUpdates.accent = body.accent;
    if (body.tag !== undefined) baseUpdates.tag = body.tag;
    if (body.schedule !== undefined) baseUpdates.schedule = body.schedule;

    let updated: typeof drugs.$inferSelect | undefined;
    for (let attempt = 0; attempt < SLUG_WRITE_ATTEMPTS; attempt++) {
      try {
        // Atomic: top-level field updates + stats/sections/quick delete-and-reinsert
        // all run in one transaction. Any failure rolls back the entire operation.
        updated = await db.transaction(async (tx) => {
          const updates = { ...baseUpdates };
          if (body.name !== undefined) {
            const newSlug = slugify(body.name);
            const candidateSlug = attempt === 0 ? newSlug : slugWithSuffix(newSlug);
            const [conflict] = await tx
              .select({ id: drugs.id })
              .from(drugs)
              .where(eq(drugs.slug, candidateSlug));
            updates.slug = conflict && conflict.id !== numericId ? slugWithSuffix(newSlug) : candidateSlug;
          }

          if (Object.keys(updates).length > 0) {
            await tx.update(drugs).set(updates).where(eq(drugs.id, numericId));
          }

      if (body.stats !== undefined) {
        await tx.delete(drugStats).where(eq(drugStats.drugId, numericId));
        if (body.stats.length > 0) {
          await tx.insert(drugStats).values(
            body.stats.map((s, i) => ({
              drugId: numericId,
              label: s.label,
              value: s.value,
              cls: s.cls || "",
              flag: s.flag || "",
              sortOrder: i,
            })),
          );
        }
      }

      if (body.sections !== undefined) {
        await tx.delete(drugSections).where(eq(drugSections.drugId, numericId));
        const rowInserts: typeof drugSections.$inferInsert[] = [];
        body.sections.forEach((sec, secIdx) => {
          if (!sec.rows || sec.rows.length === 0) return;
          sec.rows.forEach((row, rowIdx) => {
            rowInserts.push({
              drugId: numericId,
              sectionTitle: sec.title,
              sectionType: sec.type,
              sectionSort: secIdx,
              rowKey: row.key,
              rowVal: row.val,
              rowTags: row.tags || [],
              rowPatient: row.patient ?? null,
              rowSort: rowIdx,
            });
          });
        });
        if (rowInserts.length > 0) {
          await tx.insert(drugSections).values(rowInserts);
        }
      }

      if (body.quick !== undefined) {
        await tx.delete(drugQuick).where(eq(drugQuick.drugId, numericId));
        if (body.quick.length > 0) {
          await tx.insert(drugQuick).values(
            body.quick.map((q, i) => ({
              drugId: numericId,
              label: q.label,
              value: q.value,
              sortOrder: i,
            })),
          );
        }
      }

          const [row] = await tx.select().from(drugs).where(eq(drugs.id, numericId));
          return row;
        });
        break;
      } catch (err) {
        if (isUniqueViolation(err) && attempt < SLUG_WRITE_ATTEMPTS - 1) continue;
        throw err;
      }
    }

    if (!updated) {
      res.status(404).json({ error: "Drug not found" });
      return;
    }

    const surrogateKey = `drug-${numericId} drug-list`;
    res.set("Surrogate-Key", surrogateKey);
    res.set("Cache-Tag", surrogateKey);
    res.set("Surrogate-Control", "no-store");
    res.json({ id: updated.id, slug: updated.slug, name: updated.name });
  } catch (err) {
    req.log.error(err, "Failed to update drug");
    if (!res.headersSent) res.status(500).json({ error: "Failed to update drug" });
  }
});

router.delete("/drugs/:id", requireApiKey, async (req, res) => {
  const idParam = req.params.id as string;
  const numericId = parseNumericIdParam(idParam);

  if (numericId === null) {
    res.status(400).json({ error: "Drug id must be a numeric value" });
    return;
  }

  try {
    const [existing] = await db.select({ id: drugs.id }).from(drugs).where(eq(drugs.id, numericId));
    if (!existing) {
      res.status(404).json({ error: "Drug not found" });
      return;
    }

    await db.delete(drugs).where(eq(drugs.id, numericId));
    const surrogateKey = `drug-${numericId} drug-list`;
    res.set("Surrogate-Key", surrogateKey);
    res.set("Cache-Tag", surrogateKey);
    res.set("Surrogate-Control", "no-store");
    res.status(204).send();
  } catch (err) {
    req.log.error(err, "Failed to delete drug");
    if (!res.headersSent) res.status(500).json({ error: "Failed to delete drug" });
  }
});

export default router;
