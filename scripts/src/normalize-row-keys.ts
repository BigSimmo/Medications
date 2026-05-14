/**
 * normalize-row-keys.ts
 *
 * Normalises row key names in drug sections so they match the canonical sets
 * defined in EXPECTED_KEYS in check-drug-entry.ts.  Only the row key label is
 * changed — no clinical content (rowVal) is modified.
 *
 * Sections normalised:
 *
 *   form  (canonical: Brand Name | Strengths | Schedule | Schedule / Access | Formulation)
 *     "Brand Names"    → "Brand Name"       (327 rows — plural typo)
 *     "Prescribing & PBS" → "Schedule / Access" (326 rows — PBS access info)
 *     "Oral Routes"    → "Formulation"      (259 rows — oral route descriptions)
 *     "Parenteral"     → "Formulation"      (134 rows — parenteral route descriptions)
 *     "Topical Routes" → "Formulation"      (  8 rows)
 *     "Topical"        → "Formulation"      (  5 rows)
 *     "Routes"         → "Formulation"      (  2 rows)
 *     "Route"          → "Formulation"      (  1 row)
 *
 *   mon  (canonical: Baseline | Follow-up | Effectiveness | Adverse-effect | Escalation)
 *     "Bedside"        → "Baseline"         (302 rows — point-of-care = pre-treatment baseline)
 *     "Laboratory"     → "Follow-up"        (232 rows — lab panels = follow-up monitoring)
 *     "Cardiac"        → "Adverse-effect"   ( 41 rows — cardiac adverse-effect surveillance)
 *     "Imaging / Consults" → "Follow-up"   (  5 rows)
 *     "Neurological"   → "Follow-up"        (  1 row)
 *     "Surgery"        → "Follow-up"        (  1 row)
 *
 *   contra  (canonical: Absolute | Avoid | Cautions)
 *     "Allergy"        → "Avoid"            (  2 rows — allergy = avoid the drug)
 *     All remaining non-canonical population/condition keys → "Cautions"
 *       (Pregnancy, Renal Impairment, Hepatic Impairment, Elderly, Surgery, …)
 *
 *   dose  (canonical: Usual Range | Administration | Maximum Dose)
 *     Administrative synonyms that don't carry condition-specific meaning:
 *     "Administration Rule"  → "Administration"  (  1 row)
 *     "Initiation Protocol"  → "Administration"  (  1 row)
 *     "Missed Dose Rule"     → "Administration"  (  3 rows)
 *     "Application Metric"   → "Administration"  (  1 row)
 *     "Washout Period"       → "Administration"  (  3 rows)
 *     "Discontinuation"      → "Administration"  (  1 row)
 *     "Dose Adjustments"     → "Usual Range"     (  1 row)
 *     "Dose Reduction Criteria" → "Usual Range"  (  1 row)
 *     "Maintenance"          → "Usual Range"     (  6 rows — maintenance dose)
 *     "Maintenance Therapy"  → "Usual Range"     (  1 row)
 *     "Maintenance Prophylaxis" → "Usual Range"  (  1 row)
 *     "Oral Maintenance"     → "Usual Range"     (  1 row)
 *     "Initiation"           → "Usual Range"     (  3 rows — starting/initiation dose)
 *     Condition-specific keys (Renal Impairment, Hypertension, etc.) are left
 *     as-is — they carry clinical meaning that cannot be expressed in 3 labels.
 *     Those keys will continue to produce INFO advisories in check-drug-entry.
 *
 *   comp  (canonical: Pros | Cons)
 *     "Advantages"     → "Pros"             (  1 row)
 *     "Disadvantages"  → "Cons"             (  1 row)
 *     "Monitoring Burden" → "Cons"          (  1 row — monitoring burden is a con)
 *     "Overdose Profile"  → "Cons"          (  1 row — overdose risk is a con)
 *     "Adherence Fit"     → "Pros"          (  1 row — good adherence fit is a pro)
 *
 * Dry-run mode (default): prints every proposed change without writing.
 * Pass --apply to commit changes to the database.
 */

import { db, drugSections } from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";

const DRY_RUN = !process.argv.includes("--apply");

if (DRY_RUN) {
  console.log("DRY RUN — pass --apply to commit changes\n");
} else {
  console.log("APPLY MODE — writing changes to the database\n");
}

// ─── Rename map ────────────────────────────────────────────────────────────
// Each entry: { type, from (string or string[]), to }
// When `from` is an array, all listed keys in that section type are renamed
// to the same target in a single UPDATE.

