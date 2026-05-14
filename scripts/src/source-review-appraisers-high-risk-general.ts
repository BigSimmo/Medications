import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type HighRiskGeneralSlug =
  | "buprenorphine-patch"
  | "fentanyl"
  | "hydromorphone-ir-iv"
  | "morphine-ir-iv"
  | "morphine-sr-mr"
  | "oxycodone-ir"
  | "oxycodone-sr-mr"
  | "tapentadol-sr"
  | "tramadol-ir"
  | "codeine"
  | "amiodarone"
  | "digoxin"
  | "flecainide"
  | "sotalol"
  | "glyceryl-trinitrate-gtn"
  | "apixaban"
  | "rivaroxaban"
  | "dabigatran"
  | "warfarin-vka"
  | "warfarin-anticoagulant"
  | "enoxaparin"
  | "dalteparin"
  | "edoxaban"
  | "heparin-iv-sc"
  | "aspirin"
  | "clopidogrel"
  | "ticagrelor"
  | "dipyridamole"
  | "tranexamic-acid"
  | "gentamicin"
  | "amikacin"
  | "aztreonam"
  | "fluconazole"
  | "ciprofloxacin"
  | "vancomycin"
  | "nitrofurantoin"
  | "trimethoprim"
  | "nystatin"
  | "clotrimazole"
  | "aciclovir"
  | "oseltamivir"
  | "valaciclovir"
  | "clindamycin"
  | "co-trimoxazole"
  | "colistin"
  | "cefazolin"
  | "cefepime"
  | "ceftriaxone"
  | "cefuroxime"
  | "cephalexin"
  | "azithromycin"
  | "clarithromycin"
  | "erythromycin"
  | "minocycline"
  | "roxithromycin"
  | "ertapenem"
  | "meropenem"
  | "metronidazole"
  | "moxifloxacin"
  | "norfloxacin"
  | "amoxicillin"
  | "amoxicillin-clavulanate"
  | "benzathine-benzylpenicillin"
  | "dicloxacillin"
  | "flucloxacillin"
  | "phenoxymethylpenicillin"
  | "piperacillin-tazobactam"
  | "doxycycline"
  | "fosfomycin"
  | "dulaglutide"
  | "exenatide"
  | "semaglutide"
  | "humalog-mix-25-50"
  | "insulin-aspart"
  | "insulin-degludec"
  | "insulin-detemir"
  | "insulin-glargine"
  | "insulin-glulisine"
  | "insulin-lispro"
  | "novomix-30"
  | "acarbose"
  | "dapagliflozin"
  | "empagliflozin"
  | "gliclazide"
  | "glipizide"
  | "linagliptin"
  | "metformin"
  | "sitagliptin"
  | "dexamethasone"
  | "fludrocortisone"
  | "hydrocortisone"
  | "methylprednisolone"
  | "prednisolone"
  | "prednisone"
  | "acetylcysteine"
  | "flumazenil"
  | "naloxone";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface HighRiskGeneralConfig {
  slug: HighRiskGeneralSlug;
  sourceLabel: string;
  sources: SourceTemplate[];
  pregnancy?: "caution" | "danger" | "info";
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
      "ARTG page is used as the durable public anchor for current PI/CMI download links; re-open the linked PDF before production prescribing reliance.",
    ],
  };
}

function cmiFromUrl(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-cmi",
    title,
    url,
    lookupTerm,
    supports: ["Australian Consumer Medicine Information", ...supports],
    limitations: [
      "CMI is used where a current public PI was not identified; re-open the linked CMI and relevant ARTG page before production prescribing reliance.",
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

function directSource(
  shortName: string,
  sourceType: SourceEvidence["sourceType"],
  title: string,
  url: string,
  lookupTerm: string,
  supports: string[],
  limitations: string[] = [],
): SourceTemplate {
  return { shortName, sourceType, title, url, lookupTerm, supports, limitations };
}

function keepEdits(edits: Array<ProposedSnapshotEdit | null>): ProposedSnapshotEdit[] {
  return edits.filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));
}

function patient(
  factors: ProposedPatient["factors"],
  action: ProposedPatient["action"],
  severity: ProposedPatient["severity"],
  note: string,
  match?: ProposedPatient["match"],
): ProposedPatient {
  return { factors, action, severity, ...(match ? { match } : {}), note };
}

function pregnancyPatient(drugName: string, severity: "caution" | "danger" | "info"): ProposedPatient {
  return {
    factors: ["pregnancy"],
    action: severity === "danger" ? "contraindication" : severity === "info" ? "info" : "caution",
    severity,
    note:
      severity === "danger"
        ? `${drugName} pregnancy row remains a source-backed high-risk/contraindication prompt.`
        : severity === "info"
          ? `${drugName} pregnancy row is informational; it should not trigger an automatic contraindication alert.`
          : `${drugName} pregnancy row is treated as a source-backed benefit-risk caution, not as an automatic absolute contraindication.`,
  };
}

function pregnancyEdit(
  drug: DrugRecord,
  primaryIds: string[],
  severity: "caution" | "danger" | "info",
): ProposedSnapshotEdit | null {
  const row = drug.sections.find((section) => section.type === "contra")?.rows.find((item) => item.key === "Pregnancy");
  if (!row) return null;
  return rowEdit(
    drug,
    "contra",
    "Pregnancy",
    row.val,
    "Aligns opioid pregnancy patient-context metadata with the row's source-backed risk level.",
    primaryIds,
    "clinical",
    "tga-pi",
    pregnancyPatient(drug.name, severity),
  );
}

function makeAppraiser(config: HighRiskGeneralConfig): SourceReviewAppraiser {
  return (drug: DrugRecord, checkedAt: string): TrialEvidence => {
    const sources = config.sources.map((template) => source(config.slug, checkedAt, template));
    const ids = Object.fromEntries(config.sources.map((template) => [template.shortName, appraiserSourceId(config.slug, template.shortName, checkedAt)]));
    const primaryIds = sources
      .filter((entry) => entry.sourceType === "tga-pi" || entry.sourceType === "tga-cmi")
      .map((entry) => entry.sourceId);
    const allIds = sources.map((entry) => entry.sourceId);
    const edits: Array<ProposedSnapshotEdit | null> = [];

    if (config.pregnancy) edits.push(pregnancyEdit(drug, primaryIds, config.pregnancy));
    edits.push(...(config.extraEdits?.(drug, ids, primaryIds) ?? []));
    edits.push(
      sourceReviewEdit(
        drug,
        `Source Check - ${config.sourceLabel} checked ${checkedAt} for high-risk opioid/general batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, pregnancy/lactation, patient-context metadata, and source-row status.`,
        "Adds durable source-review trail for the high-risk general opioid appraiser.",
        allIds,
      ),
    );

    return {
      sources,
      proposedEdits: keepEdits(edits),
    };
  };
}

