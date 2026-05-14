import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateProposedEditsWithSources } from "./source-review-policy.js";
import {
  BATCH_GROUP_ORDER,
  buildEvidenceForBatch,
  resolveBatch,
} from "./source-review-seed-batch.js";
import {
  SOURCE_REVIEW_APPRAISERS,
  type SourceReviewAppraiser,
} from "./source-review-appraiser-registry.js";

interface SnapshotDrug {
  slug: string;
  name: string;
  category?: string;
}

const snapshotPath = path.resolve(import.meta.dirname, "drugs-snapshot.json");
const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as SnapshotDrug[];

function snapshotWithStaleCuratedRows(): SnapshotDrug[] {
  const fixture = JSON.parse(readFileSync(snapshotPath, "utf8")) as Array<SnapshotDrug & {
    sections?: Array<{ type: string; rows: Array<{ key: string; val: string }> }>;
  }>;

  for (const slug of ["naltrexone", "bupropion-sr", "methadone"]) {
    const drug = fixture.find((entry) => entry.slug === slug);
    const row = drug?.sections?.find((section) => section.type === "summary")?.rows.find((item) => item.key === "Overview");
    if (!row) throw new Error(`Missing editable overview row for ${slug}`);
    row.val = "OUTDATED BATCH APPRAISAL FIXTURE TEXT";
  }

  return fixture;
}

