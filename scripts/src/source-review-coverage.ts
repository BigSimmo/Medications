import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_SNAPSHOT_PATH, ROOT, readSnapshotFile } from "./content-workflow-files.js";
import { SOURCE_REVIEW_APPRAISERS } from "./source-review-appraiser-registry.js";
import { getSourceGapScaffold, hasSourceGapScaffold } from "./source-review-source-gap-scaffolds.js";
import { BATCH_GROUP_ORDER, buildSources, resolveBatch } from "./source-review-seed-batch.js";
import type { SourceReviewAppraiser } from "./source-review-appraiser-types.js";
import type { PublicSourceType, SourceEvidence } from "./source-review-policy.js";

const SNAPSHOT_PATH = DEFAULT_SNAPSHOT_PATH;
const REPORTS_DIR = path.resolve(ROOT, "reports");
const GLOBAL_COVERAGE_JSON_PATH = path.resolve(REPORTS_DIR, "appraiser-coverage.json");
const GLOBAL_COVERAGE_MD_PATH = path.resolve(REPORTS_DIR, "appraiser-coverage.md");
const SCOPED_COVERAGE_DIR = path.resolve(REPORTS_DIR, "appraiser-coverage");
const SOURCE_STALE_DAYS = 180;

export const APPRAISER_COVERAGE_STATUSES = [
  "needs-source-pack",
  "blocked-source-gap",
  "source-ready-pending-appraiser",
  "implemented",
  "implemented-with-source-gap",
  "source-gap-scaffolded",
  "edited",
  "already-current",
  "blocked-appraiser-error",
] as const;

export type AppraiserCoverageStatus = (typeof APPRAISER_COVERAGE_STATUSES)[number];

interface SnapshotDrug {
  slug: string;
  name: string;
  category?: string;
  schedule?: string;
  sections?: Array<{ type: string; rows: Array<{ key: string; val: string }> }>;
  stats?: Array<{ label: string; value: string }>;
  quick?: Array<{ label: string; value: string }> | null;
}

export interface AppraiserCoverageRecord {
  slug: string;
  name: string;
  category: string;
  batch: string;
  status: AppraiserCoverageStatus;
  implemented: boolean;
  requiredSourceTypes: PublicSourceType[];
  sourceCount: number;
  exactSourceCount: number;
  searchOnlySourceCount: number;
  staleSourceCount: number;
  sourceReadiness: "none" | "search-only" | "missing-required-sources" | "needs-claim-review" | "claim-reviewed";
  missingSourceTypes: PublicSourceType[];
  nextRequiredSources: string[];
  blocker?: string;
}

export interface AppraiserCoverageReport {
  generatedAt: string;
  checkedAt: string;
  staleAfterDays: number;
  scope: {
    kind: "global" | "batch";
    label: string;
    group?: string;
  };
  totalDrugs: number;
  batchFilter?: string;
  statusCounts: Record<AppraiserCoverageStatus, number>;
  batchCounts: Record<string, number>;
  records: AppraiserCoverageRecord[];
}

export interface AppraiserCoverageOutputPaths {
  json: string;
  markdown: string;
}

