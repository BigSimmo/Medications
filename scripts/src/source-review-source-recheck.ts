import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_SNAPSHOT_PATH, ROOT, readJsonFile, readSnapshotFile } from "./content-workflow-files.js";
import {
  type AppraiserCoverageRecord,
  buildAppraiserCoverageReport,
  writeAppraiserCoverageReport,
} from "./source-review-coverage.js";
import { BATCH_GROUP_ORDER, resolveBatch } from "./source-review-seed-batch.js";
import type { SourceEvidence } from "./source-review-policy.js";

const SNAPSHOT_PATH = DEFAULT_SNAPSHOT_PATH;
const REPORTS_DIR = path.resolve(ROOT, "reports");
const SOURCE_CACHE_DIR = path.resolve(REPORTS_DIR, "source-cache");
const SOURCE_RECHECK_DIR = path.resolve(REPORTS_DIR, "source-recheck");
const SOURCE_STALE_DAYS = 180;
const DEFAULT_SOURCE_RECHECK_CONCURRENCY = 4;
const DEFAULT_SOURCE_RECHECK_TIMEOUT_MS = 10_000;

interface SnapshotDrug {
  slug: string;
  name: string;
  category?: string;
  schedule?: string;
}

interface SourceCacheFile {
  sources?: SourceEvidence[];
}

interface BrokenUrlRecord {
  sourceId: string;
  drugSlug: string;
  url: string;
  status: "broken" | "unchecked" | "ok";
  detail: string;
}

interface SourceRecheckSummary {
  generatedAt: string;
  checkedAt: string;
  group?: string;
  urlChecks: "checked" | "skipped";
  totalRecords: number;
  sourceCount: number;
  staleSources: Array<Pick<SourceEvidence, "sourceId" | "drugSlug" | "sourceType" | "url" | "checkedAt"> & { ageDays: number }>;
  brokenUrls: BrokenUrlRecord[];
  sourceGapScaffolds: Array<Pick<AppraiserCoverageRecord, "slug" | "name" | "batch" | "blocker" | "nextRequiredSources">>;
  blockers: Array<Pick<AppraiserCoverageRecord, "slug" | "name" | "batch" | "status" | "blocker" | "nextRequiredSources">>;
  reportFiles: {
    json: string;
    markdown: string;
    coverage: string;
  };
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

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function readSnapshot(): SnapshotDrug[] {
  return readSnapshotFile<SnapshotDrug[]>(SNAPSHOT_PATH);
}

function rel(file: string): string {
  return path.relative(ROOT, file).replace(/\\/g, "/");
}

function daysBetween(start: string, end: string): number {
  const startTime = Date.parse(start);
  const endTime = Date.parse(end);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) return 0;
  return Math.floor((endTime - startTime) / 86_400_000);
}

function groupSlugs(group: string | undefined, snapshot: SnapshotDrug[]): string[] {
  if (group) return resolveBatch(group, snapshot).slugs;
  return BATCH_GROUP_ORDER.flatMap((batchGroup) => resolveBatch(batchGroup, snapshot).slugs);
}

function readCachedSources(slugs: string[]): SourceEvidence[] {
  const byId = new Map<string, SourceEvidence>();
  for (const slug of slugs) {
    const cachePath = path.resolve(SOURCE_CACHE_DIR, slug, "source-cache.json");
    if (!existsSync(cachePath)) continue;
    const parsed = readJsonFile<SourceCacheFile>(cachePath);
    for (const source of parsed.sources ?? []) {
      byId.set(source.sourceId, source);
    }
  }
  return [...byId.values()];
}

