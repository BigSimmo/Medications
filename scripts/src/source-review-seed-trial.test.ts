import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { validateProposedEditsWithSources } from "./source-review-policy.js";
import {
  listCuratedSourceReviewAppraiserSlugs,
} from "./source-review-appraiser-registry.js";
import { buildEvidenceForTrial } from "./source-review-seed-trial.js";

const snapshotPath = path.resolve(import.meta.dirname, "drugs-snapshot.json");

function snapshotWithStaleTrialRows(): unknown[] {
  const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as Array<{
    slug: string;
    sections: Array<{ type: string; rows: Array<{ key: string; val: string }> }>;
  }>;

  for (const slug of ["naltrexone", "bupropion-sr", "methadone"]) {
    const drug = snapshot.find((entry) => entry.slug === slug);
    const row = drug?.sections.find((section) => section.type === "summary")?.rows.find((item) => item.key === "Overview");
    if (!row) throw new Error(`Missing editable overview row for ${slug}`);
    row.val = "OUTDATED TRIAL FIXTURE TEXT";
  }

  return snapshot;
}

describe("source review trial seeding", () => {
  it("exposes the curated appraiser registry used by trial and batch commands", () => {
    const slugs = listCuratedSourceReviewAppraiserSlugs();
    expect(slugs).toEqual([...slugs].sort());
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual(expect.arrayContaining([
      "acamprosate",
      "buprenorphine-naloxone",
      "buprenorphine-sl-depot",
      "bupropion-sr",
      "citalopram",
      "disulfiram",
      "duloxetine",
      "escitalopram",
      "methadone",
      "mirtazapine",
      "naltrexone",
      "nicotine-gum",
      "nicotine-inhalator",
      "nicotine-lozenge",
      "nicotine-mouth-spray",
      "nicotine-patch",
      "sertraline",
      "varenicline",
      "venlafaxine-xr",
      "vortioxetine",
    ]));
  });

  it("builds curated evidence for the three-drug content trial", () => {
    const snapshot = snapshotWithStaleTrialRows() as Parameters<typeof buildEvidenceForTrial>[2];
    const evidence = buildEvidenceForTrial(["naltrexone", "bupropion-sr", "methadone"], "2026-05-10", snapshot);
    const sourceSlugs = new Set(evidence.sources.map((source) => source.drugSlug));
    const editSlugs = new Set(evidence.proposedEdits.map((edit) => edit.slug));

    expect(sourceSlugs).toEqual(new Set(["naltrexone", "bupropion-sr", "methadone"]));
    expect(editSlugs).toEqual(new Set(["naltrexone", "bupropion-sr", "methadone"]));
    expect(evidence.proposedEdits.length).toBeGreaterThan(0);
    expect(validateProposedEditsWithSources(evidence.proposedEdits, evidence.sources)).toEqual([]);
  });

  it("does not use search-only source records for clinical edits", () => {
    const evidence = buildEvidenceForTrial(["naltrexone", "bupropion-sr", "methadone"], "2026-05-10");
    const sourcesById = new Map(evidence.sources.map((source) => [source.sourceId, source]));

    for (const edit of evidence.proposedEdits) {
      for (const sourceId of edit.sourceIds) {
        const source = sourcesById.get(sourceId);
        expect(source, `${edit.slug} ${edit.location} source ${sourceId}`).toBeDefined();
        expect(source?.limitations.join(" ")).not.toContain("Search URL only");
      }
    }
  });

  it("rejects slugs without a curated manual appraisal", () => {
    expect(() => buildEvidenceForTrial(["unknown-drug"], "2026-05-10")).toThrow(
      /Could not find unknown-drug|no curated appraisal/,
    );
  });
});