const RENAMES: Array<{
  type: string;
  from: string | string[];
  to: string;
  note?: string;
}> = [
  // ── form ───────────────────────────────────────────────────────────────
  {
    type: "form",
    from: "Brand Names",
    to: "Brand Name",
    note: "plural → singular typo",
  },
  {
    type: "form",
    from: "Prescribing & PBS",
    to: "Schedule / Access",
    note: "PBS access information → Schedule / Access canonical",
  },
  {
    type: "form",
    from: ["Oral Routes", "Parenteral", "Topical Routes", "Topical", "Routes", "Route"],
    to: "Formulation",
    note: "route/delivery descriptions → Formulation canonical",
  },

  // ── mon ────────────────────────────────────────────────────────────────
  {
    type: "mon",
    from: "Bedside",
    to: "Baseline",
    note: "point-of-care monitoring → Baseline canonical",
  },
  {
    type: "mon",
    from: ["Laboratory", "Imaging / Consults", "Neurological", "Surgery"],
    to: "Follow-up",
    note: "ongoing monitoring panels → Follow-up canonical",
  },
  {
    type: "mon",
    from: "Cardiac",
    to: "Adverse-effect",
    note: "cardiac adverse-effect surveillance → Adverse-effect canonical",
  },

  // ── contra ─────────────────────────────────────────────────────────────
  {
    type: "contra",
    from: "Allergy",
    to: "Avoid",
    note: "allergy = avoid the drug",
  },
  {
    type: "contra",
    from: [
      "Pregnancy",
      "Pregnancy / Paeds",
      "Renal Impairment",
      "Hepatic Impairment",
      "Renal / Hepatic",
      "Renal & Hepatic",
      "Hepatic / Renal",
      "Elderly",
      "Elderly & Dementia",
      "Elderly & Frail",
      "Elderly / Frail",
      "Surgery",
      "Cardiovascular",
      "Ocular",
      "Psychiatric",
      "Asthma",
      "Respiratory",
      "Gastrointestinal",
      "Neurological",
      "Obesity",
      "Acute Gout",
      "Adrenaline Prep",
      "Age < 20",
      "Ambulatory Patients",
      "Chronic Pain",
      "Electrolytes",
      "Neutropenia",
      "Secondary Adrenal Failure",
      "Suicide Risk",
    ],
    to: "Cautions",
    note: "population/condition descriptors → Cautions canonical",
  },

  // ── dose ───────────────────────────────────────────────────────────────
  // Only administrative/procedural synonyms are mapped.  Condition-specific
  // keys (Renal Impairment, Hypertension, etc.) are left unchanged — they
  // carry clinical meaning that cannot be collapsed into three generic labels.
  {
    type: "dose",
    from: [
      "Administration Rule",
      "Initiation Protocol",
      "Missed Dose Rule",
      "Application Metric",
      "Washout Period",
      "Discontinuation",
    ],
    to: "Administration",
    note: "procedural/administrative dose instructions → Administration canonical",
  },
  {
    type: "dose",
    from: [
      "Dose Adjustments",
      "Dose Reduction Criteria",
      "Maintenance",
      "Maintenance Therapy",
      "Maintenance Prophylaxis",
      "Oral Maintenance",
      "Initiation",
    ],
    to: "Usual Range",
    note: "maintenance/initiation dose amounts → Usual Range canonical",
  },

  // ── comp ───────────────────────────────────────────────────────────────
  {
    type: "comp",
    from: ["Advantages", "Adherence Fit"],
    to: "Pros",
    note: "advantages/fit → Pros canonical",
  },
  {
    type: "comp",
    from: ["Disadvantages", "Monitoring Burden", "Overdose Profile"],
    to: "Cons",
    note: "disadvantages/burden/risk → Cons canonical",
  },
];

// ─── Main ──────────────────────────────────────────────────────────────────

async function run() {
  let totalRows = 0;

  for (const { type, from, to, note } of RENAMES) {
    const fromKeys = Array.isArray(from) ? from : [from];

    // Count matching rows.
    const rows = await db
      .select({ id: drugSections.id, rowKey: drugSections.rowKey })
      .from(drugSections)
      .where(
        and(
          eq(drugSections.sectionType, type),
          inArray(drugSections.rowKey, fromKeys),
        ),
      );

    if (rows.length === 0) {
      console.log(`[skip]     ${type} › ${fromKeys.join(" | ")} — no rows found`);
      continue;
    }

    // Group by original key for logging.
    const byKey = new Map<string, number>();
    for (const r of rows) {
      byKey.set(r.rowKey, (byKey.get(r.rowKey) ?? 0) + 1);
    }

    for (const [key, count] of byKey) {
      console.log(
        `[rename]   ${type} › "${key}" → "${to}"  (${count} row${count === 1 ? "" : "s"})${note ? `  — ${note}` : ""}`,
      );
    }

    totalRows += rows.length;

    if (!DRY_RUN) {
      await db
        .update(drugSections)
        .set({ rowKey: to })
        .where(
          and(
            eq(drugSections.sectionType, type),
            inArray(drugSections.rowKey, fromKeys),
          ),
        );
    }
  }

  console.log(
    `\nDone. ${DRY_RUN ? "[DRY RUN — no changes written]" : "[APPLIED]"}\n` +
    `  Total rows affected: ${totalRows}`,
  );
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
