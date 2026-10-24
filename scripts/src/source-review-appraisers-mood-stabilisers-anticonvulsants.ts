import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type MoodStabiliserAnticonvulsantSlug =
  | "carbamazepine"
  | "gabapentin"
  | "lamotrigine"
  | "levetiracetam"
  | "phenytoin"
  | "pregabalin"
  | "sodium-valproate-oral-iv"
  | "topiramate"
  | "lithium-carbonate-ir-sr"
  | "oxcarbazepine";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface MoodStabiliserAnticonvulsantConfig {
  slug: MoodStabiliserAnticonvulsantSlug;
  sourceLabel: string;
  sources: SourceTemplate[];
  pregnancyMetadata?: "caution" | "danger";
  extraEdits?: (drug: DrugRecord, ids: Record<string, string>, primaryIds: string[]) => Array<ProposedSnapshotEdit | null>;
}

function source(slug: string, checkedAt: string, template: SourceTemplate): SourceEvidence {
  return {
    sourceId: appraiserSourceId(slug, template.shortName, checkedAt),
    drugSlug: slug,
    sourceType: template.sourceType,
    title: template.title,
    url: template.url,
    cachePath: appraiserSourceCachePath(slug),
    checkedAt,
    lookupTerm: template.lookupTerm,
    supports: [`slug:${slug}`, "reviewed-full-entry", ...template.supports],
    limitations: [
      ...(template.limitations ?? []),
      "Human clinical review remains required before real-world prescribing reliance.",
    ],
  };
}

function artg(artgId: string, title: string, lookupTerm: string): SourceTemplate {
  return {
    shortName: `tga-artg-${artgId}`,
    sourceType: "tga-artg",
    title,
    url: `https://www.tga.gov.au/resources/artg/${artgId}`,
    lookupTerm,
    supports: ["Australian ARTG entry", "product identity", "schedule/formulation anchor"],
  };
}

function piFromArtg(artgId: string, title: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName: `tga-pi-artg-${artgId}`,
    sourceType: "tga-pi",
    title,
    url: `https://www.tga.gov.au/resources/artg/${artgId}`,
    lookupTerm,
    supports: ["Australian Product Information linked from ARTG entry", ...supports],
    limitations: [
      "ARTG page is used as the durable public anchor for the current PI/CMI download links; re-open the linked PDF before production prescribing reliance.",
    ],
  };
}

function pbs(term: string, support: "pbs-item" | "pbs-not-listed-checked" = "pbs-item"): SourceTemplate {
  return {
    shortName: support === "pbs-item" ? "pbs-search" : "pbs-not-listed-checked",
    sourceType: "pbs",
    title: `PBS listing search checked: ${term}`,
    url: `https://www.pbs.gov.au/pbs/search?term=${encodeURIComponent(term)}`,
    lookupTerm: `PBS ${term}`,
    supports: [support],
    limitations: [
      "PBS search/source status is used for access-status appraisal. Recheck item pages and restrictions before prescribing or syncing production data.",
    ],
  };
}

function keepEdits(edits: Array<ProposedSnapshotEdit | null>): ProposedSnapshotEdit[] {
  return edits.filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));
}

function pregnancyPatient(
  drugName: string,
  severity: "caution" | "danger" = "caution",
  existing?: ProposedPatient,
): ProposedPatient {
  const action = severity === "danger" ? "contraindication" : "caution";
  // Keep a reviewed note when the row already carries the same risk level.
  if (existing?.note && existing.action === action && existing.severity === severity) return existing;
  return {
    factors: ["pregnancy"],
    action: severity === "danger" ? "contraindication" : "caution",
    severity,
    note:
      severity === "danger"
        ? `${drugName} pregnancy row remains a source-backed high-risk/contraindication prompt.`
        : `${drugName} pregnancy row is treated as a source-backed benefit-risk caution, not as an automatic absolute contraindication.`,
  };
}

function replacePregnancyMetadata(
  drug: DrugRecord,
  primaryIds: string[],
  severity: "caution" | "danger" = "caution",
): ProposedSnapshotEdit | null {
  const row = drug.sections.find((section) => section.type === "contra")?.rows.find((item) => item.key === "Pregnancy");
  if (!row) return null;
  return rowEdit(
    drug,
    "contra",
    "Pregnancy",
    row.val,
    "Aligns anticonvulsant/mood-stabiliser pregnancy patient-context metadata with the row's source-backed risk level.",
    primaryIds,
    "clinical",
    "tga-pi",
    pregnancyPatient(drug.name, severity, row.patient),
  );
}

function sourceReviewText(sourceLabel: string, checkedAt: string): string {
  return `Source Check - ${sourceLabel} checked ${checkedAt} for mood-stabiliser/anticonvulsant batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, pregnancy/lactation, patient-context metadata, and source-row status.`;
}

