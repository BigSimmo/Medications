import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  APPRAISER_COVERAGE_STATUSES,
  appraiserCoverageOutputPaths,
  nextRequiredSources,
  buildAppraiserCoverageReport,
  renderAppraiserCoverageMarkdown,
} from "./source-review-coverage.js";
import { SOURCE_REVIEW_APPRAISERS } from "./source-review-appraiser-registry.js";
import { SOURCE_GAP_SCAFFOLDS } from "./source-review-source-gap-scaffolds.js";
import type { PublicSourceType, SourceEvidence } from "./source-review-policy.js";

interface SnapshotDrug {
  slug: string;
  name: string;
  category?: string;
}

const snapshotPath = path.resolve(import.meta.dirname, "drugs-snapshot.json");
const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as SnapshotDrug[];
const COVERAGE_REPORT_TIMEOUT_MS = Number(process.env.SOURCE_REVIEW_COVERAGE_TEST_TIMEOUT_MS ?? 30_000);

describe("source review appraiser coverage", () => {
  it("registers every snapshot drug exactly once across long-term batches", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { now: "2026-05-10" }, snapshot);
    const slugs = report.records.map((record) => record.slug);

    expect(report.totalDrugs).toBe(snapshot.length);
    expect(new Set(slugs).size).toBe(snapshot.length);
    expect(new Set(slugs)).toEqual(new Set(snapshot.map((drug) => drug.slug)));
  }, COVERAGE_REPORT_TIMEOUT_MS);

  it("uses only known coverage statuses and maps implemented status to real appraisers", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { now: "2026-05-10" }, snapshot);
    const statusSet = new Set(APPRAISER_COVERAGE_STATUSES);

    for (const record of report.records) {
      expect(statusSet.has(record.status)).toBe(true);
      if (record.status === "implemented" || record.status === "implemented-with-source-gap") {
        expect(SOURCE_REVIEW_APPRAISERS[record.slug], record.slug).toBeDefined();
      } else {
        expect(SOURCE_REVIEW_APPRAISERS[record.slug], `${record.slug} should not have a hidden appraiser`).toBeUndefined();
      }
    }
  });

  it("keeps pending and source-gap drugs from being treated as implemented", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { group: "addiction", now: "2026-05-10" }, snapshot);

    expect(report.records.filter((record) => record.status === "implemented").map((record) => record.slug)).toEqual([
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
    expect(report.records.find((record) => record.slug === "buprenorphine-naloxone")?.nextRequiredSources).toEqual([]);
    expect(report.records.find((record) => record.slug === "nicotine-sublingual-tablet")?.status).toBe("implemented");
  });

  it("warns when generated source metadata is older than the stale-source threshold", () => {
    const report = buildAppraiserCoverageReport("2025-01-01", { group: "addiction", now: "2026-05-10" }, snapshot);

    expect(report.records.some((record) => record.staleSourceCount > 0)).toBe(true);
  });

  it("keeps global coverage output at the legacy root report path", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { now: "2026-05-10" }, snapshot);
    const paths = appraiserCoverageOutputPaths(report);
    const markdown = renderAppraiserCoverageMarkdown(report);

    expect(report.scope.kind).toBe("global");
    expect(paths.json.replace(/\\/g, "/")).toMatch(/\/reports\/appraiser-coverage\.json$/);
    expect(paths.markdown.replace(/\\/g, "/")).toMatch(/\/reports\/appraiser-coverage\.md$/);
    expect(markdown).toContain("Scope: Global scope: all registered appraiser batches");
    expect(markdown).toContain("global appraiser coverage ledger");
  }, COVERAGE_REPORT_TIMEOUT_MS);

  it("writes scoped group coverage under a scoped report folder", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { group: "addiction", now: "2026-05-10" }, snapshot);
    const paths = appraiserCoverageOutputPaths(report);
    const markdown = renderAppraiserCoverageMarkdown(report);

    expect(report.scope).toEqual({ kind: "batch", label: "Batch scope: addiction", group: "addiction" });
    expect(paths.json.replace(/\\/g, "/")).toMatch(/\/reports\/appraiser-coverage\/addiction\.json$/);
    expect(paths.markdown.replace(/\\/g, "/")).toMatch(/\/reports\/appraiser-coverage\/addiction\.md$/);
    expect(markdown).toContain("This is a scoped batch coverage report.");
    expect(markdown).toContain("does not replace the global `reports/appraiser-coverage.md` ledger");
  });

  it("keeps source-gap scaffolds separate from real appraisers", () => {
    const report = buildAppraiserCoverageReport("2026-05-10", { now: "2026-05-10" }, snapshot);
    const scaffolded = report.records.filter((record) => record.status === "source-gap-scaffolded");

    expect(scaffolded.map((record) => record.slug).sort()).toEqual(Object.keys(SOURCE_GAP_SCAFFOLDS).sort());
    for (const record of scaffolded) {
      expect(SOURCE_REVIEW_APPRAISERS[record.slug], `${record.slug} must not be a hidden appraiser`).toBeUndefined();
      expect(record.blocker).toBeTruthy();
      expect(record.nextRequiredSources.length).toBeGreaterThan(0);
    }
  }, COVERAGE_REPORT_TIMEOUT_MS);

  it("throws when required sources are represented by search-only records only", () => {
    const searchOnlySource: SourceEvidence = {
      sourceId: "search-only-template-source",
      sourceType: "tga-pi" as PublicSourceType,
      title: "Source placeholder",
      url: "https://example.com/placeholder",
      checkedAt: "2026-01-01",
      lookupTerm: "placeholder source",
      limitations: ["Search URL only. Exact source details required before edits."],
      supports: [],
    };

    expect(() => nextRequiredSources(["tga-pi"], [searchOnlySource])).toThrowError(
      "Only search-only discovery records recorded; replace them with exact public Australian sources before proceeding.",
    );
  });

  it("does not throw when exact sources are present", () => {
    const exactSource: SourceEvidence = {
      sourceId: "exact-template-source",
      sourceType: "tga-pi" as PublicSourceType,
      title: "TGA PI",
      url: "https://www.tga.gov.au/medicines",
      checkedAt: "2026-01-01",
      lookupTerm: "medicine",
      limitations: ["Australian PI source with full evidence"],
      supports: ["slug:example-drug", "reviewed-source claim"],
    };

    expect(nextRequiredSources([], [exactSource])).toEqual([]);
    expect(nextRequiredSources(["tga-pi"], [exactSource])).toEqual(["Record an exact Australian PI or CMI source with claim-reviewed supports."]);
  });
});
