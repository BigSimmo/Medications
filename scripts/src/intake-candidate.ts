/**
 * Reviewed data intake contract.
 *
 * This is the safety gate between raw source material and live app data.
 * A candidate can be drafted freely, but it cannot be applied unless it is
 * approved, sourced, schema-valid, and free of unresolved verification items.
 */
import { z } from "zod/v4";
import { drugCreateSchema, drugUpdateSchema } from "../../artifacts/api-server/src/drug-schema.js";
import { lintEntry, type Violation } from "./drug-contract.js";

export const candidateDecisionSchema = z.enum([
  "add",
  "add_after_rewrite",
  "merge_with_existing",
  "reject_duplicate",
  "reject_unsupported",
  "reject_low_value",
  "needs_human_review",
]);

export const candidateStatusSchema = z.enum(["draft", "needs_review", "approved", "rejected"]);
export const candidateRiskSchema = z.enum(["low", "medium", "high"]);
export const candidateConfidenceSchema = z.enum(["low", "medium", "high"]);

export const sourceReferenceSchema = z.object({
  title: z.string().min(1),
  origin: z.string().min(1),
  url: z.string().url().optional(),
  retrievedAt: z.string().optional(),
  excerpt: z.string().min(1).optional(),
});

export const appraisalScoreSchema = z.object({
  relevance: z.number().int().min(0).max(5),
  evidence: z.number().int().min(0).max(5),
  novelty: z.number().int().min(0).max(5),
  safety: z.number().int().min(0).max(5),
  clarity: z.number().int().min(0).max(5),
  structureFit: z.number().int().min(0).max(5),
  overall: z.number().int().min(0).max(5),
});

export const intakeCandidateSchema = z
  .object({
    candidateVersion: z.literal(1),
    status: candidateStatusSchema,
    decision: candidateDecisionSchema,
    target: z.object({
      mode: z.enum(["create", "update"]),
      id: z.number().int().positive().optional(),
      slug: z.string().min(1).optional(),
    }),
    source: z.object({
      title: z.string().min(1),
      submittedBy: z.string().min(1).optional(),
      submittedAt: z.string().min(1).optional(),
      rawSourcePath: z.string().min(1).optional(),
      summary: z.string().min(1).optional(),
      references: z.array(sourceReferenceSchema).default([]),
    }),
    appraisal: z.object({
      confidence: candidateConfidenceSchema,
      riskLevel: candidateRiskSchema,
      scores: appraisalScoreSchema,
      rationale: z.array(z.string().min(1)).default([]),
      risks: z.array(z.string().min(1)).default([]),
      requiredVerification: z.array(z.string().min(1)).default([]),
      decisionReason: z.string().min(1),
      reviewer: z.string().min(1).optional(),
      clinicalReviewer: z.string().min(1).optional(),
    }),
    payload: z.unknown().optional(),
  })
  .superRefine((candidate, ctx) => {
    const rejecting = candidate.decision.startsWith("reject_");
    const applying = ["add", "add_after_rewrite", "merge_with_existing"].includes(candidate.decision);

    if (rejecting && candidate.status !== "rejected") {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Rejected decisions must use status \"rejected\".",
      });
    }

    if (candidate.target.mode === "update" && !candidate.target.id && !candidate.target.slug) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: "Update candidates must include target.id or target.slug.",
      });
    }

    if (applying && !candidate.payload) {
      ctx.addIssue({
        code: "custom",
        path: ["payload"],
        message: "Add, rewrite, and merge decisions require a payload.",
      });
    }

    if (candidate.status === "approved" && !applying) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Only add, add_after_rewrite, or merge_with_existing candidates can be approved.",
      });
    }

    if (candidate.status === "approved" && candidate.source.references.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["source", "references"],
        message: "Approved clinical candidates need at least one source reference.",
      });
    }

    if (candidate.status === "approved" && candidate.appraisal.riskLevel === "high" && !candidate.appraisal.clinicalReviewer) {
      ctx.addIssue({
        code: "custom",
        path: ["appraisal", "clinicalReviewer"],
        message: "High-risk candidates need a named clinical reviewer before approval.",
      });
    }
  });

export type IntakeCandidate = z.infer<typeof intakeCandidateSchema>;

export interface CandidateFinding {
  level: "fail" | "warn" | "info";
  field: string;
  msg: string;
}

export interface CandidateValidationResult {
  candidate: IntakeCandidate | null;
  findings: CandidateFinding[];
  canApply: boolean;
}

function toFinding(v: Violation): CandidateFinding {
  return { level: "fail", field: `payload.${v.field}`, msg: v.msg };
}

function hasSourceSection(payload: unknown): boolean {
  const drug = payload as { sections?: Array<{ type?: string; rows?: unknown[] }> };
  return Array.isArray(drug.sections) && drug.sections.some((s) => s.type === "src" && Array.isArray(s.rows) && s.rows.length > 0);
}

export function validateIntakeCandidate(raw: unknown): CandidateValidationResult {
  const findings: CandidateFinding[] = [];
  const parsed = intakeCandidateSchema.safeParse(raw);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      findings.push({
        level: "fail",
        field: issue.path.join(".") || "<root>",
        msg: issue.message,
      });
    }
    return { candidate: null, findings, canApply: false };
  }

  const candidate = parsed.data;
  const applying = ["add", "add_after_rewrite", "merge_with_existing"].includes(candidate.decision);

  if (applying && candidate.payload) {
    const payloadSchema = candidate.target.mode === "create" ? drugCreateSchema : drugUpdateSchema;
    const payloadResult = payloadSchema.safeParse(candidate.payload);
    if (!payloadResult.success) {
      for (const issue of payloadResult.error.issues) {
        findings.push({
          level: "fail",
          field: `payload.${issue.path.join(".") || "<root>"}`,
          msg: issue.message,
        });
      }
    } else {
      findings.push(...lintEntry(candidate.payload).map(toFinding));
    }
  }

  if (candidate.status === "approved") {
    if (candidate.appraisal.confidence === "low") {
      findings.push({
        level: "fail",
        field: "appraisal.confidence",
        msg: "Low-confidence candidates cannot be applied.",
      });
    }
    if (candidate.appraisal.scores.overall < 3) {
      findings.push({
        level: "fail",
        field: "appraisal.scores.overall",
        msg: "Overall appraisal score must be at least 3/5 before approval.",
      });
    }
    if (candidate.appraisal.requiredVerification.length > 0) {
      findings.push({
        level: "fail",
        field: "appraisal.requiredVerification",
        msg: "Resolve required verification items before applying.",
      });
    }
    if (candidate.payload && !hasSourceSection(candidate.payload)) {
      findings.push({
        level: "fail",
        field: "payload.sections",
        msg: "Approved payloads must include a source section (type \"src\").",
      });
    }
  }

  if (candidate.status !== "approved" && applying) {
    findings.push({
      level: "warn",
      field: "status",
      msg: "Candidate is not approved, so it can be validated but not applied.",
    });
  }

  const canApply =
    candidate.status === "approved" &&
    applying &&
    candidate.payload !== undefined &&
    !findings.some((f) => f.level === "fail");

  return { candidate, findings, canApply };
}
