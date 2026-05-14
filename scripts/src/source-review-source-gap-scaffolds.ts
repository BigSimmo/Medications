import type { PublicSourceType } from "./source-review-policy.js";

export interface SourceGapScaffoldSource {
  sourceId: string;
  sourceType: PublicSourceType;
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations: string[];
}

export interface SourceGapScaffold {
  slug: string;
  group: string;
  blocker: string;
  nextRequiredSources: string[];
  sources: SourceGapScaffoldSource[];
}

const commonLimitations = [
  "Source-gap scaffold only. This record must not be used to change clinical or regulatory content.",
  "Human clinical review remains required before real-world prescribing reliance.",
];

export const SOURCE_GAP_SCAFFOLDS: Record<string, SourceGapScaffold> = {
  alimemazine: {
    slug: "alimemazine",
    group: "sedatives-acute-calming",
    blocker:
      "Alimemazine has public Australian patient-facing medicine information, but exact current ARTG/product-status evidence is still required before registering a clinical appraiser.",
    nextRequiredSources: [
      "Record an exact current TGA ARTG/product-status source for Vallergan or the relevant alimemazine product.",
      "If exact current ARTG evidence confirms supply, convert this scaffold into a curated appraiser and review the full entry.",
    ],
    sources: [
      {
        sourceId: "alimemazine-tga-cmi-vallergan",
        sourceType: "tga-cmi",
        title: "VALLERGAN alimemazine Consumer Medicine Information",
        url: "https://www.ebs.tga.gov.au/ebs/picmi/picmirepository.nsf/pdf?OpenAgent=&id=CP-2011-CMI-01861-3",
        lookupTerm: "Vallergan alimemazine Australian Consumer Medicine Information",
        supports: ["slug:alimemazine", "Australian patient-facing medicine information", "alimemazine source-gap context"],
        limitations: [
          ...commonLimitations,
          "CMI alone does not satisfy current Australian product-status evidence for registering a clinical appraiser.",
        ],
      },
      {
        sourceId: "alimemazine-pbs-not-listed-checked",
        sourceType: "pbs",
        title: "PBS search checked: alimemazine",
        url: "https://www.pbs.gov.au/pbs/search?term=Alimemazine",
        lookupTerm: "PBS alimemazine",
        supports: ["slug:alimemazine", "pbs-not-listed-checked"],
        limitations: [...commonLimitations, "No PBS item is inferred from this scaffold; recheck PBS before access-status edits."],
      },
    ],
  },
  levomepromazine: {
    slug: "levomepromazine",
    group: "sedatives-acute-calming",
    blocker:
      "Levomepromazine has historical/cancellation and no-current-trade-product evidence, but no exact current public Australian PI/CMI source suitable for clinical edits.",
    nextRequiredSources: [
      "Record an exact current Australian PI or CMI if levomepromazine supply changes.",
      "Record exact PBS item/restriction evidence or pbs-not-listed-checked before any access wording changes.",
    ],
    sources: [
      {
        sourceId: "levomepromazine-tga-cancellation-nozinan",
        sourceType: "tga-artg",
        title: "TGA cancellation record: NOZINAN levomepromazine",
        url: "https://www.tga.gov.au/resources/cancellations-by-sponsors/nozinan-levomepromazine-maleate-25mg-tablet-blister-pack-cancelled-under-s30-1-c",
        lookupTerm: "Nozinan levomepromazine TGA cancellation",
        supports: ["slug:levomepromazine", "historical Australian product identity", "Australian availability/source-gap context"],
        limitations: [...commonLimitations, "Cancelled ARTG/source-status evidence cannot support current clinical dosing or safety rewrites."],
      },
      {
        sourceId: "levomepromazine-healthdirect-no-current-products",
        sourceType: "australian-guideline",
        title: "healthdirect levomepromazine active ingredient page",
        url: "https://www.healthdirect.gov.au/medicines/medicinal-product/aht,415101000168109/levomepromazine",
        lookupTerm: "healthdirect levomepromazine no current trade products",
        supports: ["slug:levomepromazine", "no current trade product context"],
        limitations: [...commonLimitations, "healthdirect status context is not a substitute for current Australian PI/CMI evidence."],
      },
      {
        sourceId: "levomepromazine-pbs-not-listed-checked",
        sourceType: "pbs",
        title: "PBS search checked: levomepromazine",
        url: "https://www.pbs.gov.au/pbs/search?term=Levomepromazine",
        lookupTerm: "PBS levomepromazine",
        supports: ["slug:levomepromazine", "pbs-not-listed-checked"],
        limitations: [...commonLimitations, "No PBS item is inferred from this scaffold; recheck PBS before access-status edits."],
      },
    ],
  },
  edoxaban: {
    slug: "edoxaban",
    group: "high-risk-general",
    blocker:
      "Edoxaban has no exact public Australian ARTG, PI/CMI, or PBS evidence in the current source pack. International Lixiana sources must not be used for Australian regulatory or dosing edits.",
    nextRequiredSources: [
      "Record exact Australian ARTG/product identity if edoxaban becomes available in Australia.",
      "Record exact Australian PI/CMI before any dose, renal/hepatic, contraindication, bleeding-risk, pregnancy/lactation, or interaction changes.",
      "Record exact PBS item/restriction evidence or pbs-not-listed-checked before any access wording changes.",
    ],
    sources: [
      {
        sourceId: "edoxaban-tga-search-no-exact-australian-product",
        sourceType: "tga-artg",
        title: "TGA search checked: edoxaban",
        url: "https://www.tga.gov.au/search?keywords=Edoxaban",
        lookupTerm: "TGA ARTG edoxaban Lixiana Australia",
        supports: ["slug:edoxaban", "Australian source-gap context"],
        limitations: [
          ...commonLimitations,
          "Search/non-availability evidence only. Exact ARTG entry was not recorded; do not use international Lixiana sources for Australian edits.",
        ],
      },
      {
        sourceId: "edoxaban-pbs-not-listed-checked",
        sourceType: "pbs",
        title: "PBS search checked: edoxaban",
        url: "https://www.pbs.gov.au/pbs/search?term=Edoxaban",
        lookupTerm: "PBS edoxaban Lixiana",
        supports: ["slug:edoxaban", "pbs-not-listed-checked"],
        limitations: [...commonLimitations, "PBS non-listing/search context cannot support clinical edits."],
      },
    ],
  },
};

export function getSourceGapScaffold(slug: string): SourceGapScaffold | undefined {
  return SOURCE_GAP_SCAFFOLDS[slug];
}

export function hasSourceGapScaffold(slug: string): boolean {
  return Boolean(getSourceGapScaffold(slug));
}
