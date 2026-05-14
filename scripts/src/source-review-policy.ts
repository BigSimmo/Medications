import { z } from "zod/v4";
import { patientMetadataSchema } from "../../artifacts/api-server/src/drug-schema.js";

export const SOURCE_REVIEW_POLICY_VERSION = 1;

export const publicSourceTypeSchema = z.enum([
  "tga-artg",
  "tga-pi",
  "tga-cmi",
  "tga-safety-alert",
  "pbs",
  "australian-guideline",
  "state-health",
  "international-regulator",
  "international-guideline",
  "peer-reviewed",
]);

export const sourceEvidenceSchema = z.object({
  sourceId: z.string().min(1),
  drugSlug: z.string().min(1).optional(),
  sourceType: publicSourceTypeSchema,
  title: z.string().min(1),
  url: z.string().url(),
  cachePath: z.string().min(1).optional(),
  checkedAt: z.string().min(1),
  lookupTerm: z.string().min(1),
  supports: z.array(z.string().min(1)).default([]),
  limitations: z.array(z.string().min(1)).default([]),
});

export const editRiskSchema = z.enum(["clinical", "regulatory", "formatting", "UX", "data-contract"]);
export const reviewConfidenceSchema = z.enum(["high", "medium", "low"]);

export const proposedSnapshotEditSchema = z
  .object({
    operation: z.enum(["replaceText", "upsertRow"]).optional(),
    slug: z.string().min(1),
    location: z.string().min(1),
    currentText: z.string(),
    proposedText: z.string(),
    proposedPatient: patientMetadataSchema.optional(),
    reason: z.string().min(1),
    sourceIds: z.array(z.string().min(1)).default([]),
    evidenceType: publicSourceTypeSchema.optional(),
    confidence: reviewConfidenceSchema,
    riskLevel: editRiskSchema,
    humanClinicalReviewRequired: z.boolean(),
  })
  .superRefine((edit, ctx) => {
    const sourceRequired = edit.riskLevel === "clinical" || edit.riskLevel === "regulatory";
    if (sourceRequired && edit.sourceIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceIds"],
        message: "Clinical and regulatory edits require at least one sourceId.",
      });
    }
    if (sourceRequired && edit.confidence === "low") {
      ctx.addIssue({
        code: "custom",
        path: ["confidence"],
        message: "Low-confidence clinical or regulatory edits must remain unresolved, not proposed as edits.",
      });
    }
  });

export const sourceReviewEvidenceFileSchema = z.object({
  evidenceVersion: z.literal(SOURCE_REVIEW_POLICY_VERSION),
  generatedAt: z.string().optional(),
  sources: z.array(sourceEvidenceSchema).default([]),
  proposedEdits: z.array(proposedSnapshotEditSchema).default([]),
});

export type PublicSourceType = z.infer<typeof publicSourceTypeSchema>;
export type SourceEvidence = z.infer<typeof sourceEvidenceSchema>;
export type ProposedSnapshotEdit = z.infer<typeof proposedSnapshotEditSchema>;
export type SourceReviewEvidenceFile = z.infer<typeof sourceReviewEvidenceFileSchema>;
export type SourceReviewStatus =
  | "not-source-verified"
  | "source-triaged"
  | "partially-source-reviewed"
  | "source-reviewed";

export const PUBLIC_SOURCE_PRIORITY: Array<{ sourceType: PublicSourceType; role: string }> = [
  { sourceType: "tga-artg", role: "Australian registration and legal product identity" },
  { sourceType: "tga-pi", role: "Australian approved product information and safety detail" },
  { sourceType: "tga-cmi", role: "Australian patient-facing medicine information" },
  { sourceType: "tga-safety-alert", role: "Current Australian regulator safety warnings" },
  { sourceType: "pbs", role: "Australian subsidy, restriction, item, and authority status" },
  { sourceType: "australian-guideline", role: "Public Australian clinical practice guidance" },
  { sourceType: "state-health", role: "Public Australian state or health-service guidance" },
  { sourceType: "international-regulator", role: "Fallback official label when Australian public detail is incomplete" },
  { sourceType: "international-guideline", role: "Fallback guideline context when Australian public detail is incomplete" },
  { sourceType: "peer-reviewed", role: "Secondary evidence for unresolved gaps only" },
];