function argValue(name: string, fallback = ""): string {
  const args = process.argv.slice(2);
  const prefix = `${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")) return args[index + 1];
  return fallback;
}

function readSnapshot(): SnapshotDrug[] {
  return readSnapshotFile<SnapshotDrug[]>(SNAPSHOT_PATH);
}

function safeScopedReportStem(value: string): string {
  const stem = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!stem) throw new Error(`Invalid coverage scope "${value}".`);
  return stem;
}

export function appraiserCoverageOutputPaths(report: Pick<AppraiserCoverageReport, "batchFilter" | "scope">): AppraiserCoverageOutputPaths {
  const group = report.batchFilter ?? report.scope.group;
  if (!group) {
    return {
      json: GLOBAL_COVERAGE_JSON_PATH,
      markdown: GLOBAL_COVERAGE_MD_PATH,
    };
  }
  const stem = safeScopedReportStem(group);
  return {
    json: path.resolve(SCOPED_COVERAGE_DIR, `${stem}.json`),
    markdown: path.resolve(SCOPED_COVERAGE_DIR, `${stem}.md`),
  };
}

function sourceIsSearchOnly(source: SourceEvidence): boolean {
  return source.limitations.some((note) => note.includes("Search URL only"));
}

function sourceSupportsPbsApplicability(source: SourceEvidence): boolean {
  if (source.sourceType !== "pbs" || sourceIsSearchOnly(source)) return false;
  return source.supports.some((claim) =>
    /\b(pbs-item|pbs-restriction|pbs-not-listed-checked|PBS-listed|PBS\s+.*item|Authority Required|S100 HSD|General Schedule)\b/i.test(claim),
  );
}

function daysBetween(start: string, end: string): number {
  const startTime = Date.parse(start);
  const endTime = Date.parse(end);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) return 0;
  return Math.floor((endTime - startTime) / 86_400_000);
}

function hasSourceType(sources: SourceEvidence[], sourceType: PublicSourceType): boolean {
  if (sourceType === "tga-pi") {
    return sources.some((source) => (source.sourceType === "tga-pi" || source.sourceType === "tga-cmi") && !sourceIsSearchOnly(source));
  }
  if (sourceType === "pbs") return sources.some(sourceSupportsPbsApplicability);
  return sources.some((source) => source.sourceType === sourceType && !sourceIsSearchOnly(source));
}

function requiredSourceTypesForDrug(batch: string, drug: SnapshotDrug): PublicSourceType[] {
  const baseline: PublicSourceType[] = ["tga-pi"];
  const schedule = drug.schedule ?? "";
  if (batch === "remaining-general" && drug.category === "Vitamins & Minerals" && schedule === "UNSCHEDULED") {
    return ["australian-guideline"];
  }
  if (batch === "remaining-general" && drug.category === "Gastrointestinal - Laxatives" && schedule === "UNSCHEDULED") {
    const piBackedLaxatives = new Set(["bisacodyl", "movicol-macrogol", "sodium-picosulfate"]);
    if (piBackedLaxatives.has(drug.slug)) return baseline;
    return ["state-health"];
  }
  if (batch === "remaining-general") return baseline;
  if (schedule === "UNSCHEDULED") return baseline;
  return ["tga-artg", "tga-pi", "pbs"];
}

export function nextRequiredSources(missing: PublicSourceType[], sources: SourceEvidence[]): string[] {
  if (sources.length > 0 && sources.every(sourceIsSearchOnly)) {
    throw new Error("Only search-only discovery records recorded; replace them with exact public Australian sources before proceeding.");
  }
  return missing.map((sourceType) => {
    if (sourceType === "tga-artg") return "Record an exact TGA ARTG entry for Australian product identity.";
    if (sourceType === "tga-pi") return "Record an exact Australian PI or CMI source with claim-reviewed supports.";
    if (sourceType === "pbs") return "Record an exact PBS item/restriction source or a PBS search record with pbs-not-listed-checked support.";
    return `Record exact ${sourceType} evidence.`;
  });
}

function sourceReadiness(sources: SourceEvidence[], missingSourceTypes: PublicSourceType[]): AppraiserCoverageRecord["sourceReadiness"] {
  if (sources.length === 0) return "none";
  if (sources.every(sourceIsSearchOnly)) return "search-only";
  if (missingSourceTypes.length > 0) return "missing-required-sources";
  if (sources.some((source) => source.supports.includes("reviewed-full-entry"))) return "claim-reviewed";
  return "needs-claim-review";
}

function getRegisteredAppraiser(slug: string): SourceReviewAppraiser | undefined {
  return (SOURCE_REVIEW_APPRAISERS as Partial<Record<string, SourceReviewAppraiser>>)[slug];
}

function statusForCoverage(slug: string, readiness: AppraiserCoverageRecord["sourceReadiness"]): AppraiserCoverageStatus {
  if (getRegisteredAppraiser(slug)) {
    return readiness === "missing-required-sources" || readiness === "search-only" || readiness === "none"
      ? "implemented-with-source-gap"
      : "implemented";
  }
  if (hasSourceGapScaffold(slug)) return "source-gap-scaffolded";
  if (readiness === "none") return "needs-source-pack";
  if (readiness === "search-only" || readiness === "missing-required-sources") return "blocked-source-gap";
  return "source-ready-pending-appraiser";
}

function blockerForCoverage(
  status: AppraiserCoverageStatus,
  readiness: AppraiserCoverageRecord["sourceReadiness"],
  nextSources: string[],
): string | undefined {
  if (status === "needs-source-pack") return "No source pack has been recorded for this drug.";
  if (readiness === "missing-required-sources") return nextSources.join(" ");
  if (status === "implemented-with-source-gap") return nextSources.join(" ");
  if (status === "source-gap-scaffolded") return "Source-gap scaffold recorded; exact public Australian evidence is still insufficient for a clinical appraiser.";
  if (status === "blocked-source-gap") return "Only search/discovery sources are available; exact PI/TGA/PBS evidence is still required.";
  if (status === "source-ready-pending-appraiser") return `Source readiness is ${readiness}; exact sources exist but claim extraction and a curated appraiser are still required.`;
  return undefined;
}

function sourceLooksPlaceholder(source: SourceEvidence): boolean {
  const joined = [source.title, source.url, source.lookupTerm, ...source.supports, ...source.limitations].join(" ");
  return /TODO|placeholder|example\.invalid|replace-with-public-source/i.test(joined);
}

function existingSourceReviewText(drug: SnapshotDrug): string {
  return drug.sections?.find((section) => section.type === "src")?.rows.find((row) => row.key === "Source Review")?.val ?? "";
}

function appraiserErrorForDrug(drug: SnapshotDrug, checkedAt: string): string | undefined {
  const appraiser = getRegisteredAppraiser(drug.slug);
  if (!appraiser) return undefined;
  try {
    const evidence = appraiser(drug as Parameters<typeof appraiser>[0], checkedAt);
    if (evidence.sources.some(sourceLooksPlaceholder)) return "Registered appraiser returned placeholder/TODO source evidence.";
    if (!evidence.sources.some((source) => source.supports.includes("reviewed-full-entry"))) {
      return "Registered appraiser must include at least one claim-reviewed source with reviewed-full-entry support.";
    }
    const hasExistingSourceRow = existingSourceReviewText(drug).trim().length > 0;
    const hasProposedSourceRow = evidence.proposedEdits.some((edit) => edit.location === "sections[src].Source Review");
    if (!hasExistingSourceRow && !hasProposedSourceRow) {
      return "Registered appraiser must leave the entry with an existing or proposed Source Review row.";
    }
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function buildAppraiserCoverageReport(
  checkedAt: string,
  options: { group?: string; now?: string } = {},
  snapshot = readSnapshot(),
): AppraiserCoverageReport {
  const now = options.now ?? new Date().toISOString().slice(0, 10);
  const snapshotBySlug = new Map(snapshot.map((drug) => [drug.slug, drug]));
  const groups = options.group ? [options.group] : [...BATCH_GROUP_ORDER];
  const records: AppraiserCoverageRecord[] = [];
  const assigned = new Map<string, string[]>();

  for (const group of groups) {
    const batch = resolveBatch(group, snapshot);
    const sources = buildSources(batch, snapshotBySlug, checkedAt);
    for (const slug of batch.slugs) {
      const drug = snapshotBySlug.get(slug);
      if (!drug) throw new Error(`Batch "${group}" referenced missing snapshot slug "${slug}".`);
      assigned.set(slug, [...(assigned.get(slug) ?? []), group]);
      const appraiser = getRegisteredAppraiser(slug);
      const appraiserError = appraiserErrorForDrug(drug, checkedAt);
      const appraiserSources = appraiser && !appraiserError ? appraiser(drug as Parameters<typeof appraiser>[0], checkedAt).sources : [];
      const slugSources = [...new Map([...sources.filter((source) => source.drugSlug === slug), ...appraiserSources].map((source) => [source.sourceId, source])).values()];
      const exactSourceCount = slugSources.filter((source) => !sourceIsSearchOnly(source)).length;
      const requiredSourceTypes = requiredSourceTypesForDrug(group, drug);
      const missingSourceTypes = requiredSourceTypes.filter((sourceType) => !hasSourceType(slugSources, sourceType));
      const readiness = sourceReadiness(slugSources, missingSourceTypes);
      const status = appraiserError ? "blocked-appraiser-error" : statusForCoverage(slug, readiness);
      const nextSources = nextRequiredSources(missingSourceTypes, slugSources);
      const scaffold = getSourceGapScaffold(slug);
      const staleSourceCount = slugSources.filter((source) => daysBetween(source.checkedAt, now) > SOURCE_STALE_DAYS).length;
      records.push({
        slug,
        name: drug.name,
        category: drug.category ?? "",
        batch: group,
        status,
        implemented: Boolean(appraiser) && !appraiserError,
        requiredSourceTypes,
        sourceCount: slugSources.length,
        exactSourceCount,
        searchOnlySourceCount: slugSources.length - exactSourceCount,
        staleSourceCount,
        sourceReadiness: readiness,
        missingSourceTypes,
        nextRequiredSources: scaffold?.nextRequiredSources ?? nextSources,
        ...(appraiserError ? { blocker: appraiserError } : {}),
        ...(!appraiserError && scaffold ? { blocker: scaffold.blocker } : {}),
        ...(!appraiserError && !scaffold && blockerForCoverage(status, readiness, nextSources) ? { blocker: blockerForCoverage(status, readiness, nextSources) } : {}),
      });
    }
  }

  if (!options.group) {
    const duplicates = [...assigned.entries()].filter(([, groupsForSlug]) => groupsForSlug.length !== 1);
    const missing = snapshot.filter((drug) => !assigned.has(drug.slug)).map((drug) => drug.slug);
    if (duplicates.length || missing.length) {
      throw new Error(
        `Invalid coverage registry: duplicates=${JSON.stringify(duplicates)} missing=${JSON.stringify(missing)}`,
      );
    }
  }

  const statusCounts = Object.fromEntries(APPRAISER_COVERAGE_STATUSES.map((status) => [status, 0])) as Record<AppraiserCoverageStatus, number>;
  const batchCounts: Record<string, number> = {};
  for (const record of records) {
    statusCounts[record.status] += 1;
    batchCounts[record.batch] = (batchCounts[record.batch] ?? 0) + 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    checkedAt,
    staleAfterDays: SOURCE_STALE_DAYS,
    scope: options.group
      ? { kind: "batch", label: `Batch scope: ${options.group}`, group: options.group }
      : { kind: "global", label: "Global scope: all registered appraiser batches" },
    totalDrugs: records.length,
    ...(options.group ? { batchFilter: options.group } : {}),
    statusCounts,
    batchCounts,
    records,
  };
}

export function renderAppraiserCoverageMarkdown(report: AppraiserCoverageReport): string {
  const statusLines = APPRAISER_COVERAGE_STATUSES.map((status) => `- ${status}: ${report.statusCounts[status]}`).join("\n");
  const batchLines = Object.entries(report.batchCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([batch, count]) => `- ${batch}: ${count}`)
    .join("\n");
  const scopeNote = report.scope.kind === "global"
    ? "This is the global appraiser coverage ledger for all registered batches."
    : "This is a scoped batch coverage report. It does not replace the global `reports/appraiser-coverage.md` ledger.";
  const table = report.records
    .map((record) =>
      `| ${record.slug} | ${record.batch} | ${record.status} | ${record.sourceReadiness} | ${record.sourceCount} | ${record.staleSourceCount} | ${record.blocker ?? ""} |`,
    )
    .join("\n");

  return `# Appraiser Coverage

Generated: ${report.generatedAt}
Scope: ${report.scope.label}
${scopeNote}
Checked-at date used for generated source metadata: ${report.checkedAt}
Stale source warning threshold: ${report.staleAfterDays} days
Total drugs: ${report.totalDrugs}

## Status Counts

${statusLines}

## Batch Counts

${batchLines}

## Drug Coverage

| Slug | Batch | Status | Source Readiness | Sources | Stale Sources | Blocker |
| --- | --- | --- | --- | ---: | ---: | --- |
${table}
`;
}

export function writeAppraiserCoverageReport(report: AppraiserCoverageReport): AppraiserCoverageOutputPaths {
  const paths = appraiserCoverageOutputPaths(report);
  mkdirSync(path.dirname(paths.json), { recursive: true });
  mkdirSync(path.dirname(paths.markdown), { recursive: true });
  writeFileSync(paths.json, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  writeFileSync(paths.markdown, renderAppraiserCoverageMarkdown(report), "utf8");
  return paths;
}

function runCli(): void {
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const group = argValue("--group", "");
  const report = buildAppraiserCoverageReport(checkedAt, group ? { group } : {});
  const paths = writeAppraiserCoverageReport(report);
  console.log(
    `Appraiser coverage generated.\n` +
      `  Scope         : ${report.scope.label}\n` +
      `  Drugs         : ${report.totalDrugs}\n` +
      `  Implemented   : ${report.statusCounts.implemented}\n` +
      `  Pending       : ${report.statusCounts["source-ready-pending-appraiser"]}\n` +
      `  Source gaps   : ${report.statusCounts["blocked-source-gap"]}\n` +
      `  Source-gap scaffolds: ${report.statusCounts["source-gap-scaffolded"]}\n` +
      `  Coverage JSON : ${path.relative(ROOT, paths.json).replace(/\\/g, "/")}\n` +
      `  Coverage MD   : ${path.relative(ROOT, paths.markdown).replace(/\\/g, "/")}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
