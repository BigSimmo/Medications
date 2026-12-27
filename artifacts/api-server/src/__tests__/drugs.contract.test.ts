import { describe, expect, it } from "vitest";

import {
  apiErrorResponseSchema,
  drugWriteResultSchema,
  drugIdParamsSchema,
  getDrugsResponseSchema,
  getDrugCategoriesResponseSchema,
  numericDrugIdParamsSchema,
  getDrugResponseSchema,
} from "../contracts/drugs.js";

describe("drug API contracts", () => {
  it("validates numeric and general id params", () => {
    for (const schema of [drugIdParamsSchema, numericDrugIdParamsSchema]) {
      expect(schema.safeParse({ id: "2147483647" }).success).toBe(true);
      expect(schema.safeParse({ id: "2147483648" }).success).toBe(false);
      expect(schema.safeParse({ id: "0" }).success).toBe(false);
    }
    expect(drugIdParamsSchema.safeParse({ id: "lisinopril" }).success).toBe(true);
    expect(drugIdParamsSchema.safeParse({ id: "" }).success).toBe(false);
    expect(drugIdParamsSchema.safeParse({ id: 1 }).success).toBe(false);

    expect(drugIdParamsSchema.parse({ id: "007" })).toEqual({ id: "007" });
    expect(numericDrugIdParamsSchema.safeParse({ id: "0123" }).success).toBe(true);
    expect(numericDrugIdParamsSchema.safeParse({ id: "12a3" }).success).toBe(false);
  });

  it("validates API error payloads and collects optional fields", () => {
    expect(apiErrorResponseSchema.safeParse({ error: "Missing drug" }).success).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        error: "Bad request",
        fields: { field: ["is required"] },
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({ fields: { field: ["missing"] } }).success,
    ).toBe(false);
  });

  it("validates full drug response payload shape", () => {
    const payload = {
      id: 12,
      slug: "lisinopril",
      name: "Lisinopril",
      class: "ACE Inhibitor",
      subclass: "Antihypertensive",
      category: "Cardiology",
      accent: "#00AAFF",
      tag: "ACE",
      schedule: "S4",
      stats: [
        {
          label: "Onset",
          value: "1 hour",
          cls: "normal",
          flag: "",
        },
      ],
      sections: [
        {
          title: "Dosing",
          type: "table",
          rows: [
            {
              key: "Adult",
              val: "10mg",
              tags: ["renal"],
            },
          ],
        },
      ],
      quick: [{ label: "Route", value: "Oral" }],
    };

    expect(getDrugResponseSchema.safeParse(payload).success).toBe(true);
  });

  it("validates drug list payload arrays", () => {
    expect(
      getDrugsResponseSchema.safeParse([
        {
          id: 1,
          slug: "lisinopril",
          name: "Lisinopril",
          class: "ACE Inhibitor",
          subclass: "Sub",
          category: "Cardiology",
          accent: "#00AAFF",
          tag: "ACE",
          schedule: "S4",
        },
      ]).success,
    ).toBe(true);
    expect(
      getDrugsResponseSchema.safeParse([{ id: 0, slug: "a", name: "a", class: "a", subclass: "a", category: "a", accent: "#000", tag: "a", schedule: "a" }])
        .success,
    ).toBe(false);
  });

  it("validates drug category payload shape", () => {
    expect(
      getDrugCategoriesResponseSchema.safeParse([
        {
          category: "Cardiology",
          drugs: [
            {
              id: 1,
              slug: "lisinopril",
              name: "Lisinopril",
              class: "ACE Inhibitor",
              subclass: "Sub",
              category: "Cardiology",
              accent: "#00AAFF",
              tag: "ACE",
              schedule: "S4",
              indications: ["hypertension"],
              summary: "Brief summary",
            },
          ],
        },
      ]).success,
    ).toBe(true);
    expect(
      getDrugCategoriesResponseSchema.safeParse([
        { category: "Cardiology", drugs: [{ id: 1 }] },
      ]).success,
    ).toBe(false);
  });

  it("validates drug write result payload shape", () => {
    expect(drugWriteResultSchema.safeParse({ id: 1, slug: "lisinopril", name: "Lisinopril" }).success).toBe(true);
    expect(drugWriteResultSchema.safeParse({ id: 0, slug: "a", name: "a" }).success).toBe(false);
  });
});
