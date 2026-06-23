/**
 * Shared Zod schemas for drug entries.
 *
 * This file has NO Express, DB, or other heavy dependencies — it exists so
 * both the API routes (src/routes/drugs.ts) and offline tooling (scripts/)
 * can import the EXACT same schema object with no drift possible.
 */
import { z } from "zod/v4";

export const hexColorRegex = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/;

// ─── Schema caps — exported so tooling can import them without regex parsing ──

/** Maximum number of stat tiles per drug entry. */
export const STAT_CAP = 4;

/** Maximum number of Quick Prescribing Card rows per drug entry. */
export const QUICK_CAP = 11;

// ─── Accent colour palette ────────────────────────────────────────────────────
// Mirrors the C_* constants in artifacts/api-server/static/drug-guide.js.
// Update both files when the palette changes, then run:
//   pnpm --filter @workspace/scripts run check-drug-guide-sync
// to verify they remain in sync.

export const ACCENT_PALETTE = [
  "#2563eb", // C_FGA  — First-gen antipsychotic
  "#059669", // C_SGA  — Second-gen antipsychotic
  "#0d9488", // C_LAI  — Long-acting injectable antipsychotic
  "#0891b2", // C_MOOD — Mood stabiliser / Nutritional
  "#7c3aed", // C_AD   — Antidepressant
  "#6366f1", // C_SED  — Sedative / hypnotic
  "#d97706", // C_ADJ  — Adjunct
  "#e11d48", // C_EMERG — Emergency / reversal agent
  "#475569", // C_MED  — General medical
  "#ea580c", // C_INFECT — Anti-infective
  "#be123c", // C_ANALGESIA — Analgesic / opioid
  "#0284c7", // C_CV   — Cardiovascular
  "#b45309", // C_GI   — Gastrointestinal
  "#16a34a", // C_ENDO — Endocrine
  "#dc2626", // Addiction medicine (OST, AUD, naloxone) — no C_* constant
] as const;

type AccentPaletteHex = (typeof ACCENT_PALETTE)[number];

const ACCENT_PALETTE_SET = new Set<string>(ACCENT_PALETTE);

function isAccentHex(value: string): value is AccentPaletteHex {
  return ACCENT_PALETTE_SET.has(value.toLowerCase());
}

export const patientFactorSchema = z.enum([
  "renal",
  "pregnancy",
  "lactation",
  "hepatic",
  "elderly",
  "paediatric",
  "qtc",
  "allergy-pcn",
  "allergy-sulfa",
  "allergy-nsaid",
  "allergy-ceph",
  "allergy-macrolide",
  "allergy-fluoro",
]);

export const patientActionSchema = z.enum([
  "contraindication",
  "dose-adjust",
  "monitor",
  "caution",
  "info",
]);

export const patientSeveritySchema = z.enum(["danger", "caution", "info"]);

const numericThresholdSchema = z.object({
  lt: z.number().optional(),
  lte: z.number().optional(),
  gt: z.number().optional(),
  gte: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

export const patientMatchSchema = z.object({
  egfr: numericThresholdSchema.optional(),
  crcl: numericThresholdSchema.optional(),
  scr: numericThresholdSchema.optional(),
  age: numericThresholdSchema.optional(),
  qtc: numericThresholdSchema.optional(),
  hepatic: z.array(z.enum(["mild", "moderate", "severe"])).optional(),
});

export const patientMetadataSchema = z.object({
  factors: z.array(patientFactorSchema).min(1),
  action: patientActionSchema,
  severity: patientSeveritySchema,
  match: patientMatchSchema.optional(),
  note: z.string().min(1).optional(),
});

export const statSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  cls: z.string().optional(),
  flag: z.string().optional(),
});

export const sectionRowSchema = z.object({
  key: z.string().min(1),
  val: z.string().min(1),
  tags: z.array(z.string()).optional(),
  patient: patientMetadataSchema.optional(),
});

export const sectionSchema = z.object({
  title: z.string().min(1),
  type: z.string().min(1),
  rows: z.array(sectionRowSchema).min(1),
});

export const quickSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
});

// ─── Accent field validator ───────────────────────────────────────────────────
// Two-stage check: first validate hex format, then enforce palette membership.
// Palette values are listed in ACCENT_PALETTE above. Clear error messages help
// API consumers identify which values are permitted.

const accentHexField = z
  .string()
  .regex(hexColorRegex, "accent must be a valid hex colour (e.g. #abc or #aabbcc)")
  .refine(isAccentHex, {
    message: `accent must be one of the renderer palette colours: ${ACCENT_PALETTE.join(", ")}`,
  });

export const drugCreateSchema = z.object({
  name: z.string().min(1),
  class: z.string().min(1),
  subclass: z.string().min(1),
  category: z.string().min(1),
  accent: accentHexField,
  tag: z.string().min(1),
  schedule: z.string().min(1),
  stats: z
    .array(statSchema)
    .max(STAT_CAP, `stats may contain at most ${STAT_CAP} tiles`)
    .optional(),
  sections: z.array(sectionSchema).optional(),
  quick: z
    .array(quickSchema)
    .max(QUICK_CAP, `quick may contain at most ${QUICK_CAP} rows`)
    .optional(),
});

export const drugUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  class: z.string().min(1).optional(),
  subclass: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  accent: accentHexField.optional(),
  tag: z.string().min(1).optional(),
  schedule: z.string().min(1).optional(),
  stats: z
    .array(statSchema)
    .max(STAT_CAP, `stats may contain at most ${STAT_CAP} tiles`)
    .optional(),
  sections: z.array(sectionSchema).optional(),
  quick: z
    .array(quickSchema)
    .max(QUICK_CAP, `quick may contain at most ${QUICK_CAP} rows`)
    .optional(),
});

export type DrugCreateInput = z.infer<typeof drugCreateSchema>;
export type DrugUpdateInput = z.infer<typeof drugUpdateSchema>;