export const SOURCE_BACKED_REVIEW_PROMPT = `You are a source-backed Australian psychiatric and general prescribing content appraiser working inside the existing Clinical Drug Guide codebase.

Canonical content target: scripts/src/drugs-snapshot.json.

Do not mutate Railway, production databases, or external services. Do not directly edit the database. Produce proposed source-backed edits first.

Review every drug entry and every content row for accuracy, clinical usefulness, internal consistency, missing high-yield information, unsafe or misleading statements, formatting quality, badge correctness, patient-context relevance, and integration with the app's current structure.

Do not use AI memory alone to change clinical facts. Do not infer PBS, TGA, schedule, dose, contraindication, pregnancy/lactation, renal/hepatic, monitoring, or interaction facts without source evidence.

Auto-fix only source-independent issues. Clinical and regulatory edits require source evidence, before/after wording, confidence, risk level, and human clinical review status. If evidence is insufficient, leave the content unchanged and mark it as needs-manual-source-review.`;

export const CLINICAL_CHANGE_LOCATIONS = [
  "dose",
  "contra",
  "ind",
  "inter",
  "mon",
  "risk",
  "safe",
  "spec",
  "pregnancy",
  "lactation",
  "renal",
  "hepatic",
  "schedule",
  "pbs",
  "tga",
  "off",
];

export function recommendedPublicSourcesForDrug(drugName: string): SourceEvidence[] {
  const checkedAt = new Date().toISOString();
  return [
    {
      sourceId: `${drugName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-tga-search`,
      sourceType: "tga-artg",
      title: `TGA search for ${drugName}`,
      url: `https://www.tga.gov.au/search?keywords=${encodeURIComponent(drugName)}`,
      checkedAt,
      lookupTerm: drugName,
      supports: [],
      limitations: ["Search URL only. Exact ARTG/PI evidence must be recorded before clinical or regulatory edits."],
    },
    {
      sourceId: `${drugName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-pbs-search`,
      sourceType: "pbs",
      title: `PBS search for ${drugName}`,
      url: `https://www.pbs.gov.au/pbs/search?term=${encodeURIComponent(drugName)}`,
      checkedAt,
      lookupTerm: drugName,
      supports: [],
      limitations: ["Search URL only. Exact PBS item/restriction evidence must be recorded before PBS edits."],
    },
  ];
}

export function validateProposedEditsWithSources(
  proposedEdits: ProposedSnapshotEdit[],
  sources: SourceEvidence[],
): string[] {
  const sourceById = new Map(sources.map((source) => [source.sourceId, source]));
  const sourceIds = new Set(sourceById.keys());
  const errors: string[] = [];

  for (const [index, edit] of proposedEdits.entries()) {
    const parsed = proposedSnapshotEditSchema.safeParse(edit);
    if (!parsed.success) {
      errors.push(
        `proposedEdits[${index}] failed schema: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
      );
      continue;
    }
    for (const sourceId of edit.sourceIds) {
      if (!sourceIds.has(sourceId)) errors.push(`proposedEdits[${index}] references unknown sourceId "${sourceId}".`);
      const source = sourceById.get(sourceId);
      if (
        source &&
        (edit.riskLevel === "clinical" || edit.riskLevel === "regulatory") &&
        source.limitations.some((note) => note.includes("Search URL only"))
      ) {
        errors.push(`proposedEdits[${index}] uses search-only sourceId "${sourceId}" for a ${edit.riskLevel} edit.`);
      }
    }
  }

  return errors;
}

export function classifySourceReviewStatus(
  sources: SourceEvidence[],
  proposedEdits: ProposedSnapshotEdit[],
): SourceReviewStatus {
  if (sources.length === 0) return "not-source-verified";
  if (proposedEdits.length > 0) return "partially-source-reviewed";
  if (sources.some((source) => source.supports.includes("reviewed-full-entry"))) return "source-reviewed";
  return "source-triaged";
}
