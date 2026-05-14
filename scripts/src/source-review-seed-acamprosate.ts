import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  SOURCE_REVIEW_POLICY_VERSION,
  sourceReviewEvidenceFileSchema,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";
import { buildEvidenceForAppraisedSlugs } from "./source-review-appraiser-registry.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const REPORTS_DIR = path.resolve(ROOT, "reports");
const EVIDENCE_PATH = path.resolve(REPORTS_DIR, "source-review-evidence.json");
const CACHE_DIR = path.resolve(REPORTS_DIR, "source-cache/acamprosate");
const CACHE_PATH = path.resolve(CACHE_DIR, "source-cache.json");

function argValue(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

function writeAcamprosateCache(sources: SourceEvidence[], proposedEdits: ProposedSnapshotEdit[], checkedAt: string): void {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(
    CACHE_PATH,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        drugSlug: "acamprosate",
        checkedAt,
        appraised: true,
        appraisalStatus: proposedEdits.some((edit) => edit.slug === "acamprosate") ? "edited" : "already-current",
        cacheRule: "Cached metadata and short claim summaries only. Review linked public sources before clinical reliance.",
        sources,
        proposedEditCount: proposedEdits.filter((edit) => edit.slug === "acamprosate").length,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

export function buildAcamprosateEvidence(checkedAt: string) {
  return buildEvidenceForAppraisedSlugs(["acamprosate"], checkedAt);
}

function runCli(): void {
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const { sources, proposedEdits } = buildAcamprosateEvidence(checkedAt);
  const evidenceFile = sourceReviewEvidenceFileSchema.parse({
    evidenceVersion: SOURCE_REVIEW_POLICY_VERSION,
    generatedAt: new Date().toISOString(),
    sources,
    proposedEdits,
  });

  mkdirSync(REPORTS_DIR, { recursive: true });
  writeAcamprosateCache(evidenceFile.sources, evidenceFile.proposedEdits, checkedAt);
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidenceFile, null, 2)}\n`, "utf8");

  console.log(
    `Acamprosate source evidence seeded from the universal appraiser registry.\n` +
      `  Sources       : ${evidenceFile.sources.length}\n` +
      `  Proposed edits: ${evidenceFile.proposedEdits.length}\n` +
      `  Evidence file : ${path.relative(ROOT, EVIDENCE_PATH).replace(/\\/g, "/")}\n` +
      `  Cache file    : ${path.relative(ROOT, CACHE_PATH).replace(/\\/g, "/")}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
