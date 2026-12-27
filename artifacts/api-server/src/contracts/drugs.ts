import { z } from "zod/v4";

import {
  drugCreateSchema,
  drugUpdateSchema,
  patientMetadataSchema,
  sectionRowSchema,
  sectionSchema,
  statSchema,
  type DrugCreateInput,
  type DrugUpdateInput,
} from "../drug-schema.js";

export const drugListItemSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
  class: z.string().trim().min(1),
  subclass: z.string().trim().min(1),
  category: z.string().trim().min(1),
  accent: z.string().trim().min(1),
  tag: z.string().trim().min(1),
  schedule: z.string().trim().min(1),
});

export const sourceReviewPayloadSchema = z.object({
  state: z.enum(["reviewed", "caution", "unknown", "missing"]),
  confidence: z.enum(["high", "caution", "unknown"]),
  checkedAt: z.string().nullable(),
  checkedAtText: z.string(),
  label: z.string(),
  detail: z.string(),
});

export const drugListItemWithSourceReviewSchema = drugListItemSchema.extend({
  sourceReview: sourceReviewPayloadSchema.optional(),
});

export const getDrugsResponseSchema = z.array(drugListItemWithSourceReviewSchema);

export const getDrugCategoriesResponseSchema = z.array(
  z.object({
    category: z.string().trim().min(1),
    drugs: z.array(
      drugListItemWithSourceReviewSchema.extend({
        indications: z.array(z.string()),
        summary: z.string().nullable(),
      }),
    ),
  }),
);

export const drugSectionRowResponseSchema = sectionRowSchema.extend({
  patient: patientMetadataSchema.optional(),
});

export const drugSectionResponseSchema = sectionSchema.extend({
  rows: z.array(drugSectionRowResponseSchema).min(1),
});

export const getDrugResponseSchema = drugListItemSchema.extend({
  sourceReview: sourceReviewPayloadSchema.optional(),
  stats: z.array(statSchema),
  sections: z.array(drugSectionResponseSchema),
  quick: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
    }),
  ).nullable(),
});

export const drugWriteResultSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
});

export const apiErrorResponseSchema = z.object({
  error: z.string().trim().min(1),
  fields: z.record(z.string(), z.array(z.string())).optional(),
});

// PostgreSQL serial IDs are positive signed 32-bit integers.
export function validDrugIdentifier(id: string): boolean {
  return !/^\d+$/.test(id) || (Number(id) > 0 && Number(id) <= 2_147_483_647);
}

export const drugIdParamsSchema = z.object({
  id: z.string().trim().min(1).refine(validDrugIdentifier),
});

export const numericDrugIdParamsSchema = z.object({
  id: z.string().trim().regex(/^\d+$/).refine(validDrugIdentifier),
});

export type DrugCreateRequest = DrugCreateInput;
export type DrugUpdateRequest = DrugUpdateInput;
export type DrugIdParams = z.infer<typeof drugIdParamsSchema>;
export type DrugNumericIdParams = z.infer<typeof numericDrugIdParamsSchema>;
export type DrugListItem = z.infer<typeof drugListItemSchema>;
export type DrugListItemWithSourceReview = z.infer<typeof drugListItemWithSourceReviewSchema>;
export type DrugCategoryItem = z.infer<typeof getDrugCategoriesResponseSchema>[number]["drugs"][number];
export type DrugCategoriesResponse = z.infer<typeof getDrugCategoriesResponseSchema>;
export type GetDrugResponse = z.infer<typeof getDrugResponseSchema>;
export type DrugWriteResult = z.infer<typeof drugWriteResultSchema>;

export {
  drugCreateSchema,
  drugUpdateSchema,
};
