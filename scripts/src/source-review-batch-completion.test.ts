import { describe, expect, it } from "vitest";
import { buildAppraiserCoverageReport } from "./source-review-coverage.js";
import { getBatchCompletionBlockingRecords } from "./source-review-complete-batch.js";
import { buildEvidenceForBatch } from "./source-review-seed-batch.js";
import { buildSourceRecheckSummary } from "./source-review-source-recheck.js";

describe("source review batch completion", () => {
  it("treats implemented appraisers and explicit source-gap scaffolds as operationally complete", () => {
    const sedatives = buildAppraiserCoverageReport("2026-05-10", {
      group: "sedatives-acute-calming",
      now: "2026-05-10",
    });
    const highRisk = buildAppraiserCoverageReport("2026-05-10", {
      group: "high-risk-general",
      now: "2026-05-10",
    });

    expect(sedatives.records.filter((record) => record.status === "source-gap-scaffolded").map((record) => record.slug)).toEqual([
      "alimemazine",
      "levomepromazine",
    ]);
    expect(highRisk.records.filter((record) => record.status === "source-gap-scaffolded").map((record) => record.slug)).toEqual([
      "edoxaban",
    ]);
    expect(getBatchCompletionBlockingRecords(sedatives.records)).toEqual([]);
    expect(getBatchCompletionBlockingRecords(highRisk.records)).toEqual([]);
  });

  it("uses the same appraise evidence path as seed-batch for completion runs", () => {
    const result = buildEvidenceForBatch("high-risk-general", "2026-05-10", {
      mode: "appraise",
      slugs: ["edoxaban"],
    });

    expect(result.appraisedSlugs).toEqual([]);
    expect(result.sourceGapScaffoldedSlugs).toEqual(["edoxaban"]);
    expect(result.evidenceFile.proposedEdits).toEqual([]);
  });

  it("summarises source-gap scaffolds in source recheck without requiring URL checks in the normal edit loop", async () => {
    const summary = await buildSourceRecheckSummary("high-risk-general", "2026-05-10", false);

    expect(summary.urlChecks).toBe("skipped");
    expect(summary.sourceGapScaffolds.map((record) => record.slug)).toContain("edoxaban");
    expect(summary.blockers).toEqual([]);
  });
});