describe("source review batch seeding", () => {
  it("defines the permanent phased medication-review groups", () => {
    expect(BATCH_GROUP_ORDER).toEqual([
      "addiction",
      "antidepressants",
      "antipsychotics-lai",
      "mood-stabilisers-anticonvulsants",
      "adhd-stimulants",
      "sedatives-acute-calming",
      "high-risk-general",
      "remaining-general",
    ]);
  });

  it("maps every snapshot drug into exactly one phased review group", () => {
    const grouped = BATCH_GROUP_ORDER.flatMap((group) =>
      resolveBatch(group, snapshot).slugs.map((slug) => ({ group, slug })),
    );
    const bySlug = new Map<string, string[]>();

    for (const item of grouped) {
      bySlug.set(item.slug, [...(bySlug.get(item.slug) ?? []), item.group]);
    }

    const duplicateAssignments = [...bySlug.entries()].filter(([, groups]) => groups.length > 1);
    const missingAssignments = snapshot.filter((drug) => !bySlug.has(drug.slug)).map((drug) => drug.slug);

    expect(duplicateAssignments).toEqual([]);
    expect(missingAssignments).toEqual([]);
    expect(bySlug.size).toBe(snapshot.length);
  });

  it("keeps the Addiction Medicine batch explicit and source evidence valid", () => {
    const { batch, evidenceFile, mode } = buildEvidenceForBatch("addiction", "2026-05-10", { mode: "sources" });

    expect(mode).toBe("sources");
    expect(batch.slugs).toEqual([
      "acamprosate",
      "buprenorphine-sl-depot",
      "buprenorphine-naloxone",
      "bupropion-sr",
      "disulfiram",
      "methadone",
      "naltrexone",
      "nicotine-gum",
      "nicotine-inhalator",
      "nicotine-lozenge",
      "nicotine-mouth-spray",
      "nicotine-patch",
      "nicotine-sublingual-tablet",
      "varenicline",
    ]);
    expect(evidenceFile.sources.length).toBeGreaterThan(batch.slugs.length);
    expect(new Set(evidenceFile.sources.map((source) => source.drugSlug))).toEqual(new Set(batch.slugs));
    expect(
      evidenceFile.proposedEdits.every((edit) => edit.sourceIds.every((sourceId) => evidenceFile.sources.some((source) => source.sourceId === sourceId))),
    ).toBe(true);
  });

  it("runs appraise mode through the curated before/after edit path", () => {
    const {
      batch,
      evidenceFile,
      mode,
      sourceSeededSlugs,
      appraisedSlugs,
      alreadyCurrentSlugs,
      unappraisedSlugs,
      sourceReadyPendingAppraiserSlugs,
      blockedSourceGapSlugs,
      sourceGapScaffoldedSlugs,
      editedSlugs,
    } = buildEvidenceForBatch(
      "addiction",
      "2026-05-10",
      { mode: "appraise", slugs: ["naltrexone", "bupropion-sr", "methadone"] },
      snapshotWithStaleCuratedRows(),
    );
    const sourcesById = new Map(evidenceFile.sources.map((source) => [source.sourceId, source]));

    expect(mode).toBe("appraise");
    expect(batch.slugs).toEqual(["naltrexone", "bupropion-sr", "methadone"]);
    expect(sourceSeededSlugs).toEqual(["naltrexone", "bupropion-sr", "methadone"]);
    expect(appraisedSlugs).toEqual(["naltrexone", "bupropion-sr", "methadone"]);
    expect(alreadyCurrentSlugs).toEqual([]);
    expect(unappraisedSlugs).toEqual([]);
    expect(sourceReadyPendingAppraiserSlugs).toEqual([]);
    expect(blockedSourceGapSlugs).toEqual([]);
    expect(sourceGapScaffoldedSlugs).toEqual([]);
    expect(editedSlugs).toEqual(["naltrexone", "bupropion-sr", "methadone"]);
    expect(evidenceFile.proposedEdits.length).toBeGreaterThan(0);
    expect(validateProposedEditsWithSources(evidenceFile.proposedEdits, evidenceFile.sources)).toEqual([]);

    for (const edit of evidenceFile.proposedEdits) {
      for (const sourceId of edit.sourceIds) {
        const source = sourcesById.get(sourceId);
        expect(source, `${edit.slug} ${edit.location} source ${sourceId}`).toBeDefined();
        expect(source?.limitations.join(" ")).not.toContain("Search URL only");
      }
    }
  });

  it("separates source-seeded, appraised, already-current, unappraised, and source-gap batch status", () => {
    const result = buildEvidenceForBatch("addiction", "2026-05-10", { mode: "appraise" });

    expect(result.sourceSeededSlugs).toEqual(result.batch.slugs);
    expect(result.appraisedSlugs).toEqual([
      "acamprosate",
      "buprenorphine-sl-depot",
      "buprenorphine-naloxone",
      "bupropion-sr",
      "disulfiram",
      "methadone",
      "naltrexone",
      "nicotine-gum",
      "nicotine-inhalator",
      "nicotine-lozenge",
      "nicotine-mouth-spray",
      "nicotine-patch",
      "nicotine-sublingual-tablet",
      "varenicline",
    ]);
    expect(result.alreadyCurrentSlugs).toEqual(expect.arrayContaining(["bupropion-sr", "methadone", "naltrexone"]));
    expect(result.unappraisedSlugs).not.toContain("buprenorphine-sl-depot");
    expect(result.blockedSourceGapSlugs).not.toContain("buprenorphine-sl-depot");
    expect(result.needsSourcePackSlugs).toEqual([]);
    expect(result.unappraisedSlugs).not.toContain("acamprosate");
    expect(result.unappraisedSlugs).not.toContain("varenicline");
    expect(result.unappraisedSlugs).toEqual([]);
    expect(result.blockedSourceGapSlugs).not.toContain("nicotine-sublingual-tablet");
    expect(result.blockedAppraiserErrorSlugs).toEqual([]);
    expect(
      result.editedSlugs.includes("varenicline") || result.alreadyCurrentSlugs.includes("varenicline"),
    ).toBe(true);
    expect(
      result.editedSlugs.includes("acamprosate") || result.alreadyCurrentSlugs.includes("acamprosate"),
    ).toBe(true);
  });

  it("reports source-gap scaffolds without registering fake appraisers", () => {
    const sedativeResult = buildEvidenceForBatch(
      "sedatives-acute-calming",
      "2026-05-10",
      { mode: "appraise", slugs: ["alimemazine", "levomepromazine"] },
    );
    const highRiskResult = buildEvidenceForBatch(
      "high-risk-general",
      "2026-05-10",
      { mode: "appraise", slugs: ["edoxaban"] },
    );

    expect(sedativeResult.appraisedSlugs).toEqual([]);
    expect(sedativeResult.unappraisedSlugs).toEqual([]);
    expect(sedativeResult.blockedSourceGapSlugs).toEqual([]);
    expect(sedativeResult.sourceGapScaffoldedSlugs).toEqual(["alimemazine", "levomepromazine"]);
    expect(sedativeResult.evidenceFile.proposedEdits).toEqual([]);
    expect(sedativeResult.evidenceFile.sources.every((source) => !SOURCE_REVIEW_APPRAISERS[source.drugSlug ?? ""])).toBe(true);

    expect(highRiskResult.appraisedSlugs).toEqual([]);
    expect(highRiskResult.unappraisedSlugs).toEqual([]);
    expect(highRiskResult.blockedSourceGapSlugs).toEqual([]);
    expect(highRiskResult.sourceGapScaffoldedSlugs).toEqual(["edoxaban"]);
    expect(highRiskResult.evidenceFile.proposedEdits).toEqual([]);
  });

  it("isolates one appraiser failure without stopping the rest of the batch", () => {
    const throwingAppraiser: SourceReviewAppraiser = () => {
      throw new Error("forced appraiser failure");
    };
    const result = buildEvidenceForBatch(
      "addiction",
      "2026-05-10",
      {
        mode: "appraise",
        slugs: ["naltrexone", "bupropion-sr"],
        appraisers: {
          ...SOURCE_REVIEW_APPRAISERS,
          naltrexone: throwingAppraiser,
        },
      },
      snapshotWithStaleCuratedRows(),
    );

    expect(result.appraisedSlugs).toEqual(["bupropion-sr"]);
    expect(result.blockedAppraiserErrorSlugs).toEqual(["naltrexone"]);
    expect(result.appraiserErrors).toEqual([{ slug: "naltrexone", message: "forced appraiser failure" }]);
    expect(result.editedSlugs).toEqual(["bupropion-sr"]);
    expect(result.evidenceFile.proposedEdits.every((edit) => edit.slug !== "naltrexone")).toBe(true);
  });

  it("creates triage-only default source packs for groups without curated source evidence", () => {
    const { batch, evidenceFile, mode } = buildEvidenceForBatch("antidepressants", "2026-05-10", { mode: "sources" });

    expect(mode).toBe("sources");
    expect(batch.slugs.length).toBeGreaterThan(0);
    expect(evidenceFile.sources.every((source) => source.supports.length === 1)).toBe(true);
    expect(evidenceFile.sources.every((source) => source.limitations.some((note) => note.includes("Search URL only")))).toBe(true);
  });
});