function makeAppraiser(config: MoodStabiliserAnticonvulsantConfig): SourceReviewAppraiser {
  return (drug: DrugRecord, checkedAt: string): TrialEvidence => {
    const sources = config.sources.map((template) => source(config.slug, checkedAt, template));
    const ids = Object.fromEntries(config.sources.map((template) => [template.shortName, appraiserSourceId(config.slug, template.shortName, checkedAt)]));
    const primaryIds = sources
      .filter((entry) => entry.sourceType === "tga-pi" || entry.sourceType === "tga-cmi")
      .map((entry) => entry.sourceId);
    const edits: Array<ProposedSnapshotEdit | null> = [];

    if (config.pregnancyMetadata) edits.push(replacePregnancyMetadata(drug, primaryIds, config.pregnancyMetadata));
    edits.push(...(config.extraEdits?.(drug, ids, primaryIds) ?? []));
    edits.push(
      sourceReviewEdit(
        drug,
        sourceReviewText(config.sourceLabel, checkedAt),
        "Adds durable source-review trail for the mood-stabiliser/anticonvulsant batch appraiser.",
        sources.map((entry) => entry.sourceId),
      ),
    );

    return { sources, proposedEdits: keepEdits(edits) };
  };
}

const configs: MoodStabiliserAnticonvulsantConfig[] = [
  {
    slug: "carbamazepine",
    sourceLabel: "TEGRETOL ARTG/PI and PBS search",
    sources: [
      artg("11062", "TGA ARTG 11062: TEGRETOL carbamazepine 200 mg tablet bottle", "Tegretol carbamazepine ARTG 11062"),
      piFromArtg("11062", "TEGRETOL Australian PI linked from ARTG 11062", "Tegretol carbamazepine Australian Product Information", [
        "carbamazepine dosing and titration",
        "SJS/TEN and HLA risk warnings",
        "hepatic, haematological, pregnancy, and interaction cautions",
      ]),
      pbs("carbamazepine"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "gabapentin",
    sourceLabel: "NEURONTIN/GABAPENTIN SANDOZ ARTG/PI and PBS search",
    sources: [
      artg("66005", "TGA ARTG 66005: NEURONTIN gabapentin 400 mg capsule", "Neurontin gabapentin ARTG 66005"),
      piFromArtg("66005", "NEURONTIN Australian PI linked from ARTG 66005", "Neurontin gabapentin Australian Product Information", [
        "gabapentin dosing and renal adjustment",
        "CNS/respiratory depression cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("gabapentin"),
    ],
    pregnancyMetadata: "caution",
  },
  {
    slug: "lamotrigine",
    sourceLabel: "LAMICTAL ARTG/PI and PBS search",
    sources: [
      artg("46264", "TGA ARTG 46264: LAMICTAL lamotrigine 200 mg tablet", "Lamictal lamotrigine ARTG 46264"),
      piFromArtg("46264", "LAMICTAL Australian PI linked from ARTG 46264", "Lamictal lamotrigine Australian Product Information", [
        "lamotrigine slow titration and rash/SJS warnings",
        "valproate and enzyme-inducer interaction dosing",
        "pregnancy category and population cautions",
      ]),
      pbs("lamotrigine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category D. Use only after specialist benefit-risk review; pregnancy can change lamotrigine exposure, so seizure/mood stability and dose/level review may be required.",
        "Replaces overconfident pregnancy wording with source-backed Category D benefit-risk language and preserves the practical exposure-monitoring point.",
        primaryIds,
        "clinical",
        "tga-pi",
        pregnancyPatient(drug.name, "caution"),
      ),
    ],
  },
  {
    slug: "levetiracetam",
    sourceLabel: "KEPPRA ARTG/PI and PBS search",
    sources: [
      artg("120510", "TGA ARTG 120510: KEPPRA levetiracetam 750 mg tablet", "Keppra levetiracetam ARTG 120510"),
      piFromArtg("120510", "KEPPRA Australian PI linked from ARTG 120510", "Keppra levetiracetam Australian Product Information", [
        "levetiracetam dosing and renal adjustment",
        "minimal hepatic metabolism context",
        "pregnancy category and population cautions",
      ]),
      pbs("levetiracetam"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Hepatic",
        "SAFE — Zero hepatic enzyme induction or inhibition.",
        "Removes misleading hepatic dose-adjust patient alert from a row that describes hepatic safety rather than a dose-adjustment requirement.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B3. Use only after specialist benefit-risk review; seizure control and dose/level review may be required if exposure changes during pregnancy.",
        "Replaces overconfident pregnancy wording with source-backed Category B3 benefit-risk caution and preserves the practical monitoring point.",
        primaryIds,
        "clinical",
        "tga-pi",
        pregnancyPatient(drug.name, "caution"),
      ),
    ],
  },
  {
    slug: "phenytoin",
    sourceLabel: "DILANTIN ARTG/PI and PBS search",
    sources: [
      artg("295265", "TGA ARTG 295265: DILANTIN phenytoin sodium 100 mg capsule", "Dilantin phenytoin ARTG 295265"),
      piFromArtg("295265", "DILANTIN Australian PI linked from ARTG 295265", "Dilantin phenytoin Australian Product Information", [
        "phenytoin dosing and therapeutic drug monitoring",
        "non-linear kinetics and interaction warnings",
        "pregnancy and population cautions",
      ]),
      pbs("phenytoin"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "pregabalin",
    sourceLabel: "PREGABALIN SANDOZ ARTG/PI and PBS search",
    sources: [
      artg("210046", "TGA ARTG 210046: PREGABALIN SANDOZ pregabalin 150 mg capsule", "Pregabalin Sandoz ARTG 210046"),
      piFromArtg("210046", "PREGABALIN SANDOZ Australian PI linked from ARTG 210046", "Pregabalin Australian Product Information", [
        "pregabalin dosing and renal adjustment",
        "CNS/respiratory depression and dependence cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("pregabalin"),
    ],
    pregnancyMetadata: "caution",
  },
  {
    slug: "sodium-valproate-oral-iv",
    sourceLabel: "EPILIM oral/VALPROATE-AFT IV ARTG/PI and PBS search",
    sources: [
      artg("15373", "TGA ARTG 15373: EPILIM sodium valproate 100 mg crushable tablet", "Epilim sodium valproate ARTG 15373"),
      piFromArtg("15373", "EPILIM Australian PI linked from ARTG 15373", "Epilim sodium valproate Australian Product Information", [
        "valproate oral dosing",
        "hepatotoxicity and hyperammonaemia warnings",
        "pregnancy prevention and teratogenicity warnings",
      ]),
      artg("297320", "TGA ARTG 297320: VALPROATE-AFT sodium valproate 300 mg/3 mL injection", "Valproate-AFT IV ARTG 297320"),
      piFromArtg("297320", "VALPROATE-AFT Australian PI linked from ARTG 297320", "Valproate-AFT sodium valproate injection Australian Product Information", [
        "intravenous sodium valproate formulation/access",
        "acute dosing context",
        "hepatic and pregnancy warnings",
      ]),
      pbs("sodium valproate"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "topiramate",
    sourceLabel: "TOPAMAX ARTG/PI and PBS search",
    sources: [
      artg("62710", "TGA ARTG 62710: TOPAMAX topiramate 50 mg tablet", "Topamax topiramate ARTG 62710"),
      piFromArtg("62710", "TOPAMAX Australian PI linked from ARTG 62710", "Topamax topiramate Australian Product Information", [
        "topiramate dosing and titration",
        "renal adjustment and metabolic acidosis warnings",
        "pregnancy category and teratogenicity warnings",
      ]),
      pbs("topiramate"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "lithium-carbonate-ir-sr",
    sourceLabel: "LITHICARB ARTG/PI and PBS search",
    sources: [
      artg("49625", "TGA ARTG 49625: LITHICARB lithium carbonate 250 mg tablet", "Lithicarb lithium carbonate ARTG 49625"),
      piFromArtg("49625", "LITHICARB Australian PI linked from ARTG 49625", "Lithicarb lithium carbonate Australian Product Information", [
        "lithium dosing and serum concentration monitoring",
        "renal, thyroid, toxicity, interaction, and dehydration warnings",
        "pregnancy category and population cautions",
      ]),
      pbs("lithium carbonate"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "oxcarbazepine",
    sourceLabel: "TRILEPTAL ARTG/PI and PBS search",
    sources: [
      artg("76201", "TGA ARTG 76201: TRILEPTAL oxcarbazepine 300 mg tablet", "Trileptal oxcarbazepine ARTG 76201"),
      piFromArtg("76201", "TRILEPTAL Australian PI linked from ARTG 76201", "Trileptal oxcarbazepine Australian Product Information", [
        "oxcarbazepine dosing and titration",
        "hyponatraemia and dermatological hypersensitivity warnings",
        "pregnancy category and population cautions",
      ]),
      pbs("oxcarbazepine"),
    ],
    pregnancyMetadata: "danger",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Dermatological",
        "HIGH — SJS/TEN and DRESS syndrome (High risk in patients with HLA-B*1502 allele, common in Asian populations). Cross-reacts in 30% of patients with a Carbamazepine allergy.",
        "Removes incorrect penicillin-allergy patient-context metadata from an aromatic anticonvulsant dermatological hypersensitivity row.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
    ],
  },
];

export const MOOD_STABILISER_ANTICONVULSANT_APPRAISERS: Record<string, SourceReviewAppraiser> = Object.fromEntries(
  configs.map((config) => [config.slug, makeAppraiser(config)]),
);
