/**
 * Shared Zod schemas for drug entries.
 *
 * This file has NO Express, DB, or other heavy dependencies — it exists so
 * both the API routes (src/routes/drugs.ts) and offline tooling (scripts/)
 * can import the EXACT same schema object with no drift possible.
 */
import { z } from "zod/v4";

export const hexColorRegex = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/;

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

export const drugCreateSchema = z.object({
  name: z.string().min(1),
  class: z.string().min(1),
  subclass: z.string().min(1),
  category: z.string().min(1),
  accent: z
    .string()
    .regex(hexColorRegex, "accent must be a valid hex colour (e.g. #abc or #aabbcc)"),
  tag: z.string().min(1),
  schedule: z.string().min(1),
  stats: z.array(statSchema).max(4, "stats may contain at most 4 tiles").optional(),
  sections: z.array(sectionSchema).optional(),
  quick: z.array(quickSchema).max(11, "quick may contain at most 11 rows").optional(),
});

export const drugUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  class: z.string().min(1).optional(),
  subclass: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  accent: z
    .string()
    .regex(hexColorRegex, "accent must be a valid hex colour (e.g. #abc or #aabbcc)")
    .optional(),
  tag: z.string().min(1).optional(),
  schedule: z.string().min(1).optional(),
  stats: z.array(statSchema).max(4, "stats may contain at most 4 tiles").optional(),
  sections: z.array(sectionSchema).optional(),
  quick: z.array(quickSchema).max(11, "quick may contain at most 11 rows").optional(),
});

export type DrugCreateInput = z.infer<typeof drugCreateSchema>;
export type DrugUpdateInput = z.infer<typeof drugUpdateSchema>;