const opioidSupports = [
  "opioid indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "respiratory depression and CNS depressant warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

const cardiovascularSupports = [
  "cardiovascular indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "QTc/bradycardia/hypotension and interaction warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

const anticoagulantSupports = [
  "anticoagulant indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "renal/hepatic safety and bleeding-risk warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

const antiplateletSupports = [
  "antiplatelet indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "bleeding-risk and perioperative warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

const diabetesSupports = [
  "diabetes indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "renal/hepatic safety warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

const antimicrobialSupports = [
  "antimicrobial indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "renal/hepatic safety warnings",
  "pregnancy/lactation status",
  "interactions, monitoring and counselling",
];

const corticosteroidSupports = [
  "corticosteroid indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "pregnancy/lactation status",
  "infection, adrenal suppression, metabolic and psychiatric warnings",
  "monitoring and counselling",
];

const antidoteSupports = [
  "antidote indication/access",
  "dose and formulation review",
  "contraindications/populations",
  "short half-life and resedation/rebound-risk warnings",
  "pregnancy/lactation status",
  "monitoring and counselling",
];

function pregnancyMetadataEdit(
  drug: DrugRecord,
  primaryIds: string[],
  proposedPatient: ProposedPatient,
): ProposedSnapshotEdit | null {
  const row = drug.sections.find((section) => section.type === "contra")?.rows.find((item) => item.key === "Pregnancy");
  if (!row) return null;
  return rowEdit(
    drug,
    "contra",
    "Pregnancy",
    row.val,
    "Aligns pregnancy patient-context metadata with the source-backed row wording.",
    primaryIds,
    "clinical",
    "tga-pi",
    proposedPatient,
  );
}

function pregnancyInfoMetadataEdit(drug: DrugRecord, primaryIds: string[], note: string): ProposedSnapshotEdit | null {
  return pregnancyMetadataEdit(drug, primaryIds, pregnancyInfo(note));
}

function pregnancyCautionMetadataEdit(drug: DrugRecord, primaryIds: string[], note: string): ProposedSnapshotEdit | null {
  return pregnancyMetadataEdit(drug, primaryIds, pregnancyCaution(note));
}

function pregnancyInfo(note: string): ProposedPatient {
  return patient(["pregnancy"], "info", "info", note);
}

function pregnancyCaution(note: string): ProposedPatient {
  return patient(["pregnancy"], "caution", "caution", note);
}

const configs: HighRiskGeneralConfig[] = [
  {
    slug: "buprenorphine-patch",
    sourceLabel: "NORSPAN ARTG/PI and PBS search",
    sources: [
      artg("116650", "TGA ARTG 116650: NORSPAN buprenorphine 20 micrograms/hour transdermal patch", "Norspan buprenorphine patch ARTG 116650"),
      piFromArtg("116650", "NORSPAN Australian PI linked from ARTG 116650", "Norspan buprenorphine transdermal Product Information", opioidSupports),
      pbs("buprenorphine patch"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "fentanyl",
    sourceLabel: "DUROGESIC ARTG/PI and PBS search",
    sources: [
      artg("112368", "TGA ARTG 112368: DUROGESIC fentanyl 25 micrograms/hour transdermal patch", "Durogesic fentanyl patch ARTG 112368"),
      piFromArtg("112368", "DUROGESIC Australian PI linked from ARTG 112368", "Durogesic fentanyl transdermal Product Information", opioidSupports),
      pbs("fentanyl patch"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "hydromorphone-ir-iv",
    sourceLabel: "HYDROMORPHONE JUNO-XHP ARTG/PI and PBS search",
    sources: [
      artg("303505", "TGA ARTG 303505: HYDROMORPHONE JUNO-XHP hydromorphone hydrochloride injection", "Hydromorphone Juno-XHP ARTG 303505"),
      piFromArtg("303505", "HYDROMORPHONE JUNO-XHP Australian PI linked from ARTG 303505", "Hydromorphone Australian Product Information", opioidSupports),
      pbs("hydromorphone"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "morphine-ir-iv",
    sourceLabel: "DBL MORPHINE SULFATE ARTG/PI and PBS search",
    sources: [
      artg("101240", "TGA ARTG 101240: DBL MORPHINE SULFATE 10 mg/1 mL injection", "DBL morphine sulfate injection ARTG 101240"),
      piFromArtg("101240", "DBL MORPHINE SULFATE Australian PI linked from ARTG 101240", "DBL morphine sulfate injection Product Information", opioidSupports),
      pbs("morphine sulfate injection"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "morphine-sr-mr",
    sourceLabel: "MS CONTIN ARTG/PI and PBS search",
    sources: [
      artg("78208", "TGA ARTG 78208: MS CONTIN morphine sulfate pentahydrate 15 mg modified release tablet", "MS Contin morphine sulfate ARTG 78208"),
      piFromArtg("78208", "MS CONTIN Australian PI linked from ARTG 78208", "MS Contin morphine modified release Product Information", opioidSupports),
      pbs("morphine modified release"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Renal failure, paralytic ileus, respiratory depression.",
        "Adds renal patient-context metadata to the sustained-release morphine absolute contraindication row.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Avoid sustained-release morphine in severe renal impairment because morphine metabolites accumulate.", {
          egfr: { lt: 30 },
        }),
      ),
    ],
  },
  {
    slug: "oxycodone-ir",
    sourceLabel: "ENDONE ARTG/PI and PBS search",
    sources: [
      artg("14945", "TGA ARTG 14945: ENDONE oxycodone hydrochloride 5 mg tablet", "Endone oxycodone ARTG 14945"),
      piFromArtg("14945", "ENDONE Australian PI linked from ARTG 14945", "Endone oxycodone Product Information", opioidSupports),
      pbs("oxycodone immediate release"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "oxycodone-sr-mr",
    sourceLabel: "OXYCONTIN/TARGIN ARTG/PI and PBS search",
    sources: [
      artg("200024", "TGA ARTG 200024: OXYCONTIN oxycodone hydrochloride 40 mg modified release tablet", "OxyContin oxycodone ARTG 200024"),
      piFromArtg("200024", "OXYCONTIN Australian PI linked from ARTG 200024", "OxyContin oxycodone modified release Product Information", opioidSupports),
      artg("156194", "TGA ARTG 156194: TARGIN oxycodone hydrochloride / naloxone hydrochloride 40/20 mg modified release tablet", "Targin oxycodone naloxone ARTG 156194"),
      piFromArtg("156194", "TARGIN Australian PI linked from ARTG 156194", "Targin oxycodone naloxone Product Information", opioidSupports),
      pbs("oxycodone modified release"),
    ],
  },
  {
    slug: "tapentadol-sr",
    sourceLabel: "PALEXIA SR ARTG/PI and PBS search",
    sources: [
      artg("229737", "TGA ARTG 229737: PALEXIA SR tapentadol 25 mg sustained release tablet", "Palexia SR tapentadol ARTG 229737"),
      piFromArtg("229737", "PALEXIA SR Australian PI linked from ARTG 229737", "Palexia SR tapentadol Product Information", opioidSupports),
      pbs("tapentadol"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "tramadol-ir",
    sourceLabel: "TRAMAL ARTG/PI and PBS search",
    sources: [
      artg("64011", "TGA ARTG 64011: TRAMAL tramadol hydrochloride 50 mg capsule", "Tramal tramadol ARTG 64011"),
      piFromArtg("64011", "TRAMAL Australian PI linked from ARTG 64011", "Tramal tramadol Product Information", opioidSupports),
      pbs("tramadol"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Elderly",
        "HIGH — Causes severe confusion and falls. Use with extreme caution.",
        "Changes elderly tramadol patient-context metadata from automatic contraindication to high-caution monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "caution", "caution", "Older adults have higher tramadol delirium, falls, seizure, and interaction risk; use cautiously and monitor.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "codeine",
    sourceLabel: "APX-PARACETAMOL/CODEINE ARTG/PI and PBS item",
    sources: [
      artg("338093", "TGA ARTG 338093: APX-PARACETAMOL/CODEINE paracetamol 500 mg and codeine phosphate hemihydrate 30 mg tablet", "APX-Paracetamol/Codeine ARTG 338093"),
      directSource(
        "tga-pi-apx-paracetamol-codeine",
        "tga-pi",
        "Australian PI: APX-PARACETAMOL/CODEINE 500 mg/30 mg",
        "https://apps.medicines.org.au/files/swpapxpa.pdf",
        "APX-Paracetamol/Codeine Australian Product Information",
        opioidSupports,
      ),
      directSource(
        "pbs-item-12054k",
        "pbs",
        "PBS item 12054K/12065B/12081W/1214X/5063L: codeine phosphate hemihydrate 30 mg tablet",
        "https://www.pbs.gov.au/medicine/item/12054K-12065B-12081W-1214X-5063L",
        "PBS codeine phosphate hemihydrate 30 mg tablet",
        ["pbs-item", "PBS restricted benefit/access"],
      ),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Children < 12 years, breastfeeding, and acute respiratory depression; risk includes fatal respiratory depression/morphine toxicity from CYP2D6 ultra-rapid metabolism.",
        "Tightens codeine contraindication wording and fixes patient-context metadata so paediatric alerts match the source-backed under-12 contraindication rather than all under-18 patients.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["lactation", "paediatric"],
          "contraindication",
          "danger",
          "Codeine is contraindicated in children younger than 12 years and during breastfeeding because of potentially fatal opioid toxicity.",
          { age: { lt: 12 } },
        ),
      ),
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category A; avoid third trimester/labour and contraindicated with impending childbirth or risk of premature birth because neonatal respiratory depression/withdrawal may occur.",
        "Replaces blanket pregnancy contraindication metadata with a pregnancy caution that reflects the Australian PI's Category A wording, late-pregnancy/labour avoidance, and impending-childbirth contraindication.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["pregnancy"],
          "caution",
          "caution",
          "Codeine pregnancy row is a source-backed late-pregnancy/labour caution rather than a blanket pregnancy contraindication alert.",
        ),
      ),
    ],
  },
  {
    slug: "amiodarone",
    sourceLabel: "AMDARONE ARTG/PI and PBS search",
    sources: [
      artg("339110", "TGA ARTG 339110: AMDARONE amiodarone hydrochloride 200 mg tablet", "Amdarone amiodarone ARTG 339110"),
      piFromArtg("339110", "AMDARONE Australian PI linked from ARTG 339110", "Amdarone amiodarone Product Information", cardiovascularSupports),
      pbs("amiodarone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "ABSOLUTE — **Pregnancy** Category C. Causes neonatal goitre/hypothyroidism.",
        "Removes unrelated paediatric patient-context metadata from the amiodarone pregnancy row while preserving the danger-level pregnancy alert.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "contraindication", "danger", "Amiodarone pregnancy row remains a source-backed high-risk/avoid prompt."),
      ),
    ],
  },
  {
    slug: "digoxin",
    sourceLabel: "LANOXIN ARTG/PI and PBS search",
    sources: [
      artg("11109", "TGA ARTG 11109: LANOXIN digoxin 250 microgram tablet", "Lanoxin digoxin ARTG 11109"),
      piFromArtg("11109", "LANOXIN Australian PI linked from ARTG 11109", "Lanoxin digoxin Product Information", cardiovascularSupports),
      pbs("digoxin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "CRITICAL — Cleared renally. Toxicity is guaranteed if doses are not aggressively reduced in CKD.",
        "Changes digoxin renal patient-context metadata from automatic contraindication to dose-adjust caution, matching the row's dose-reduction wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Renal impairment requires digoxin dose reduction and close level/electrolyte monitoring.", {
          egfr: { lt: 60 },
        }),
      ),
    ],
  },
  {
    slug: "flecainide",
    sourceLabel: "TAMBOCOR ARTG/PI and PBS search",
    sources: [
      artg("41001", "TGA ARTG 41001: TAMBOCOR flecainide acetate 50 mg tablet", "Tambocor flecainide ARTG 41001"),
      piFromArtg("41001", "TAMBOCOR Australian PI linked from ARTG 41001", "Tambocor flecainide Product Information", cardiovascularSupports),
      pbs("flecainide"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "sotalol",
    sourceLabel: "SOTACOR ARTG/PI and PBS search",
    sources: [
      artg("68966", "TGA ARTG 68966: SOTACOR sotalol hydrochloride 160 mg tablet", "Sotacor sotalol ARTG 68966"),
      piFromArtg("68966", "SOTACOR Australian PI linked from ARTG 68966", "Sotacor sotalol Product Information", cardiovascularSupports),
      pbs("sotalol"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "glyceryl-trinitrate-gtn",
    sourceLabel: "NITROLINGUAL/DBL GTN ARTG/PI and PBS search",
    sources: [
      artg("308842", "TGA ARTG 308842: NITROLINGUAL PUMPSPRAY glyceryl trinitrate 400 microgram metered spray", "Nitrolingual glyceryl trinitrate ARTG 308842"),
      piFromArtg("308842", "NITROLINGUAL Australian PI linked from ARTG 308842", "Nitrolingual glyceryl trinitrate Product Information", cardiovascularSupports),
      artg("16341", "TGA ARTG 16341: DBL GLYCERYL TRINITRATE concentrate injection", "DBL glyceryl trinitrate injection ARTG 16341"),
      piFromArtg("16341", "DBL GLYCERYL TRINITRATE Australian PI linked from ARTG 16341", "DBL glyceryl trinitrate Product Information", cardiovascularSupports),
      pbs("glyceryl trinitrate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "apixaban",
    sourceLabel: "ELIQUIS ARTG/PI, TGA oral anticoagulant safety updates, and PBS search",
    sources: [
      artg("193474", "TGA ARTG 193474: ELIQUIS apixaban 5 mg film-coated tablet", "Eliquis apixaban ARTG 193474"),
      piFromArtg("193474", "ELIQUIS Australian PI linked from ARTG 193474", "Eliquis apixaban Product Information", anticoagulantSupports),
      {
        shortName: "tga-safety-arn",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: oral anticoagulants can cause serious kidney damage in rare circumstances",
        url: "https://www.tga.gov.au/news/safety-updates/oral-anticoagulants-can-cause-serious-kidney-damage-rare-circumstances",
        lookupTerm: "TGA oral anticoagulants anticoagulant-related nephropathy",
        supports: ["anticoagulant-related nephropathy", "renal monitoring warning", "oral anticoagulant safety update"],
      },
      {
        shortName: "tga-safety-aps",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: direct acting oral anticoagulants and recurrent thrombotic events in antiphospholipid syndrome",
        url: "https://www.tga.gov.au/news/safety-updates/direct-acting-oral-anticoagulants-and-risk-recurrent-thrombotic-events",
        lookupTerm: "TGA DOAC antiphospholipid syndrome recurrent thrombotic events",
        supports: ["DOAC safety warning", "antiphospholipid syndrome caution"],
      },
      pbs("apixaban"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "CAUTION — Avoid if **eGFR** < 25 mL/min (though specialist use down to eGFR 15 is sometimes endorsed in US guidelines, Australian guidelines recommend caution).",
        "Narrows apixaban renal patient-context matching to the row's severe renal threshold instead of flagging all eGFR < 60.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Avoid apixaban or seek specialist advice at very low eGFR; check renal function before and during treatment.", {
          egfr: { lt: 25 },
        }),
      ),
    ],
  },
  {
    slug: "rivaroxaban",
    sourceLabel: "XARELTO ARTG/PI, TGA oral anticoagulant safety updates, and PBS search",
    sources: [
      artg("181185", "TGA ARTG 181185: XARELTO rivaroxaban 15 mg tablet", "Xarelto rivaroxaban ARTG 181185"),
      piFromArtg("181185", "XARELTO Australian PI linked from ARTG 181185", "Xarelto rivaroxaban Product Information", anticoagulantSupports),
      {
        shortName: "tga-safety-arn",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: oral anticoagulants can cause serious kidney damage in rare circumstances",
        url: "https://www.tga.gov.au/news/safety-updates/oral-anticoagulants-can-cause-serious-kidney-damage-rare-circumstances",
        lookupTerm: "TGA oral anticoagulants anticoagulant-related nephropathy",
        supports: ["anticoagulant-related nephropathy", "renal monitoring warning", "oral anticoagulant safety update"],
      },
      {
        shortName: "tga-safety-aps",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: direct acting oral anticoagulants and recurrent thrombotic events in antiphospholipid syndrome",
        url: "https://www.tga.gov.au/news/safety-updates/direct-acting-oral-anticoagulants-and-risk-recurrent-thrombotic-events",
        lookupTerm: "TGA DOAC antiphospholipid syndrome recurrent thrombotic events",
        supports: ["DOAC safety warning", "antiphospholipid syndrome caution"],
      },
      pbs("rivaroxaban"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "CRITICAL — Avoid if **eGFR** < 30 mL/min.",
        "Narrows rivaroxaban renal patient-context matching to the row's severe renal threshold instead of flagging all eGFR < 60.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Avoid rivaroxaban at eGFR < 30 mL/min unless specialist direction applies.", {
          egfr: { lt: 30 },
        }),
      ),
    ],
  },
  {
    slug: "dabigatran",
    sourceLabel: "PRADAXA ARTG/PI, TGA dabigatran/oral anticoagulant safety updates, and PBS search",
    sources: [
      artg("168211", "TGA ARTG 168211: PRADAXA dabigatran etexilate 150 mg capsule", "Pradaxa dabigatran ARTG 168211"),
      piFromArtg("168211", "PRADAXA Australian PI linked from ARTG 168211", "Pradaxa dabigatran Product Information", anticoagulantSupports),
      {
        shortName: "tga-safety-dabigatran-bleeding",
        sourceType: "tga-safety-alert",
        title: "TGA safety alert: dabigatran and risk of bleeding",
        url: "https://www.tga.gov.au/safety-and-shortages/safety-monitoring-and-information/safety-alerts/dabigatran-pradaxa-and-risk-bleeding-information-health-professionals",
        lookupTerm: "TGA dabigatran Pradaxa risk of bleeding renal function",
        supports: ["renal elimination", "bleeding warning", "dabigatran monitoring context"],
      },
      {
        shortName: "tga-safety-arn",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: oral anticoagulants can cause serious kidney damage in rare circumstances",
        url: "https://www.tga.gov.au/news/safety-updates/oral-anticoagulants-can-cause-serious-kidney-damage-rare-circumstances",
        lookupTerm: "TGA oral anticoagulants anticoagulant-related nephropathy",
        supports: ["anticoagulant-related nephropathy", "renal monitoring warning", "oral anticoagulant safety update"],
      },
      pbs("dabigatran"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Mechanical heart valves, **eGFR** < 30, active bleeding, active GI ulcer.",
        "Adds source-backed renal patient-context metadata to dabigatran's absolute contraindication row.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Dabigatran is strongly renal-cleared; avoid at eGFR < 30 mL/min.", {
          egfr: { lt: 30 },
        }),
      ),
    ],
  },
  {
    slug: "warfarin-vka",
    sourceLabel: "MAREVAN/COUMADIN ARTG/PI, TGA oral anticoagulant safety update, and PBS search",
    sources: [
      artg("12514", "TGA ARTG 12514: MAREVAN warfarin sodium 5 mg tablet", "Marevan warfarin ARTG 12514"),
      piFromArtg("12514", "MAREVAN Australian PI linked from ARTG 12514", "Marevan warfarin Product Information", anticoagulantSupports),
      artg("14937", "TGA ARTG 14937: COUMADIN warfarin sodium 2 mg tablet", "Coumadin warfarin ARTG 14937"),
      piFromArtg("14937", "COUMADIN Australian PI linked from ARTG 14937", "Coumadin warfarin Product Information", anticoagulantSupports),
      {
        shortName: "tga-safety-arn",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: oral anticoagulants can cause serious kidney damage in rare circumstances",
        url: "https://www.tga.gov.au/news/safety-updates/oral-anticoagulants-can-cause-serious-kidney-damage-rare-circumstances",
        lookupTerm: "TGA oral anticoagulants anticoagulant-related nephropathy warfarin",
        supports: ["anticoagulant-related nephropathy", "renal monitoring warning", "oral anticoagulant safety update"],
      },
      pbs("warfarin"),
    ],
  },
  {
    slug: "warfarin-anticoagulant",
    sourceLabel: "MAREVAN/COUMADIN ARTG/PI, TGA oral anticoagulant safety update, and PBS search",
    sources: [
      artg("12514", "TGA ARTG 12514: MAREVAN warfarin sodium 5 mg tablet", "Marevan warfarin ARTG 12514"),
      piFromArtg("12514", "MAREVAN Australian PI linked from ARTG 12514", "Marevan warfarin Product Information", anticoagulantSupports),
      artg("14937", "TGA ARTG 14937: COUMADIN warfarin sodium 2 mg tablet", "Coumadin warfarin ARTG 14937"),
      piFromArtg("14937", "COUMADIN Australian PI linked from ARTG 14937", "Coumadin warfarin Product Information", anticoagulantSupports),
      {
        shortName: "tga-safety-arn",
        sourceType: "tga-safety-alert",
        title: "TGA safety update: oral anticoagulants can cause serious kidney damage in rare circumstances",
        url: "https://www.tga.gov.au/news/safety-updates/oral-anticoagulants-can-cause-serious-kidney-damage-rare-circumstances",
        lookupTerm: "TGA oral anticoagulants anticoagulant-related nephropathy warfarin",
        supports: ["anticoagulant-related nephropathy", "renal monitoring warning", "oral anticoagulant safety update"],
      },
      pbs("warfarin"),
    ],
  },
  {
    slug: "enoxaparin",
    sourceLabel: "CLEXANE ARTG/PI and PBS search",
    sources: [
      artg("42965", "TGA ARTG 42965: CLEXANE enoxaparin sodium 20 mg/0.2 mL injection", "Clexane enoxaparin ARTG 42965"),
      piFromArtg("42965", "CLEXANE Australian PI linked from ARTG 42965", "Clexane enoxaparin Product Information", anticoagulantSupports),
      pbs("enoxaparin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "HIGH — Highly toxic if unadjusted in CKD. Dose MUST be reduced if **eGFR** < 30.",
        "Changes enoxaparin renal patient-context metadata from automatic contraindication to dose-adjust caution at the row's severe renal threshold.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Reduce enoxaparin dose and monitor closely in severe renal impairment.", {
          egfr: { lt: 30 },
        }),
      ),
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "SAFE — Drug of choice for anticoagulation in **Pregnancy** (does not cross placenta).",
        "Changes enoxaparin pregnancy metadata from contraindication to informational pregnancy-safe prompt.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "info", "info", "Enoxaparin pregnancy row is an informational prompt, not an automatic contraindication."),
      ),
    ],
  },
  {
    slug: "dalteparin",
    sourceLabel: "FRAGMIN ARTG/PI and PBS search",
    sources: [
      artg("25349", "TGA ARTG 25349: FRAGMIN dalteparin sodium 5,000 anti-Xa IU/0.2 mL injection", "Fragmin dalteparin ARTG 25349"),
      piFromArtg("25349", "FRAGMIN Australian PI linked from ARTG 25349", "Fragmin dalteparin Product Information", anticoagulantSupports),
      pbs("dalteparin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "SAFE — **Pregnancy** Category C. (Does not cross placenta, safe and standard in pregnancy).",
        "Changes dalteparin pregnancy metadata from contraindication to informational pregnancy-safe prompt.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "info", "info", "Dalteparin pregnancy row is an informational prompt, not an automatic contraindication."),
      ),
    ],
  },
  {
    slug: "heparin-iv-sc",
    sourceLabel: "HEPARIN SODIUM ARTG/PI and PBS search",
    sources: [
      artg("49236", "TGA ARTG 49236: HEPARIN SODIUM 25000 IU/5 mL injection", "Heparin sodium injection ARTG 49236"),
      piFromArtg("49236", "HEPARIN SODIUM Australian PI linked from ARTG 49236", "Heparin sodium injection Product Information", anticoagulantSupports),
      pbs("heparin sodium"),
    ],
  },
  {
    slug: "aspirin",
    sourceLabel: "CARTIA/aspirin ARTG, CMI, TGA OTC aspirin monograph, and PBS search",
    sources: [
      artg("192506", "TGA ARTG 192506: CARTIA low dose aspirin 100 mg tablet", "Cartia low dose aspirin ARTG 192506"),
      cmiFromUrl(
        "cartia-cmi",
        "CARTIA low-dose aspirin Australian Consumer Medicine Information",
        "https://www.cartia.com.au/consumer-medicine-information/",
        "Cartia aspirin 100 mg Consumer Medicine Information",
        antiplateletSupports,
      ),
      {
        shortName: "tga-otc-aspirin-monograph",
        sourceType: "australian-guideline",
        title: "TGA OTC medicine monograph: Aspirin tablets for oral use",
        url: "https://www.tga.gov.au/resources/guidance/over-counter-otc-medicine-monograph-aspirin-tablets-oral-use",
        lookupTerm: "TGA OTC aspirin monograph 100 mg cardiovascular cerebrovascular",
        supports: ["aspirin dose/formulation", "cardiovascular/cerebrovascular antiplatelet indication", "labelling warnings"],
      },
      pbs("aspirin"),
    ],
  },
  {
    slug: "clopidogrel",
    sourceLabel: "PLAVIX ARTG/PI and PBS search",
    sources: [
      artg("151257", "TGA ARTG 151257: PLAVIX clopidogrel 300 mg tablet", "Plavix clopidogrel ARTG 151257"),
      piFromArtg("151257", "PLAVIX Australian PI linked from ARTG 151257", "Plavix clopidogrel Product Information", antiplateletSupports),
      pbs("clopidogrel"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B1.",
        "Changes clopidogrel pregnancy patient-context metadata from contraindication to caution, matching the row wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "caution", "caution", "Clopidogrel pregnancy row is a benefit-risk caution, not an automatic contraindication."),
      ),
    ],
  },
  {
    slug: "ticagrelor",
    sourceLabel: "BRILINTA ARTG/PI and PBS search",
    sources: [
      artg("167237", "TGA ARTG 167237: BRILINTA ticagrelor 90 mg tablet", "Brilinta ticagrelor ARTG 167237"),
      piFromArtg("167237", "BRILINTA Australian PI linked from ARTG 167237", "Brilinta ticagrelor Product Information", antiplateletSupports),
      pbs("ticagrelor"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B1.",
        "Changes ticagrelor pregnancy patient-context metadata from contraindication to caution, matching the row wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "caution", "caution", "Ticagrelor pregnancy row is a benefit-risk caution, not an automatic contraindication."),
      ),
    ],
  },
  {
    slug: "dipyridamole",
    sourceLabel: "DIPYRASP/Asasantin ARTG evidence and PBS search",
    sources: [
      artg("210809", "TGA ARTG 210809: DIPYRASP SR dipyridamole/aspirin 200 mg/25 mg modified release capsule", "Dipyridamole aspirin ARTG 210809"),
      piFromArtg("210809", "DIPYRASP SR Australian PI/CMI links from ARTG 210809", "Dipyridamole aspirin Product Information", antiplateletSupports),
      pbs("dipyridamole"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B1.",
        "Changes dipyridamole pregnancy patient-context metadata from contraindication to caution, matching the row wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "caution", "caution", "Dipyridamole pregnancy row is a benefit-risk caution, not an automatic contraindication."),
      ),
    ],
  },
  {
    slug: "tranexamic-acid",
    sourceLabel: "CYKLOKAPRON/TRANEXAMIC ACID ARTG/PI and PBS search",
    sources: [
      artg("14463", "TGA ARTG 14463: CYKLOKAPRON tranexamic acid 500 mg tablet", "Cyklokapron tranexamic acid tablet ARTG 14463"),
      piFromArtg("14463", "CYKLOKAPRON Australian PI linked from ARTG 14463", "Cyklokapron tranexamic acid Product Information", [
        "antifibrinolytic indication/access",
        "dose and formulation review",
        "contraindications/populations",
        "renal dose adjustment and seizure warning",
        "monitoring and counselling",
      ]),
      artg("263048", "TGA ARTG 263048: CYKLOTRAN tranexamic acid 500 mg/5 mL injection", "Cyklotran tranexamic acid injection ARTG 263048"),
      piFromArtg("263048", "CYKLOTRAN Australian PI linked from ARTG 263048", "Cyklotran tranexamic acid injection Product Information", [
        "injectable antifibrinolytic formulation",
        "dose and formulation review",
        "contraindications/populations",
        "renal dose adjustment and seizure warning",
      ]),
      pbs("tranexamic acid"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "HIGH — Massively accumulates in CKD. Dose must be aggressively reduced if **eGFR** < 50.",
        "Changes tranexamic acid renal patient-context metadata from automatic contraindication to dose-adjust caution, matching the row's dose-reduction wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Reduce tranexamic acid dose and monitor closely as renal function declines.", {
          egfr: { lt: 50 },
        }),
      ),
    ],
  },
  {
    slug: "gentamicin",
    sourceLabel: "Pfizer Gentamicin ARTG/PI and PBS search",
    sources: [
      artg("11376", "TGA ARTG 11376: Pfizer (Australia) GENTAMICIN 80 mg/2 mL injection BP ampoule", "Pfizer gentamicin injection ARTG 11376"),
      piFromArtg("11376", "Pfizer Gentamicin Australian PI linked from ARTG 11376", "Gentamicin injection Product Information", antimicrobialSupports),
      pbs("gentamicin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "inter",
        "Pharmacodynamic",
        "CRITICAL — Other nephrotoxic or ototoxic drugs, including vancomycin, loop diuretics, NSAIDs and contrast, can markedly increase gentamicin kidney/ear toxicity risk; avoid combinations where possible and monitor renal function/drug levels closely.",
        "Replaces over-certain interaction wording with source-backed additive nephrotoxicity/ototoxicity risk language.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
    ],
  },
  {
    slug: "amikacin",
    sourceLabel: "DBL/EMC Amikacin ARTG/PI and PBS search",
    sources: [
      artg("49945", "TGA ARTG 49945: DBL AMIKACIN 500 mg/2 mL injection vial", "DBL amikacin ARTG 49945"),
      piFromArtg("49945", "DBL AMIKACIN Australian PI linked from ARTG 49945", "Amikacin injection Product Information", antimicrobialSupports),
      artg("308297", "TGA ARTG 308297: AMIKACIN EMC 500 mg/2 mL injection vial", "Amikacin EMC ARTG 308297"),
      pbs("amikacin", "pbs-not-listed-checked"),
    ],
  },
  {
    slug: "aztreonam",
    sourceLabel: "AZACTAM aztreonam ARTG/PI/CMI and PBS check",
    sources: [
      artg("14032", "TGA ARTG 14032: AZACTAM aztreonam 1 g powder for injection vial", "Azactam aztreonam ARTG 14032"),
      piFromArtg("14032", "AZACTAM Australian PI linked from ARTG 14032", "Azactam aztreonam Product Information", antimicrobialSupports),
      cmiFromUrl(
        "acsqhc-azactam-cmi",
        "Australian CMI: AZACTAM aztreonam",
        "https://www.safetyandquality.gov.au/medicine-finder/azactam-powder-for-injection",
        "Azactam aztreonam Australian Consumer Medicine Information",
        antimicrobialSupports,
      ),
      pbs("aztreonam", "pbs-not-listed-checked"),
    ],
  },
  {
    slug: "vancomycin",
    sourceLabel: "DBL Vancomycin ARTG/PI and PBS search",
    sources: [
      artg("62603", "TGA ARTG 62603: DBL VANCOMYCIN vancomycin 500 mg powder for injection vial", "DBL vancomycin ARTG 62603"),
      piFromArtg("62603", "DBL VANCOMYCIN Australian PI linked from ARTG 62603", "Vancomycin Product Information", antimicrobialSupports),
      pbs("vancomycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Vancomycin pregnancy row is Category B2/caution, not an automatic contraindication alert."),
      ),
      rowEdit(
        drug,
        "inter",
        "Pharmacodynamic",
        "CRITICAL — Other nephrotoxic or ototoxic drugs, including aminoglycosides, loop diuretics and NSAIDs, increase toxicity risk; monitor renal function and vancomycin exposure closely.",
        "Replaces informal piperacillin/tazobactam wording with source-backed additive nephrotoxicity/ototoxicity risk language.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
    ],
  },
  {
    slug: "clotrimazole",
    sourceLabel: "CANESTEN clotrimazole ARTG/CMI, TGA scheduling evidence, and PBS check",
    sources: [
      artg("18704", "TGA ARTG 18704: CANESTEN CLOTRIMAZOLE THRUSH 3 DAY CREAM", "Canesten clotrimazole ARTG 18704"),
      cmiFromUrl(
        "acsqhc-canesten-cmi",
        "Australian CMI: Canesten Clotrimazole Thrush 1 Day Cream",
        "https://www.safetyandquality.gov.au/medicine-finder/canesten-clotrimazole-thrush-treatment-once-cream-10",
        "Canesten clotrimazole Australian CMI",
        antimicrobialSupports,
      ),
      directSource(
        "tga-clotrimazole-scheduling-pregnancy",
        "tga-safety-alert",
        "TGA scheduling/public consultation evidence: clotrimazole pregnancy category and low systemic absorption",
        "https://www.tga.gov.au/sites/default/files/notice-interim-decisions-proposed-amendments-poisons-standard-acms-and-joint-acms-accs-meetings-june-2020.pdf",
        "TGA clotrimazole scheduling pregnancy category A vaginal clotrimazole",
        ["pregnancy category", "low systemic absorption", "topical/vaginal formulation context"],
      ),
      pbs("clotrimazole", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Clotrimazole pregnancy row is Category A/topical-vaginal safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "ciprofloxacin",
    sourceLabel: "CIPROFLOXACIN-BL ARTG/PI and PBS search",
    sources: [
      artg("114047", "TGA ARTG 114047: CIPROFLOXACIN-BL ciprofloxacin 500 mg tablet", "Ciprofloxacin-BL ARTG 114047"),
      piFromArtg("114047", "CIPROFLOXACIN-BL Australian PI linked from ARTG 114047", "Ciprofloxacin Product Information", antimicrobialSupports),
      pbs("ciprofloxacin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy / Paeds",
        "CAUTION — **Pregnancy** Category B3; avoid routine use in pregnancy or children/adolescents unless the indication requires ciprofloxacin and benefits outweigh risks.",
        "Recasts pregnancy/paediatric wording from blanket absolute contraindication to source-backed benefit-risk caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["pregnancy", "paediatric"],
          "caution",
          "caution",
          "Ciprofloxacin pregnancy/paediatric row is a source-backed benefit-risk caution rather than an automatic absolute contraindication.",
          { age: { lt: 18 } },
        ),
      ),
    ],
  },
  {
    slug: "fluconazole",
    sourceLabel: "DIFLUCAN fluconazole ARTG/PI and PBS search",
    sources: [
      artg("10181", "TGA ARTG 10181: DIFLUCAN fluconazole 150 mg capsule blister pack", "Diflucan fluconazole ARTG 10181"),
      piFromArtg("10181", "DIFLUCAN Australian PI linked from ARTG 10181", "Fluconazole Product Information", antimicrobialSupports),
      pbs("fluconazole"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Avoid co-administration with strong QTc-prolonging drugs or CYP3A4 substrates where increased exposure can cause serious/fatal toxicity; check the interaction profile before prescribing.",
        "Removes unrelated allergy-macrolide patient metadata and keeps the source-backed QTc/interaction alert focused on risk rather than allergy status.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "Fluconazole can contribute to QTc risk and clinically important interaction toxicity; review co-prescribed QT-prolonging/CYP3A4 medicines.",
          { qtc: { gte: 450 } },
        ),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Fluconazole pregnancy row remains a Category D/high-dose teratogenicity caution rather than an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "clindamycin",
    sourceLabel: "DALACIN C ARTG/PI and PBS search",
    sources: [
      artg("12275", "TGA ARTG 12275: DALACIN C clindamycin 150 mg capsule", "Dalacin C clindamycin ARTG 12275"),
      piFromArtg("12275", "DALACIN C Australian PI linked from ARTG 12275", "Clindamycin Product Information", antimicrobialSupports),
      pbs("clindamycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Clindamycin pregnancy row is Category A/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "co-trimoxazole",
    sourceLabel: "BACTRIM/SEPTRIN ARTG/PI and PBS search",
    sources: [
      artg("367590", "TGA ARTG 367590: BACTRIM sulfamethoxazole/trimethoprim infusion", "Bactrim co-trimoxazole ARTG 367590"),
      piFromArtg("367590", "BACTRIM Australian PI linked from ARTG 367590", "Sulfamethoxazole/trimethoprim Product Information", antimicrobialSupports),
      artg("15336", "TGA ARTG 15336: SEPTRIN trimethoprim/sulfamethoxazole 80/400 mg tablet", "Septrin co-trimoxazole ARTG 15336"),
      pbs("sulfamethoxazole trimethoprim"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Sulfonamide allergy, severe hepatic impairment, severe renal impairment when monitoring cannot be performed, and folate-deficiency states.",
        "Makes co-trimoxazole renal/hepatic/sulfonamide contraindication wording more precise and adds renal patient-context metadata.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["hepatic", "renal", "allergy-sulfa"],
          "contraindication",
          "danger",
          "Co-trimoxazole requires avoidance/review with sulfonamide allergy and severe hepatic or renal impairment.",
          { egfr: { lt: 15 } },
        ),
      ),
    ],
  },
  {
    slug: "colistin",
    sourceLabel: "COLISTIN LINK ARTG/PI and PBS check",
    sources: [
      artg("14667", "TGA ARTG 14667: COLISTIN LINK colistimethate sodium powder for injection", "Colistin Link colistimethate ARTG 14667"),
      piFromArtg("14667", "COLISTIN LINK Australian PI linked from ARTG 14667", "Colistimethate sodium Product Information", antimicrobialSupports),
      pbs("colistin", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyCautionMetadataEdit(
        drug,
        primaryIds,
        "Colistin pregnancy row is Category B3/life-threatening infection caution, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "nitrofurantoin",
    sourceLabel: "MACRODANTIN nitrofurantoin ARTG/PI and PBS search",
    sources: [
      artg("60065", "TGA ARTG 60065: MACRODANTIN nitrofurantoin 100 mg capsule bottle", "Macrodantin nitrofurantoin ARTG 60065"),
      piFromArtg("60065", "MACRODANTIN Australian PI linked from ARTG 60065", "Nitrofurantoin Product Information", antimicrobialSupports),
      pbs("nitrofurantoin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Severe renal impairment, history of pulmonary toxicity, and late pregnancy/near term use.",
        "Aligns nitrofurantoin absolute-row patient metadata with the source-backed renal contraindication instead of triggering pregnancy-only alerts.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["renal"],
          "contraindication",
          "danger",
          "Nitrofurantoin is contraindicated in severe renal impairment because toxicity rises and urinary efficacy falls.",
          { egfr: { lt: 30 } },
        ),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Nitrofurantoin pregnancy row is Category A with near-term avoidance, not a blanket pregnancy/paediatric/lactation contraindication alert."),
      ),
    ],
  },
  {
    slug: "trimethoprim",
    sourceLabel: "TRIMETHOPRIM VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("338350", "TGA ARTG 338350: TRIMETHOPRIM VIATRIS trimethoprim 300 mg tablet", "Trimethoprim Viatris ARTG 338350"),
      piFromArtg("338350", "TRIMETHOPRIM VIATRIS Australian PI linked from ARTG 338350", "Trimethoprim Product Information", antimicrobialSupports),
      pbs("trimethoprim"),
    ],
  },
  {
    slug: "aciclovir",
    sourceLabel: "ACICLOVIR-WGR ARTG/PI and PBS search",
    sources: [
      artg("431491", "TGA ARTG 431491: ACICLOVIR-WGR aciclovir 200 mg tablet", "Aciclovir-WGR ARTG 431491"),
      piFromArtg("431491", "ACICLOVIR-WGR Australian PI linked from ARTG 431491", "Aciclovir Product Information", antimicrobialSupports),
      pbs("aciclovir"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "HIGH — High risk of neurotoxicity and crystal nephropathy if renal dose adjustment/hydration is missed; reduce dose or extend interval according to renal function.",
        "Changes aciclovir renal patient-context metadata from automatic contraindication to source-backed renal dose-adjust caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Aciclovir requires renal dose adjustment and hydration as kidney function declines.", {
          egfr: { lt: 60 },
        }),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Aciclovir pregnancy row is Category B3/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "valaciclovir",
    sourceLabel: "VALTREX valaciclovir ARTG/PI and PBS search",
    sources: [
      artg("73917", "TGA ARTG 73917: VALTREX valaciclovir 500 mg tablet", "Valtrex valaciclovir ARTG 73917"),
      piFromArtg("73917", "VALTREX Australian PI linked from ARTG 73917", "Valaciclovir Product Information", antimicrobialSupports),
      pbs("valaciclovir"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "HIGH — Dose frequency must be reduced according to renal function to prevent aciclovir accumulation, AKI and neurotoxicity.",
        "Changes valaciclovir renal patient-context metadata from automatic contraindication to source-backed renal dose-adjust caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Valaciclovir requires renal dose adjustment as kidney function declines.", {
          egfr: { lt: 60 },
        }),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Valaciclovir pregnancy row is Category B3/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "oseltamivir",
    sourceLabel: "TAMIFLU oseltamivir ARTG/PI and PBS search",
    sources: [
      artg("145957", "TGA ARTG 145957: TAMIFLU oseltamivir 45 mg capsule", "Tamiflu oseltamivir ARTG 145957"),
      piFromArtg("145957", "TAMIFLU Australian PI linked from ARTG 145957", "Oseltamivir Product Information", antimicrobialSupports),
      pbs("oseltamivir"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Oseltamivir pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
      rowEdit(
        drug,
        "mon",
        "Bedside",
        "MANDATORY — Counsel carers to monitor children/adolescents for sudden delirium, hallucinations, abnormal behaviour or self-harm ideation after starting oseltamivir.",
        "Keeps paediatric neuropsychiatric monitoring visible while changing the action from dose-adjust to monitor.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["paediatric"], "monitor", "caution", "Monitor paediatric patients for rare neuropsychiatric events during oseltamivir treatment.", {
          age: { lt: 18 },
        }),
      ),
    ],
  },
  {
    slug: "nystatin",
    sourceLabel: "MYCOSTATIN nystatin ARTG/PI and PBS search",
    sources: [
      artg("200793", "TGA ARTG 200793: MYCOSTATIN ORAL DROPS nystatin 100,000 IU/mL", "Mycostatin nystatin oral drops ARTG 200793"),
      piFromArtg("200793", "MYCOSTATIN Australian PI linked from ARTG 200793", "Nystatin Product Information", antimicrobialSupports),
      pbs("nystatin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "SAFE — **Pregnancy** Category A. Minimal systemic absorption; compatible with breastfeeding and paediatric/neonatal oral thrush use when clinically indicated.",
        "Replaces inferred contraindication metadata with source-backed safe-use patient-context metadata for pregnancy, lactation and paediatric use.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["pregnancy", "lactation", "paediatric"],
          "info",
          "info",
          "Nystatin pregnancy/lactation/paediatric row is source-reviewed safe-use context, not a contraindication alert.",
          { age: { lt: 18 } },
        ),
      ),
    ],
  },
  {
    slug: "cefazolin",
    sourceLabel: "CEPHAZOLIN VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("154640", "TGA ARTG 154640: CEPHAZOLIN VIATRIS cefazolin 2 g powder for solution for injection vial", "Cephazolin Viatris ARTG 154640"),
      piFromArtg("154640", "CEPHAZOLIN VIATRIS Australian PI linked from ARTG 154640", "Cefazolin Product Information", antimicrobialSupports),
      pbs("cefazolin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Cefazolin pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "cefepime",
    sourceLabel: "CEFEPIME KABI ARTG/PI and PBS search",
    sources: [
      artg("227965", "TGA ARTG 227965: CEFEPIME KABI cefepime 2 g powder for injection vial", "Cefepime Kabi ARTG 227965"),
      piFromArtg("227965", "CEFEPIME KABI Australian PI linked from ARTG 227965", "Cefepime Product Information", antimicrobialSupports),
      pbs("cefepime"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Cefepime pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "ceftriaxone",
    sourceLabel: "CEFTRIAXONE-AFT ARTG/PI and PBS search",
    sources: [
      artg("185100", "TGA ARTG 185100: CEFTRIAXONE-AFT ceftriaxone 1 g powder for injection vial", "Ceftriaxone-AFT ARTG 185100"),
      piFromArtg("185100", "CEFTRIAXONE-AFT Australian PI linked from ARTG 185100", "Ceftriaxone Product Information", antimicrobialSupports),
      pbs("ceftriaxone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Neonates ≤ 28 days, especially if premature, hyperbilirubinaemic or receiving/calcium-containing IV solutions, due to kernicterus and fatal calcium-ceftriaxone precipitation risk.",
        "Narrows ceftriaxone paediatric patient-context metadata from all children to the source-backed neonatal contraindication window.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["paediatric"],
          "contraindication",
          "danger",
          "Ceftriaxone neonatal contraindication applies to neonates, not all paediatric patients.",
          { age: { lt: 0.08 } },
        ),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Ceftriaxone pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "cefuroxime",
    sourceLabel: "ZINNAT/CEFUROXIME ARTG/PI and PBS search",
    sources: [
      artg("47621", "TGA ARTG 47621: ZINNAT cefuroxime 250 mg tablet blister pack", "Zinnat cefuroxime ARTG 47621"),
      piFromArtg("47621", "ZINNAT Australian PI linked from ARTG 47621", "Cefuroxime axetil Product Information", antimicrobialSupports),
      artg("310372", "TGA ARTG 310372: CEFUROXIME ANS cefuroxime 750 mg powder for injection vial", "Cefuroxime ANS injection ARTG 310372"),
      pbs("cefuroxime"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Cefuroxime pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "cephalexin",
    sourceLabel: "CEPHALEXIN-WGR ARTG/PI and PBS search",
    sources: [
      artg("432151", "TGA ARTG 432151: CEPHALEXIN-WGR cefalexin 250 mg capsule blister pack", "Cephalexin-WGR ARTG 432151"),
      piFromArtg("432151", "CEPHALEXIN-WGR Australian PI linked from ARTG 432151", "Cefalexin Product Information", antimicrobialSupports),
      pbs("cefalexin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Cephalexin pregnancy row is Category A/source-reviewed safe-use context, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "azithromycin",
    sourceLabel: "ZITHROMAX azithromycin ARTG/PI and PBS search",
    sources: [
      artg("58795", "TGA ARTG 58795: ZITHROMAX azithromycin 250 mg tablet blister pack", "Zithromax azithromycin ARTG 58795"),
      piFromArtg("58795", "ZITHROMAX Australian PI linked from ARTG 58795", "Azithromycin Product Information", antimicrobialSupports),
      pbs("azithromycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Baseline **QTc** > 500 ms, history of macrolide hypersensitivity, or history of macrolide-associated cholestatic jaundice/hepatic dysfunction.",
        "Aligns azithromycin patient-context metadata with the row's QTc threshold and macrolide allergy/hepatic warning.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc", "allergy-macrolide", "hepatic"],
          "contraindication",
          "danger",
          "Azithromycin requires avoidance/review with marked QTc prolongation, macrolide hypersensitivity, or previous macrolide-associated hepatic dysfunction.",
          { qtc: { gte: 500 } },
        ),
      ),
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Azithromycin pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "clarithromycin",
    sourceLabel: "NOUMED CLARITHROMYCIN ARTG/PI and PBS search",
    sources: [
      artg("298270", "TGA ARTG 298270: NOUMED CLARITHROMYCIN 250 mg film-coated tablet blister pack", "Noumed clarithromycin ARTG 298270"),
      piFromArtg("298270", "NOUMED CLARITHROMYCIN Australian PI linked from ARTG 298270", "Clarithromycin Product Information", antimicrobialSupports),
      pbs("clarithromycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Contraindicated with high-risk CYP3A4/P-gp substrates such as colchicine, ergotamines, some statins, ticagrelor, and with marked baseline **QTc** prolongation.",
        "Keeps clarithromycin contraindication high-yield but less over-specific while preserving source-backed CYP3A4/P-gp and QTc risk.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "Clarithromycin requires avoidance/review with marked QTc prolongation and high-risk interacting medicines.",
          { qtc: { gte: 500 } },
        ),
      ),
      pregnancyCautionMetadataEdit(
        drug,
        primaryIds,
        "Clarithromycin pregnancy row is Category B3/benefit-risk caution, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "erythromycin",
    sourceLabel: "E-MYCIN/ERYC erythromycin ARTG/PI/CMI and PBS search",
    sources: [
      artg("63154", "TGA ARTG 63154: ERYC erythromycin 250 mg capsule", "ERYC erythromycin ARTG 63154"),
      directSource(
        "medicines-org-e-mycin-pi",
        "tga-pi",
        "Australian PI: E-MYCIN erythromycin",
        "https://apps.medicines.org.au/files/afpemyci.pdf",
        "E-MYCIN erythromycin Australian Product Information",
        antimicrobialSupports,
      ),
      cmiFromUrl(
        "medicines-org-erythromycin-cmi",
        "Australian CMI: Mayne Pharma Erythromycin capsules",
        "https://apps.medicines.org.au/mob/item.cfm?handle=ynceryth",
        "Mayne Pharma erythromycin CMI",
        antimicrobialSupports,
      ),
      pbs("erythromycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Concurrent high-risk CYP3A4 substrates such as colchicine, ergot derivatives or selected statins, and marked baseline **QTc** prolongation.",
        "Aligns erythromycin contraindication wording and patient-context matching with source-backed CYP3A4/QTc risk.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "Erythromycin requires avoidance/review with marked QTc prolongation and high-risk interacting medicines.",
          { qtc: { gte: 500 } },
        ),
      ),
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "SAFE — **Pregnancy** Category A; neonatal exposure in the first weeks of life has been associated with infantile hypertrophic pyloric stenosis, so use neonatal courses only with appropriate indication and monitoring.",
        "Separates pregnancy safe-use context from neonatal caution and removes the blanket under-18 contraindication metadata.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy", "paediatric"], "caution", "caution", "Erythromycin pregnancy is Category A, but early neonatal courses need indication-specific monitoring.", {
          age: { lt: 0.08 },
        }),
      ),
    ],
  },
  {
    slug: "roxithromycin",
    sourceLabel: "ROXITHROMYCIN SANDOZ ARTG/PI and PBS search",
    sources: [
      artg("100989", "TGA ARTG 100989: ROXITHROMYCIN SANDOZ roxithromycin 150 mg tablet blister pack", "Roxithromycin Sandoz ARTG 100989"),
      piFromArtg("100989", "ROXITHROMYCIN SANDOZ Australian PI linked from ARTG 100989", "Roxithromycin Product Information", antimicrobialSupports),
      pbs("roxithromycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Contraindicated with ergotamine/dihydroergotamine derivatives and avoid/review with marked baseline **QTc** prolongation or major QT-prolonging combinations.",
        "Keeps roxithromycin ergot/QTc warning but aligns patient-context matching with marked QTc risk rather than mild QTc elevation.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "Roxithromycin requires avoidance/review with marked QTc prolongation or major QT-prolonging combinations.",
          { qtc: { gte: 500 } },
        ),
      ),
      pregnancyCautionMetadataEdit(
        drug,
        primaryIds,
        "Roxithromycin pregnancy row is Category B1/benefit-risk caution, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "minocycline",
    sourceLabel: "MINOMYCIN minocycline ARTG/PI and PBS search",
    sources: [
      artg("47054", "TGA ARTG 47054: MINOMYCIN 50 minocycline 50 mg tablet blister pack", "Minomycin minocycline ARTG 47054"),
      piFromArtg("47054", "MINOMYCIN Australian PI linked from ARTG 47054", "Minocycline Product Information", antimicrobialSupports),
      pbs("minocycline"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Children < 8 years (permanent tooth staining/bone effects) and concurrent retinoids such as isotretinoin due to intracranial hypertension risk.",
        "Narrows minocycline paediatric patient-context metadata to the source-backed under-8 age threshold.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["paediatric"],
          "contraindication",
          "danger",
          "Minocycline is contraindicated/avoided in children younger than 8 years because of tooth and bone effects.",
          { age: { lt: 8 } },
        ),
      ),
    ],
  },
  {
    slug: "doxycycline",
    sourceLabel: "DORYX doxycycline ARTG/PI and PBS search",
    sources: [
      artg("30100", "TGA ARTG 30100: DORYX doxycycline 100 mg capsule bottle", "Doryx doxycycline ARTG 30100"),
      piFromArtg("30100", "DORYX Australian PI linked from ARTG 30100", "Doxycycline Product Information", antimicrobialSupports),
      pbs("doxycycline"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Children < 8 years old (permanent tooth staining/bone effects).",
        "Narrows doxycycline paediatric patient-context metadata to the source-backed under-8 age threshold.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["paediatric"],
          "contraindication",
          "danger",
          "Doxycycline is contraindicated/avoided in children younger than 8 years because of tooth and bone effects.",
          { age: { lt: 8 } },
        ),
      ),
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "SAFE — Doxycycline does not require renal dose adjustment in renal impairment.",
        "Changes doxycycline renal metadata from contraindication to source-backed safe-use information.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "info", "info", "Doxycycline generally does not require renal dose adjustment."),
      ),
    ],
  },
  {
    slug: "ertapenem",
    sourceLabel: "INVANZ ertapenem ARTG/PI and PBS check",
    sources: [
      artg("81449", "TGA ARTG 81449: INVANZ ertapenem 1 g powder for injection", "Invanz ertapenem ARTG 81449"),
      piFromArtg("81449", "INVANZ Australian PI linked from ARTG 81449", "Ertapenem Product Information", antimicrobialSupports),
      pbs("ertapenem", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyCautionMetadataEdit(
        drug,
        primaryIds,
        "Ertapenem pregnancy row is Category B3/benefit-risk caution, not an automatic contraindication alert.",
      ),
      rowEdit(
        drug,
        "mon",
        "Bedside",
        "Observe for neurological changes, myoclonus or seizures, especially in older adults or renal impairment.",
        "Keeps older-adult neurotoxicity monitoring visible while changing patient-context action from dose-adjust to monitor.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults need monitoring for carbapenem neurotoxicity during ertapenem treatment.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "meropenem",
    sourceLabel: "MEROPENEM-AFT ARTG/PI and PBS check",
    sources: [
      artg("384155", "TGA ARTG 384155: MEROPENEM-AFT 500 mg powder for injection", "Meropenem-AFT ARTG 384155"),
      piFromArtg("384155", "MEROPENEM-AFT Australian PI linked from ARTG 384155", "Meropenem Product Information", antimicrobialSupports),
      pbs("meropenem", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Meropenem pregnancy row is Category B2/source-reviewed benefit-risk context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "metronidazole",
    sourceLabel: "FLAGYL/metronidazole ARTG/CMI and PBS search",
    sources: [
      artg("12728", "TGA ARTG 12728: Pfizer metronidazole 5 mg/mL injection", "Metronidazole injection ARTG 12728"),
      cmiFromUrl(
        "medicines-org-flagyl-cmi",
        "Australian CMI: Flagyl metronidazole",
        "https://apps.medicines.org.au/mob/item.cfm?handle=vtcflagy&src=Direct&type=cmi",
        "Flagyl metronidazole Australian CMI",
        antimicrobialSupports,
      ),
      pbs("metronidazole"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyCautionMetadataEdit(
        drug,
        primaryIds,
        "Metronidazole pregnancy row is Category B2/benefit-risk caution, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "moxifloxacin",
    sourceLabel: "AVELOX moxifloxacin ARTG/PI and PBS search",
    sources: [
      artg("75766", "TGA ARTG 75766: AVELOX moxifloxacin 400 mg tablet", "Avelox moxifloxacin ARTG 75766"),
      piFromArtg("75766", "AVELOX Australian PI linked from ARTG 75766", "Moxifloxacin Product Information", antimicrobialSupports),
      artg("78977", "TGA ARTG 78977: AVELOX IV moxifloxacin 400 mg infusion", "Avelox IV ARTG 78977"),
      pbs("moxifloxacin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Baseline **QTc** > 500 ms, history of quinolone-associated tendon disorder, or major aortic aneurysm/dissection risk without specialist justification.",
        "Aligns moxifloxacin contraindication wording and patient-context matching with marked QTc and serious fluoroquinolone risk.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "Moxifloxacin requires avoidance/review with marked QTc prolongation or major QT-prolonging combinations.",
          { qtc: { gte: 500 } },
        ),
      ),
      rowEdit(
        drug,
        "contra",
        "Pregnancy / Paeds",
        "CAUTION — **Pregnancy** Category B3; avoid routine use in pregnancy or children/adolescents unless benefits outweigh risks and no safer option is suitable.",
        "Recasts pregnancy/paediatric wording from blanket absolute contraindication to source-backed benefit-risk caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["pregnancy", "paediatric"],
          "caution",
          "caution",
          "Moxifloxacin pregnancy/paediatric row is a source-backed benefit-risk caution rather than an automatic absolute contraindication.",
          { age: { lt: 18 } },
        ),
      ),
      rowEdit(
        drug,
        "mon",
        "Cardiac",
        "Baseline **ECG** is recommended in older adults, QT-risk patients, electrolyte disturbance, or when combining with other QT-prolonging medicines.",
        "Changes older-adult ECG metadata from dose-adjust to monitoring and clarifies QT-risk context.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly", "qtc"], "monitor", "caution", "Monitor ECG/QTc risk when prescribing moxifloxacin to older adults or QT-risk patients.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "norfloxacin",
    sourceLabel: "APO-NORFLOXACIN ARTG/PI and PBS check",
    sources: [
      artg("155546", "TGA ARTG 155546: APO-NORFLOXACIN norfloxacin 400 mg tablet bottle", "APO-Norfloxacin ARTG 155546"),
      piFromArtg("155546", "APO-NORFLOXACIN Australian PI linked from ARTG 155546", "Norfloxacin Product Information", antimicrobialSupports),
      cmiFromUrl(
        "nufloxib-cmi",
        "Australian CMI: Nufloxib norfloxacin",
        "https://www.nps.org.au/assets/medicines/f4b3dd3e-b14b-4cd7-889b-a53300ff0321.pdf",
        "Nufloxib norfloxacin Australian Consumer Medicine Information",
        antimicrobialSupports,
      ),
      pbs("norfloxacin", "pbs-not-listed-checked"),
    ],
  },
  {
    slug: "amoxicillin",
    sourceLabel: "AMOXYCILLIN SANDOZ ARTG/PI and PBS search",
    sources: [
      artg("63332", "TGA ARTG 63332: AMOXYCILLIN SANDOZ 250 mg capsule", "Amoxycillin Sandoz ARTG 63332"),
      piFromArtg("63332", "AMOXYCILLIN SANDOZ Australian PI linked from ARTG 63332", "Amoxicillin Product Information", antimicrobialSupports),
      pbs("amoxicillin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal Impairment",
        "MANDATORY — Reduce dose frequency if **eGFR** < 30.",
        "Changes amoxicillin renal patient-context metadata from automatic contraindication to dose-adjust caution at the row's severe renal threshold.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "dose-adjust", "caution", "Amoxicillin dose interval should be adjusted in severe renal impairment.", {
          egfr: { lt: 30 },
        }),
      ),
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Amoxicillin pregnancy row is Category A/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "amoxicillin-clavulanate",
    sourceLabel: "AUGMENTIN DUO FORTE ARTG/PI and PBS search",
    sources: [
      artg("406957", "TGA ARTG 406957: AUGMENTIN DUO FORTE tablet", "Augmentin Duo Forte ARTG 406957"),
      piFromArtg("406957", "AUGMENTIN DUO FORTE Australian PI linked from ARTG 406957", "Amoxicillin/clavulanate Product Information", antimicrobialSupports),
      pbs("amoxicillin clavulanate"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B1. Generally acceptable when indicated; avoid unnecessary late-pregnancy/prolonged use and use only when benefits outweigh neonatal GI-risk concerns.",
        "Removes blanket paediatric contraindication metadata and frames amoxicillin/clavulanate pregnancy as a benefit-risk caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["pregnancy"], "caution", "caution", "Amoxicillin/clavulanate pregnancy row is a source-backed benefit-risk caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "benzathine-benzylpenicillin",
    sourceLabel: "BICILLIN L-A ARTG/PI, shortage notice, and PBS search",
    sources: [
      artg("147169", "TGA ARTG 147169: BICILLIN L-A benzathine benzylpenicillin 1,200,000 units syringe", "Bicillin L-A ARTG 147169"),
      piFromArtg("147169", "BICILLIN L-A Australian PI linked from ARTG 147169", "Benzathine benzylpenicillin Product Information", antimicrobialSupports),
      directSource(
        "tga-bicillin-shortage",
        "tga-safety-alert",
        "TGA shortage notice: Bicillin L-A benzathine benzylpenicillin",
        "https://www.tga.gov.au/safety/shortages/information-about-major-medicine-shortages/about-2024-2025-shortage-bicillin-l-benzathine-benzylpenicillin-tetrahydrate-prefilled-syringe-injection",
        "TGA Bicillin L-A benzathine benzylpenicillin shortage",
        ["Australian access/shortage status", "section 19A alternative access context"],
      ),
      pbs("benzathine benzylpenicillin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Benzathine benzylpenicillin pregnancy row is Category A/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "dicloxacillin",
    sourceLabel: "DICLOXACILLIN VIATRIS/ARX ARTG/PI and PBS search",
    sources: [
      artg("289107", "TGA ARTG 289107: DICLOXACILLIN VIATRIS 500 mg capsule", "Dicloxacillin Viatris ARTG 289107"),
      piFromArtg("289107", "DICLOXACILLIN VIATRIS Australian PI linked from ARTG 289107", "Dicloxacillin Product Information", antimicrobialSupports),
      artg("391292", "TGA ARTG 391292: ARX-DICLOXACILLIN 500 mg capsule", "ARX-Dicloxacillin ARTG 391292"),
      pbs("dicloxacillin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — History of dicloxacillin/flucloxacillin-induced liver injury or severe penicillin allergy.",
        "Adds hepatic patient-context metadata to the source-backed prior antistaphylococcal-penicillin liver-injury contraindication.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["hepatic", "allergy-pcn"], "contraindication", "danger", "Avoid dicloxacillin after dicloxacillin/flucloxacillin liver injury or severe penicillin allergy."),
      ),
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Dicloxacillin pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "flucloxacillin",
    sourceLabel: "STAPHYLEX/FLUCLOXACILLIN ARTG/PI and PBS search",
    sources: [
      artg("17683", "TGA ARTG 17683: STAPHYLEX flucloxacillin 250 mg capsule", "Staphylex flucloxacillin ARTG 17683"),
      piFromArtg("17683", "STAPHYLEX Australian PI linked from ARTG 17683", "Flucloxacillin oral Product Information", antimicrobialSupports),
      artg("414669", "TGA ARTG 414669: FLUCLOXACILLIN EUGIA 500 mg powder for injection", "Flucloxacillin Eugia ARTG 414669"),
      piFromArtg("414669", "FLUCLOXACILLIN EUGIA Australian PI linked from ARTG 414669", "Flucloxacillin injection Product Information", antimicrobialSupports),
      pbs("flucloxacillin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Flucloxacillin pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "phenoxymethylpenicillin",
    sourceLabel: "CILICAINE VK ARTG/PI and PBS search",
    sources: [
      artg("339013", "TGA ARTG 339013: CILICAINE VK phenoxymethylpenicillin 250 mg capsule", "Cilicaine VK ARTG 339013"),
      piFromArtg("339013", "CILICAINE VK Australian PI linked from ARTG 339013", "Phenoxymethylpenicillin Product Information", antimicrobialSupports),
      pbs("phenoxymethylpenicillin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Phenoxymethylpenicillin pregnancy row is Category A/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "piperacillin-tazobactam",
    sourceLabel: "PIPERACILLIN/TAZOBACTAM KABI ARTG/PI and PBS check",
    sources: [
      artg("311283", "TGA ARTG 311283: PIPERACILLIN/TAZOBACTAM KABI 4 g/0.5 g powder for injection", "Piperacillin/tazobactam Kabi ARTG 311283"),
      piFromArtg("311283", "PIPERACILLIN/TAZOBACTAM KABI Australian PI linked from ARTG 311283", "Piperacillin/tazobactam Product Information", antimicrobialSupports),
      pbs("piperacillin tazobactam", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Piperacillin/tazobactam pregnancy row is Category B1/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "fosfomycin",
    sourceLabel: "MONUROL fosfomycin AusPAR/CMI and PBS search",
    sources: [
      directSource(
        "tga-auspar-fosfomycin",
        "tga-artg",
        "TGA AusPAR: Fosfomycin trometamol / Monurol",
        "https://www.tga.gov.au/resources/auspar/auspar-fosfomycin-trometamol",
        "TGA AusPAR fosfomycin trometamol Monurol",
        ["Australian regulatory assessment anchor", "Monurol product identity"],
      ),
      directSource(
        "tga-auspar-fosfomycin-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for fosfomycin trometamol",
        "https://www.tga.gov.au/node/288967",
        "TGA AusPAR fosfomycin Product Information",
        antimicrobialSupports,
        ["AusPAR PI attachment is used as the public PI source for this pass; recheck current ARTG/PI links before production prescribing reliance."],
      ),
      cmiFromUrl(
        "acsqhc-monurol-cmi",
        "Australian CMI: Monurol fosfomycin",
        "https://www.safetyandquality.gov.au/medicine-finder/monurol-granules-for-oral-solution",
        "Monurol fosfomycin Australian CMI",
        antimicrobialSupports,
      ),
      pbs("fosfomycin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — **eGFR** < 30, severe systemic infection, pyelonephritis.",
        "Adds renal patient-context metadata to the source-backed fosfomycin severe renal impairment/pyelonephritis contraindication row.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Avoid fosfomycin for severe renal impairment or upper/systemic UTI presentations.", {
          egfr: { lt: 30 },
        }),
      ),
      pregnancyInfoMetadataEdit(
        drug,
        primaryIds,
        "Fosfomycin pregnancy row is Category B2/source-reviewed safe-use context, not an automatic contraindication alert.",
      ),
    ],
  },
  {
    slug: "dulaglutide",
    sourceLabel: "TRULICITY ARTG/PI, PBS search, and TGA GLP-1 aspiration warning",
    sources: [
      artg("217965", "TGA ARTG 217965: TRULICITY dulaglutide 1.5 mg/0.5 mL prefilled pen", "Trulicity dulaglutide ARTG 217965"),
      piFromArtg("217965", "TRULICITY Australian PI linked from ARTG 217965", "Trulicity dulaglutide Product Information", diabetesSupports),
      directSource(
        "tga-glp1-aspiration-alert",
        "tga-safety-alert",
        "TGA Medicines Safety Update: GLP-1/GIP medicines and aspiration risk during anaesthesia or deep sedation",
        "https://www.tga.gov.au/node/499267",
        "TGA GLP-1 receptor agonist aspiration warning dulaglutide semaglutide",
        ["GLP-1 delayed gastric emptying warning", "anaesthesia/deep sedation aspiration-risk counselling"],
      ),
      pbs("dulaglutide"),
    ],
  },
  {
    slug: "exenatide",
    sourceLabel: "BYETTA/BYDUREON AusPAR PI and PBS search",
    sources: [
      directSource(
        "tga-auspar-exenatide-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for exenatide",
        "https://www.tga.gov.au/sites/default/files/auspar-exenatide-130205-pi.pdf",
        "TGA AusPAR exenatide Product Information Byetta Bydureon",
        diabetesSupports,
        ["AusPAR PI attachment is used because a current ARTG PI page was not identified during this pass; recheck current sponsor PI before production prescribing reliance."],
      ),
      directSource(
        "tga-auspar-exenatide",
        "tga-artg",
        "TGA AusPAR: Exenatide",
        "https://www.tga.gov.au/resources/auspar/auspar-exenatide-0",
        "TGA AusPAR Exenatide Byetta Bydureon",
        ["Australian regulatory assessment anchor", "exenatide product identity"],
      ),
      directSource(
        "tga-glp1-aspiration-alert",
        "tga-safety-alert",
        "TGA Medicines Safety Update: GLP-1/GIP medicines and aspiration risk during anaesthesia or deep sedation",
        "https://www.tga.gov.au/node/499267",
        "TGA GLP-1 receptor agonist aspiration warning exenatide",
        ["GLP-1 delayed gastric emptying warning", "anaesthesia/deep sedation aspiration-risk counselling"],
      ),
      pbs("exenatide"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Severe renal impairment (**eGFR** < 30), history of pancreatitis, severe gastroparesis.",
        "Aligns exenatide renal patient-context threshold with the source-backed row wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Exenatide is contraindicated/avoided in severe renal impairment.", {
          egfr: { lt: 30 },
        }),
      ),
    ],
  },
  {
    slug: "semaglutide",
    sourceLabel: "OZEMPIC TGA evidence, PBS search, and TGA GLP-1 aspiration warning",
    sources: [
      artg("315107", "TGA ARTG 315107: OZEMPIC semaglutide injection", "Ozempic semaglutide ARTG 315107"),
      piFromArtg("315107", "OZEMPIC Australian PI linked from ARTG 315107", "Ozempic semaglutide Product Information", diabetesSupports),
      directSource(
        "tga-glp1-aspiration-alert",
        "tga-safety-alert",
        "TGA Medicines Safety Update: GLP-1/GIP medicines and aspiration risk during anaesthesia or deep sedation",
        "https://www.tga.gov.au/node/499267",
        "TGA GLP-1 receptor agonist aspiration warning semaglutide",
        ["GLP-1 delayed gastric emptying warning", "anaesthesia/deep sedation aspiration-risk counselling"],
      ),
      pbs("semaglutide"),
    ],
  },
  {
    slug: "humalog-mix-25-50",
    sourceLabel: "HUMALOG MIX25 ARTG/PI and PBS search",
    sources: [
      artg("69163", "TGA ARTG 69163: HUMALOG MIX25 insulin lispro multidose cartridge", "Humalog Mix25 insulin lispro ARTG 69163"),
      piFromArtg("69163", "HUMALOG MIX25 Australian PI linked from ARTG 69163", "Humalog Mix25 insulin lispro Product Information", diabetesSupports),
      pbs("insulin lispro mix"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Humalog Mix pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-aspart",
    sourceLabel: "NOVORAPID ARTG/PI and PBS search",
    sources: [
      artg("133443", "TGA ARTG 133443: NOVORAPID insulin aspart 100 U/mL multidose vial", "NovoRapid insulin aspart ARTG 133443"),
      piFromArtg("133443", "NOVORAPID Australian PI linked from ARTG 133443", "NovoRapid insulin aspart Product Information", diabetesSupports),
      pbs("insulin aspart"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Insulin aspart pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-degludec",
    sourceLabel: "TRESIBA ARTG/AusPAR PI and PBS search",
    sources: [
      artg("468605", "TGA ARTG 468605: TRESIBA FLEXPEN insulin degludec 100 U/mL", "Tresiba insulin degludec ARTG 468605"),
      directSource(
        "tga-auspar-tresiba-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for Tresiba insulin degludec",
        "https://www.tga.gov.au/sites/default/files/auspar-tresiba-180522-pi.pdf",
        "TGA AusPAR Tresiba insulin degludec Product Information",
        diabetesSupports,
        ["AusPAR PI attachment is used as the exact public PI source for this pass; recheck current ARTG/PI links before production prescribing reliance."],
      ),
      pbs("insulin degludec"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Insulin degludec pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-detemir",
    sourceLabel: "LEVEMIR ARTG, AusPAR PI, and PBS search",
    sources: [
      artg("172234", "TGA ARTG 172234: LEVEMIR FLEXPEN insulin detemir 100 U/mL", "Levemir FlexPen insulin detemir ARTG 172234"),
      directSource(
        "tga-auspar-levemir-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for Levemir insulin detemir",
        "https://www.tga.gov.au/sites/default/files/auspar-insulin-detemir-rys-140328-pi.pdf",
        "TGA AusPAR Levemir insulin detemir Product Information",
        diabetesSupports,
        ["AusPAR PI attachment is used because a current ARTG PI page was not identified during this pass; recheck current sponsor PI before production prescribing reliance."],
      ),
      pbs("insulin detemir"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Insulin detemir pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-glargine",
    sourceLabel: "LANTUS/TOUJEO/BASAGLAR TGA evidence and PBS search",
    sources: [
      artg("407544", "TGA ARTG 407544: Lantus Cartridge insulin glargine", "Lantus insulin glargine ARTG 407544"),
      directSource(
        "tga-auspar-glargine-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for insulin glargine",
        "https://www.tga.gov.au/sites/default/files/auspar-insulin-glargine-rbe-170106-pi.pdf",
        "TGA AusPAR insulin glargine Product Information",
        diabetesSupports,
        ["AusPAR PI attachment is used as a public PI anchor for insulin glargine; recheck the current brand-specific PI before production prescribing reliance."],
      ),
      pbs("insulin glargine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Insulin glargine pregnancy row is framed as safe/accepted in context and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-glulisine",
    sourceLabel: "APIDRA ARTG/PI and PBS search",
    sources: [
      artg("99145", "TGA ARTG 99145: APIDRA insulin glulisine 100 IU/mL vial", "Apidra insulin glulisine ARTG 99145"),
      piFromArtg("99145", "APIDRA Australian PI linked from ARTG 99145", "Apidra insulin glulisine Product Information", diabetesSupports),
      pbs("insulin glulisine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Insulin glulisine pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "insulin-lispro",
    sourceLabel: "HUMALOG ARTG/PI and PBS search",
    sources: [
      artg("53488", "TGA ARTG 53488: HUMALOG insulin lispro 100 IU/mL multidose vial", "Humalog insulin lispro ARTG 53488"),
      piFromArtg("53488", "HUMALOG Australian PI linked from ARTG 53488", "Humalog insulin lispro Product Information", diabetesSupports),
      pbs("insulin lispro"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Insulin lispro pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "novomix-30",
    sourceLabel: "NOVOMIX 30 ARTG/PI and PBS search",
    sources: [
      artg("143165", "TGA ARTG 143165: NOVOMIX 30 PENFILL insulin aspart/protamine cartridge", "NovoMix 30 ARTG 143165"),
      piFromArtg("143165", "NOVOMIX 30 Australian PI linked from ARTG 143165", "NovoMix 30 Product Information", diabetesSupports),
      pbs("insulin aspart protamine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("NovoMix 30 pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "acarbose",
    sourceLabel: "ACARBOSE VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("226797", "TGA ARTG 226797: ACARBOSE VIATRIS acarbose 100 mg tablet", "Acarbose Viatris ARTG 226797"),
      piFromArtg("226797", "ACARBOSE VIATRIS Australian PI linked from ARTG 226797", "Acarbose Product Information", diabetesSupports),
      pbs("acarbose", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Acarbose pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "dapagliflozin",
    sourceLabel: "FORXIGA ARTG, TGA PI evidence, and PBS search",
    sources: [
      artg("180147", "TGA ARTG 180147: FORXIGA dapagliflozin 10 mg tablet", "Forxiga dapagliflozin ARTG 180147"),
      directSource(
        "tga-auspar-forxiga-pi",
        "tga-pi",
        "TGA AusPAR attachment: Product Information for dapagliflozin",
        "https://www.tga.gov.au/resources/auspar/auspar-forxiga",
        "TGA AusPAR Forxiga dapagliflozin Product Information",
        diabetesSupports,
        ["AusPAR page links the PI attachment; recheck the current ARTG/PI link before production prescribing reliance."],
      ),
      pbs("dapagliflozin"),
    ],
  },
  {
    slug: "empagliflozin",
    sourceLabel: "JARDIANCE ARTG, TGA AusPAR/PI evidence, and PBS search",
    sources: [
      artg("208829", "TGA ARTG 208829: JARDIANCE empagliflozin 10 mg tablet", "Jardiance empagliflozin ARTG 208829"),
      directSource(
        "tga-auspar-jardiance-pi",
        "tga-pi",
        "TGA AusPAR evidence for empagliflozin/Jardiance",
        "https://www.tga.gov.au/sites/default/files/auspar-empagliflozin-171026.pdf",
        "TGA AusPAR Jardiance empagliflozin Product Information",
        diabetesSupports,
        ["AusPAR evidence is used as the public source anchor for this pass; recheck current ARTG/PI links before production prescribing reliance."],
      ),
      pbs("empagliflozin"),
    ],
  },
  {
    slug: "gliclazide",
    sourceLabel: "GLICLAZIDE MR ARTG/PI and PBS search",
    sources: [
      artg("316936", "TGA ARTG 316936: PHARMACOR GLICLAMIRON gliclazide MR 60 mg tablet", "Gliclazide MR ARTG 316936"),
      piFromArtg("316936", "GLICLAZIDE MR Australian PI linked from ARTG 316936", "Gliclazide MR Product Information", diabetesSupports),
      pbs("gliclazide"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Renal / Hepatic",
        "HIGH — Avoid in severe renal (**eGFR** < 30) or hepatic failure due to drug accumulation leading to profound hypos.",
        "Aligns gliclazide renal patient-context threshold with the row's severe-renal-impairment wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal", "hepatic"], "contraindication", "danger", "Avoid gliclazide in severe renal or hepatic failure.", {
          egfr: { lt: 30 },
        }),
      ),
      rowEdit(
        drug,
        "risk",
        "Immunological",
        "MODERATE — Sulfa-allergy cross-reactivity (rash).",
        "Removes incorrect penicillin-allergy matching from the gliclazide sulfonamide-allergy warning.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["allergy-sulfa"], "caution", "caution", "Gliclazide sulfonamide-allergy row should not trigger penicillin-allergy alerts."),
      ),
    ],
  },
  {
    slug: "glipizide",
    sourceLabel: "MINIDIAB/glipizide ARTG, PI/CMI, and PBS search",
    sources: [
      artg("15421", "TGA ARTG 15421: MINIDIAB glipizide 5 mg tablet", "Minidiab glipizide ARTG 15421"),
      directSource(
        "medicines-org-minidiab-pi",
        "tga-pi",
        "Australian Product Information: MINIDIAB glipizide",
        "https://apps.medicines.org.au/files/pfpmindt.pdf",
        "MINIDIAB glipizide Australian Product Information",
        diabetesSupports,
      ),
      cmiFromUrl(
        "medicines-org-minidiab-cmi",
        "Australian CMI: MINIDIAB glipizide",
        "https://apps.medicines.org.au/mob/item.cfm?handle=pfcmindt&src=Updated+products&type=cmi",
        "MINIDIAB glipizide Australian Consumer Medicine Information",
        diabetesSupports,
      ),
      pbs("glipizide", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug) => [
      rowEdit(
        drug,
        "risk",
        "Immunological",
        "MODERATE — Sulfa-allergy cross-reactivity.",
        "Removes incorrect penicillin-allergy matching from the glipizide sulfonamide-allergy warning.",
        [],
        "data-contract",
        "tga-artg",
        patient(["allergy-sulfa"], "caution", "caution", "Glipizide sulfonamide-allergy row should not trigger penicillin-allergy alerts."),
      ),
    ],
  },
  {
    slug: "linagliptin",
    sourceLabel: "TRAJENTA ARTG/PI and PBS search",
    sources: [
      artg("175499", "TGA ARTG 175499: TRAJENTA linagliptin 5 mg tablet", "Trajenta linagliptin ARTG 175499"),
      piFromArtg("175499", "TRAJENTA Australian PI linked from ARTG 175499", "Trajenta linagliptin Product Information", diabetesSupports),
      pbs("linagliptin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Linagliptin pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "metformin",
    sourceLabel: "DIABEX ARTG/PI and PBS search",
    sources: [
      artg("40806", "TGA ARTG 40806: DIABEX metformin hydrochloride 500 mg tablet", "Diabex metformin ARTG 40806"),
      piFromArtg("40806", "DIABEX Australian PI linked from ARTG 40806", "Diabex metformin Product Information", diabetesSupports),
      pbs("metformin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — Severe renal impairment (**eGFR** < 30), severe tissue hypoxia (acute MI, acute decompensated heart failure, severe sepsis), acute severe liver disease.",
        "Aligns metformin renal patient-context threshold with the row's severe-renal-impairment wording.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["renal"], "contraindication", "danger", "Avoid metformin in severe renal impairment because of lactic-acidosis risk.", {
          egfr: { lt: 30 },
        }),
      ),
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Metformin pregnancy row is framed as safe/widely used and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "sitagliptin",
    sourceLabel: "JANUVIA ARTG/PI and PBS search",
    sources: [
      artg("408437", "TGA ARTG 408437: JANUVIA sitagliptin 25 mg tablet", "Januvia sitagliptin ARTG 408437"),
      piFromArtg("408437", "JANUVIA Australian PI linked from ARTG 408437", "Januvia sitagliptin Product Information", diabetesSupports),
      pbs("sitagliptin"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Sitagliptin pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "dexamethasone",
    sourceLabel: "DEXAMETHASONE VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("163200", "TGA ARTG 163200: DEXAMETHASONE VIATRIS dexamethasone sodium phosphate injection", "Dexamethasone Viatris ARTG 163200"),
      piFromArtg("163200", "DEXAMETHASONE VIATRIS Australian PI linked from ARTG 163200", "Dexamethasone sodium phosphate Product Information", corticosteroidSupports),
      pbs("dexamethasone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Dexamethasone pregnancy row is a benefit-risk caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "fludrocortisone",
    sourceLabel: "FLUDROCORTISONE MEDSURGE/MEDICIANZ ARTG, CMI, and PBS search",
    sources: [
      artg("346714", "TGA ARTG 346714: FLUDROCORTISONE MEDICIANZ fludrocortisone acetate 100 microgram tablet", "Fludrocortisone ARTG 346714"),
      cmiFromUrl(
        "fludrocortisone-medsurge-cmi",
        "Fludrocortisone Medsurge Australian Consumer Medicine Information",
        "https://www.safetyandquality.gov.au/medicine-finder/fludrocortisone-medsurge",
        "Fludrocortisone Medsurge Consumer Medicine Information",
        corticosteroidSupports,
      ),
      pbs("fludrocortisone"),
    ],
  },
  {
    slug: "hydrocortisone",
    sourceLabel: "HYDROCORTISONE JUNO ARTG/PI and PBS search",
    sources: [
      artg("377148", "TGA ARTG 377148: HYDROCORTISONE JUNO hydrocortisone sodium succinate injection", "Hydrocortisone Juno ARTG 377148"),
      piFromArtg("377148", "HYDROCORTISONE JUNO Australian PI linked from ARTG 377148", "Hydrocortisone sodium succinate Product Information", corticosteroidSupports),
      pbs("hydrocortisone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyInfo("Hydrocortisone pregnancy row is Category A/safe and should not trigger a contraindication alert."),
      ),
    ],
  },
  {
    slug: "methylprednisolone",
    sourceLabel: "DEPO-MEDROL/METHYLPRED ARTG/PI and PBS search",
    sources: [
      artg("12299", "TGA ARTG 12299: DEPO-MEDROL methylprednisolone acetate injection", "Depo-Medrol methylprednisolone ARTG 12299"),
      piFromArtg("12299", "DEPO-MEDROL Australian PI linked from ARTG 12299", "Methylprednisolone acetate Product Information", corticosteroidSupports),
      artg("145103", "TGA ARTG 145103: METHYLPRED methylprednisolone sodium succinate injection", "Methylprednisolone sodium succinate ARTG 145103"),
      pbs("methylprednisolone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Methylprednisolone pregnancy row is Category A but framed as high-dose caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "prednisolone",
    sourceLabel: "SOLONE prednisolone ARTG/PI and PBS search",
    sources: [
      artg("13468", "TGA ARTG 13468: SOLONE prednisolone 25 mg tablet", "Solone prednisolone ARTG 13468"),
      piFromArtg("13468", "SOLONE Australian PI linked from ARTG 13468", "Solone prednisolone Product Information", corticosteroidSupports),
      pbs("prednisolone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Prednisolone pregnancy row is Category A but chronic-use caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "prednisone",
    sourceLabel: "predniSONE ARTG/AusPAR evidence and PBS search",
    sources: [
      artg("400512", "TGA ARTG 400512: predniSONE tablet 20 mg", "Prednisone ARTG 400512"),
      directSource(
        "tga-auspar-prednisone",
        "tga-pi",
        "TGA AusPAR: prednisone tablet strengths and Product Information context",
        "https://www.tga.gov.au/sites/default/files/auspar-prednisone-130613.pdf",
        "TGA AusPAR prednisone Product Information context",
        corticosteroidSupports,
        ["AusPAR source is used as the public PI/regulatory context anchor for this pass; recheck current sponsor PI before production prescribing reliance."],
      ),
      pbs("prednisone"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Prednisone pregnancy row is Category A but chronic-use caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "acetylcysteine",
    sourceLabel: "ACETYLCYSTEINE-LINK ARTG/PI and PBS search",
    sources: [
      artg("170803", "TGA ARTG 170803: ACETYLCYSTEINE-LINK INJECTION acetylcysteine 2 g/10 mL concentrated injection ampoule", "Acetylcysteine-Link injection ARTG 170803"),
      piFromArtg("170803", "ACETYLCYSTEINE-LINK Australian PI linked from ARTG 170803", "Acetylcysteine injection Product Information", antidoteSupports),
      pbs("acetylcysteine"),
    ],
  },
  {
    slug: "flumazenil",
    sourceLabel: "FLUMAZENIL KABI ARTG/PI and PBS search",
    sources: [
      artg("260017", "TGA ARTG 260017: FLUMAZENIL KABI flumazenil 1 mg/10 mL solution for injection ampoules", "Flumazenil Kabi ARTG 260017"),
      piFromArtg("260017", "FLUMAZENIL KABI Australian PI linked from ARTG 260017", "Flumazenil Product Information", antidoteSupports),
      pbs("flumazenil", "pbs-not-listed-checked"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      pregnancyMetadataEdit(
        drug,
        primaryIds,
        pregnancyCaution("Flumazenil pregnancy row is Category B3/caution, not an automatic contraindication alert."),
      ),
    ],
  },
  {
    slug: "naloxone",
    sourceLabel: "NARCAN/NYXOID ARTG/PI and PBS search",
    sources: [
      artg("57306", "TGA ARTG 57306: NARCAN naloxone hydrochloride 400 microgram/1 mL injection ampoule", "Narcan naloxone injection ARTG 57306"),
      piFromArtg("57306", "NARCAN Australian PI linked from ARTG 57306", "Naloxone injection Product Information", antidoteSupports),
      artg("309381", "TGA ARTG 309381: NYXOID naloxone hydrochloride dihydrate 2.2 mg/actuation nasal spray vial", "Nyxoid naloxone nasal spray ARTG 309381"),
      pbs("naloxone"),
    ],
  },
];

export const HIGH_RISK_GENERAL_APPRAISERS: Record<string, SourceReviewAppraiser> = Object.fromEntries(
  configs.map((config) => [config.slug, makeAppraiser(config)]),
);
