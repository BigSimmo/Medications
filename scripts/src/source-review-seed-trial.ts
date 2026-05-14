import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  SOURCE_REVIEW_POLICY_VERSION,
  sourceReviewEvidenceFileSchema,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";
import {
  buildEvidenceForAppraisedSlugs,
  type DrugRecord,
  type TrialEvidence,
} from "./source-review-appraiser-registry.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const REPORTS_DIR = path.resolve(ROOT, "reports");
const EVIDENCE_PATH = path.resolve(REPORTS_DIR, "source-review-evidence.json");
const TRIAL_GROUP = "trial";
export const DEFAULT_TRIAL_SLUGS = ["naltrexone", "bupropion-sr", "methadone"] as const;

function argValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const prefix = `${name}=`;
  const withEquals = args.find((arg) => arg.startsWith(prefix));
  if (withEquals) return withEquals.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1]) return args[index + 1];
  return fallback;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function buildEvidenceForTrial(
  slugs: string[],
  checkedAt: string,
  snapshot?: DrugRecord[],
): TrialEvidence {
  return buildEvidenceForAppraisedSlugs(slugs.length > 0 ? slugs : [...DEFAULT_TRIAL_SLUGS], checkedAt, snapshot);
}

function writeCaches(sources: SourceEvidence[], proposedEdits: ProposedSnapshotEdit[], checkedAt: string): void {
  const bySlug = new Map<string, SourceEvidence[]>();
  for (const source of sources) {
    if (!source.drugSlug) continue;
    bySlug.set(source.drugSlug, [...(bySlug.get(source.drugSlug) ?? []), source]);
  }

  for (const [slug, slugSources] of bySlug.entries()) {
    const dir = path.resolve(REPORTS_DIR, "source-cache", slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.resolve(dir, "source-cache.json"),
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          drugSlug: slug,
          checkedAt,
          cacheRule: "Cached metadata and short claim summaries only. Review linked public sources before clinical reliance.",
          sources: slugSources,
          proposedEditCount: proposedEdits.filter((edit) => edit.slug === slug).length,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  }

  const manifestDir = path.resolve(REPORTS_DIR, "source-cache", TRIAL_GROUP);
  mkdirSync(manifestDir, { recursive: true });
  const editedSlugs = unique(proposedEdits.map((edit) => edit.slug));
  const sourceSlugs = [...bySlug.keys()];
  writeFileSync(
    path.resolve(manifestDir, "manifest.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        checkedAt,
        group: TRIAL_GROUP,
        mode: "appraise",
        slugs: sourceSlugs,
        editedSlugs,
        layoutSlugs: editedSlugs.length > 0 ? editedSlugs : sourceSlugs,
        sourceCount: sources.length,
        proposedEdits: proposedEdits.length,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

function runCli(): void {
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const slugList = argValue("--slugs", DEFAULT_TRIAL_SLUGS.join(","))
    .split(",")
    .map((slug) => slug.trim())
    .filter(Boolean);
  const { sources, proposedEdits } = buildEvidenceForTrial(slugList, checkedAt);
  const evidenceFile = sourceReviewEvidenceFileSchema.parse({
    evidenceVersion: SOURCE_REVIEW_POLICY_VERSION,
    generatedAt: new Date().toISOString(),
    sources,
    proposedEdits,
  });

  mkdirSync(REPORTS_DIR, { recursive: true });
  writeCaches(evidenceFile.sources, evidenceFile.proposedEdits, checkedAt);
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidenceFile, null, 2)}\n`, "utf8");

  console.log(
    `Source-backed trial seeded.\n` +
      `  Slugs         : ${slugList.join(", ")}\n` +
      `  Sources       : ${evidenceFile.sources.length}\n` +
      `  Proposed edits: ${evidenceFile.proposedEdits.length}\n` +
      `  Evidence file : ${path.relative(ROOT, EVIDENCE_PATH).replace(/\\/g, "/")}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
