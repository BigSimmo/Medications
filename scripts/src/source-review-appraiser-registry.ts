import { readFileSync } from "node:fs";
import path from "node:path";
import { ADDICTION_APPRAISERS } from "./source-review-appraisers-addiction.js";
import { ADHD_STIMULANT_APPRAISERS } from "./source-review-appraisers-adhd-stimulants.js";
import { ANTIDEPRESSANT_APPRAISERS } from "./source-review-appraisers-antidepressants.js";
import { ANTIPSYCHOTIC_LAI_APPRAISERS } from "./source-review-appraisers-antipsychotics-lai.js";
import { HIGH_RISK_GENERAL_APPRAISERS } from "./source-review-appraisers-high-risk-general.js";
import { MOOD_STABILISER_ANTICONVULSANT_APPRAISERS } from "./source-review-appraisers-mood-stabilisers-anticonvulsants.js";
import { REMAINING_GENERAL_APPRAISERS } from "./source-review-appraisers-remaining-general.js";
import { SEDATIVE_ACUTE_CALMING_APPRAISERS } from "./source-review-appraisers-sedatives-acute-calming.js";
import type { DrugRecord, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";

export type { DrugRecord, SourceReviewAppraiser, TrialEvidence };

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");

function readSnapshot(): DrugRecord[] {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as DrugRecord[];
}

export const SOURCE_REVIEW_APPRAISERS: Record<string, SourceReviewAppraiser> = {
  ...ADDICTION_APPRAISERS,
  ...ANTIDEPRESSANT_APPRAISERS,
  ...ANTIPSYCHOTIC_LAI_APPRAISERS,
  ...MOOD_STABILISER_ANTICONVULSANT_APPRAISERS,
  ...ADHD_STIMULANT_APPRAISERS,
  ...SEDATIVE_ACUTE_CALMING_APPRAISERS,
  ...HIGH_RISK_GENERAL_APPRAISERS,
  ...REMAINING_GENERAL_APPRAISERS,
};

export function listCuratedSourceReviewAppraiserSlugs(): string[] {
  return Object.keys(SOURCE_REVIEW_APPRAISERS).sort();
}

export function hasCuratedSourceReviewAppraiser(slug: string): boolean {
  return Boolean(SOURCE_REVIEW_APPRAISERS[slug]);
}

export function buildEvidenceForAppraisedSlugs(
  slugs: string[],
  checkedAt: string,
  snapshot = readSnapshot(),
): TrialEvidence {
  const sources: TrialEvidence["sources"] = [];
  const proposedEdits: TrialEvidence["proposedEdits"] = [];

  for (const slug of slugs) {
    const drug = snapshot.find((entry) => entry.slug === slug);
    if (!drug) throw new Error(`Could not find ${slug} in scripts/src/drugs-snapshot.json.`);
    const appraiser = SOURCE_REVIEW_APPRAISERS[slug];
    if (!appraiser) {
      throw new Error(
        `No curated source-review appraiser is registered for slug "${slug}". Registered slugs: ${listCuratedSourceReviewAppraiserSlugs().join(", ")}.`,
      );
    }
    const evidence = appraiser(drug, checkedAt);
    sources.push(...evidence.sources);
    proposedEdits.push(...evidence.proposedEdits);
  }

  return { sources, proposedEdits };
}
