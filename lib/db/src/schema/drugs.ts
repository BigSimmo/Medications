import { pgTable, serial, text, integer, index, jsonb } from "drizzle-orm/pg-core";

export const drugs = pgTable(
  "drugs",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    class: text("class").notNull(),
    subclass: text("subclass").notNull(),
    category: text("category").notNull(),
    accent: text("accent").notNull(),
    tag: text("tag").notNull(),
    schedule: text("schedule").notNull(),
  },
  (t) => [index("drugs_name_idx").on(t.name), index("drugs_category_idx").on(t.category)],
);

export const drugStats = pgTable(
  "drug_stats",
  {
    id: serial("id").primaryKey(),
    drugId: integer("drug_id")
      .notNull()
      .references(() => drugs.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    value: text("value").notNull(),
    cls: text("cls").notNull().default(""),
    flag: text("flag").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("drug_stats_drug_id_idx").on(t.drugId)],
);

export const drugSections = pgTable(
  "drug_sections",
  {
    id: serial("id").primaryKey(),
    drugId: integer("drug_id")
      .notNull()
      .references(() => drugs.id, { onDelete: "cascade" }),
    sectionTitle: text("section_title").notNull(),
    sectionType: text("section_type").notNull(),
    sectionSort: integer("section_sort").notNull().default(0),
    rowKey: text("row_key").notNull(),
    rowVal: text("row_val").notNull(),
    rowTags: text("row_tags").array().notNull().default([]),
    rowPatient: jsonb("row_patient").$type<Record<string, unknown> | null>().default(null),
    rowSort: integer("row_sort").notNull().default(0),
  },
  (t) => [index("drug_sections_drug_id_idx").on(t.drugId)],
);

export const drugQuick = pgTable(
  "drug_quick",
  {
    id: serial("id").primaryKey(),
    drugId: integer("drug_id")
      .notNull()
      .references(() => drugs.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    value: text("value").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("drug_quick_drug_id_idx").on(t.drugId)],
);

export type Drug = typeof drugs.$inferSelect;
export type DrugStat = typeof drugStats.$inferSelect;
export type DrugSection = typeof drugSections.$inferSelect;
export type DrugQuick = typeof drugQuick.$inferSelect;