async function checkUrl(source: SourceEvidence): Promise<BrokenUrlRecord> {
  const timeoutMs = positiveIntegerEnv("SOURCE_RECHECK_TIMEOUT_MS", DEFAULT_SOURCE_RECHECK_TIMEOUT_MS);
  try {
    let response = await fetch(source.url, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 405 || response.status === 403) {
      response = await fetch(source.url, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
    if (response.ok) {
      return {
        sourceId: source.sourceId,
        drugSlug: source.drugSlug ?? "",
        url: source.url,
        status: "ok",
        detail: `HTTP ${response.status}`,
      };
    }
    return {
      sourceId: source.sourceId,
      drugSlug: source.drugSlug ?? "",
      url: source.url,
      status: "broken",
      detail: `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      sourceId: source.sourceId,
      drugSlug: source.drugSlug ?? "",
      url: source.url,
      status: "broken",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

async function checkUrls(sources: SourceEvidence[]): Promise<BrokenUrlRecord[]> {
  const concurrency = Math.min(
    sources.length || 1,
    positiveIntegerEnv("SOURCE_RECHECK_CONCURRENCY", DEFAULT_SOURCE_RECHECK_CONCURRENCY),
  );
  const checked = new Array<BrokenUrlRecord | undefined>(sources.length);
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (nextIndex < sources.length) {
      const index = nextIndex;
      nextIndex += 1;
      const source = sources[index];
      if (source) checked[index] = await checkUrl(source);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return checked.filter((record): record is BrokenUrlRecord => record !== undefined && record.status === "broken");
}

function renderMarkdown(summary: SourceRecheckSummary): string {
  const staleRows =
    summary.staleSources.length > 0
      ? summary.staleSources
          .map((source) => `| ${source.drugSlug} | ${source.sourceId} | ${source.sourceType} | ${source.checkedAt} | ${source.ageDays} | ${source.url} |`)
          .join("\n")
      : "| None |  |  |  |  |  |";
  const brokenRows =
    summary.brokenUrls.length > 0
      ? summary.brokenUrls.map((record) => `| ${record.drugSlug} | ${record.sourceId} | ${record.detail} | ${record.url} |`).join("\n")
      : summary.urlChecks === "checked"
        ? "| None |  |  |  |"
        : "| URL checks skipped; rerun with `--check-urls`. |  |  |  |";
  const scaffoldRows =
    summary.sourceGapScaffolds.length > 0
      ? summary.sourceGapScaffolds
          .map((record) => `| ${record.slug} | ${record.batch} | ${record.blocker ?? ""} | ${record.nextRequiredSources.join("<br>")} |`)
          .join("\n")
      : "| None |  |  |  |";
  const blockerRows =
    summary.blockers.length > 0
      ? summary.blockers
          .map((record) => `| ${record.slug} | ${record.batch} | ${record.status} | ${record.blocker ?? record.nextRequiredSources.join(" ")} |`)
          .join("\n")
      : "| None |  |  |  |";

  return `# Source Recheck

Generated: ${summary.generatedAt}
Checked-at date: ${summary.checkedAt}
Group: ${summary.group ?? "all"}
URL checks: ${summary.urlChecks}

## Counts

- Coverage records: ${summary.totalRecords}
- Cached sources: ${summary.sourceCount}
- Stale sources: ${summary.staleSources.length}
- Broken URLs: ${summary.brokenUrls.length}
- Source-gap scaffolds: ${summary.sourceGapScaffolds.length}
- Blocking records: ${summary.blockers.length}

## Stale Sources

| Drug | Source ID | Type | Checked At | Age Days | URL |
| --- | --- | --- | --- | ---: | --- |
${staleRows}

## Broken URLs

| Drug | Source ID | Detail | URL |
| --- | --- | --- | --- |
${brokenRows}

## Source-Gap Scaffolds

| Drug | Batch | Blocker | Next Required Sources |
| --- | --- | --- | --- |
${scaffoldRows}

## Other Blocking Records

| Drug | Batch | Status | Blocker |
| --- | --- | --- | --- |
${blockerRows}
`;
}

function writeSummary(summary: SourceRecheckSummary): void {
  mkdirSync(SOURCE_RECHECK_DIR, { recursive: true });
  const stem = summary.group ?? "all";
  const jsonPath = path.resolve(SOURCE_RECHECK_DIR, `${stem}.json`);
  const mdPath = path.resolve(SOURCE_RECHECK_DIR, `${stem}.md`);
  summary.reportFiles.json = rel(jsonPath);
  summary.reportFiles.markdown = rel(mdPath);
  writeFileSync(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  writeFileSync(mdPath, renderMarkdown(summary), "utf8");
}

export async function buildSourceRecheckSummary(group: string | undefined, checkedAt: string, shouldCheckUrls: boolean): Promise<SourceRecheckSummary> {
  const snapshot = readSnapshot();
  const coverage = buildAppraiserCoverageReport(checkedAt, group ? { group, now: checkedAt } : { now: checkedAt }, snapshot);
  writeAppraiserCoverageReport(coverage);
  const sources = readCachedSources(groupSlugs(group, snapshot));
  const staleSources = sources
    .map((source) => ({ ...source, ageDays: daysBetween(source.checkedAt, checkedAt) }))
    .filter((source) => source.ageDays > SOURCE_STALE_DAYS)
    .map((source) => ({
      sourceId: source.sourceId,
      drugSlug: source.drugSlug,
      sourceType: source.sourceType,
      url: source.url,
      checkedAt: source.checkedAt,
      ageDays: source.ageDays,
    }));
  const sourceGapScaffolds = coverage.records
    .filter((record) => record.status === "source-gap-scaffolded")
    .map((record) => ({
      slug: record.slug,
      name: record.name,
      batch: record.batch,
      blocker: record.blocker,
      nextRequiredSources: record.nextRequiredSources,
    }));
  const blockers = coverage.records
    .filter((record) => record.status !== "implemented" && record.status !== "source-gap-scaffolded")
    .map((record) => ({
      slug: record.slug,
      name: record.name,
      batch: record.batch,
      status: record.status,
      blocker: record.blocker,
      nextRequiredSources: record.nextRequiredSources,
    }));
  const brokenUrls = shouldCheckUrls ? await checkUrls(sources) : [];

  return {
    generatedAt: new Date().toISOString(),
    checkedAt,
    ...(group ? { group } : {}),
    urlChecks: shouldCheckUrls ? "checked" : "skipped",
    totalRecords: coverage.totalDrugs,
    sourceCount: sources.length,
    staleSources,
    brokenUrls,
    sourceGapScaffolds,
    blockers,
    reportFiles: {
      json: "",
      markdown: "",
      coverage: "reports/appraiser-coverage.json",
    },
  };
}

async function runCli(): Promise<void> {
  const group = argValue("--group", "");
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const shouldCheckUrls = hasFlag("--check-urls");
  const summary = await buildSourceRecheckSummary(group || undefined, checkedAt, shouldCheckUrls);
  writeSummary(summary);

  console.log(
    `Source recheck complete.\n` +
      `  Group              : ${summary.group ?? "all"}\n` +
      `  Cached sources     : ${summary.sourceCount}\n` +
      `  Stale sources      : ${summary.staleSources.length}\n` +
      `  Broken URLs        : ${summary.brokenUrls.length}${shouldCheckUrls ? "" : " (URL checks skipped)"}\n` +
      `  Source-gap scaffolds: ${summary.sourceGapScaffolds.length}\n` +
      `  Blocking records   : ${summary.blockers.length}\n` +
      `  Report             : ${summary.reportFiles.markdown}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
