import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  SOURCE_REVIEW_POLICY_VERSION,
  sourceReviewEvidenceFileSchema,
  type ProposedSnapshotEdit,
  type PublicSourceType,
  type SourceEvidence,
  type SourceReviewEvidenceFile,
} from "./source-review-policy.js";
import {
  SOURCE_REVIEW_APPRAISERS,
  type SourceReviewAppraiser,
} from "./source-review-appraiser-registry.js";
import { getSourceGapScaffold, hasSourceGapScaffold } from "./source-review-source-gap-scaffolds.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");
const REPORTS_DIR = path.resolve(ROOT, "reports");
const SOURCE_CACHE_DIR = path.resolve(REPORTS_DIR, "source-cache");
const EVIDENCE_PATH = path.resolve(REPORTS_DIR, "source-review-evidence.json");

interface DrugRecord {
  slug: string;
  name: string;
  category?: string;
  schedule?: string;
}

interface BatchSourceTemplate {
  sourceId: string;
  sourceType: PublicSourceType;
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface BatchRule {
  group: string;
  description: string;
  priorityNotes: string[];
  include: (drug: DrugRecord) => boolean;
}

interface ResolvedBatch {
  group: string;
  description: string;
  priorityNotes: string[];
  slugs: string[];
}

export type BatchSeedMode = "sources" | "appraise";

export interface BuildEvidenceForBatchOptions {
  mode?: BatchSeedMode;
  slugs?: string[];
  appraisers?: Record<string, SourceReviewAppraiser>;
}

export interface BatchEvidenceBuildResult {
  batch: ResolvedBatch;
  evidenceFile: SourceReviewEvidenceFile;
  mode: BatchSeedMode;
  sourceSeededSlugs: string[];
  appraisedSlugs: string[];
  alreadyCurrentSlugs: string[];
  unappraisedSlugs: string[];
  needsSourcePackSlugs: string[];
  sourceReadyPendingAppraiserSlugs: string[];
  blockedSourceGapSlugs: string[];
  sourceGapScaffoldedSlugs: string[];
  blockedAppraiserErrorSlugs: string[];
  appraiserErrors: Array<{ slug: string; message: string }>;
  editedSlugs: string[];
}

const BATCH_SEED_MODES = ["sources", "appraise"] as const;

function argValue(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const args = process.argv.slice(2);
  const found = args.find((arg) => arg.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")) return args[index + 1];
  return fallback;
}

function parseMode(value: string): BatchSeedMode {
  if ((BATCH_SEED_MODES as readonly string[]).includes(value)) return value as BatchSeedMode;
  throw new Error(`Unknown batch seed mode "${value}". Use one of: ${BATCH_SEED_MODES.join(", ")}.`);
}

function parseOptionalSlugs(value: string): string[] | undefined {
  const slugs = value
    .split(",")
    .map((slug) => slug.trim())
    .filter(Boolean);
  return slugs.length > 0 ? slugs : undefined;
}

function readSnapshot(): DrugRecord[] {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as DrugRecord[];
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function categoryIs(drug: DrugRecord, category: string): boolean {
  return drug.category === category;
}

function categoryIncludes(drug: DrugRecord, text: string): boolean {
  return (drug.category ?? "").includes(text);
}

export const BATCH_GROUP_ORDER = [
  "addiction",
  "antidepressants",
  "antipsychotics-lai",
  "mood-stabilisers-anticonvulsants",
  "adhd-stimulants",
  "sedatives-acute-calming",
  "high-risk-general",
  "remaining-general",
] as const;

const groupRules: Record<(typeof BATCH_GROUP_ORDER)[number], BatchRule> = {
  addiction: {
    group: "addiction",
    description: "Addiction Medicine source pack after the Acamprosate stress test.",
    priorityNotes: [
      "Opioid substitution safety, precipitated withdrawal, overdose risk, QTc, renal/hepatic limits, pregnancy/lactation, PBS/access, interactions, and counselling.",
    ],
    include: (drug) => categoryIs(drug, "Addiction Medicine"),
  },
  antidepressants: {
    group: "antidepressants",
    description: "Psychiatry antidepressant source pack.",
    priorityNotes: [
      "Dose ranges, titration, withdrawal, serotonin toxicity, QTc, pregnancy/lactation, interactions, switching cautions, and PBS/TGA status.",
    ],
    include: (drug) => categoryIs(drug, "Psychiatry - Antidepressants"),
  },
  "antipsychotics-lai": {
    group: "antipsychotics-lai",
    description: "Oral antipsychotic and long-acting injectable antipsychotic source pack.",
    priorityNotes: [
      "Metabolic monitoring, QTc, EPS, prolactin, clozapine safety, LAI initiation/loading, post-injection monitoring, pregnancy/lactation, PBS/TGA status.",
    ],
    include: (drug) =>
      categoryIs(drug, "Psychiatry - Antipsychotics") ||
      categoryIs(drug, "Psychiatry - Depot Antipsychotics") ||
      categoryIs(drug, "Psychiatry - Oral Antipsychotics"),
  },
  "mood-stabilisers-anticonvulsants": {
    group: "mood-stabilisers-anticonvulsants",
    description: "Mood stabiliser and clinically relevant anticonvulsant source pack.",
    priorityNotes: [
      "Therapeutic drug monitoring, teratogenicity, renal/hepatic dosing, toxicity, blood monitoring, interactions, and patient metadata.",
    ],
    include: (drug) =>
      categoryIs(drug, "Psychiatry - Mood Stabilisers") ||
      categoryIs(drug, "Neurology - Anticonvulsants"),
  },
  "adhd-stimulants": {
    group: "adhd-stimulants",
    description: "ADHD and stimulant-like medicines source pack.",
    priorityNotes: [
      "Controlled-drug status, dose ranges, cardiovascular screening, misuse/diversion risk, growth/appetite, pregnancy/lactation, and PBS/TGA status.",
    ],
    include: (drug) =>
      categoryIs(drug, "Psychiatry - ADHD & Stimulants") ||
      categoryIs(drug, "Neurology - ADHD & Cognition"),
  },
  "sedatives-acute-calming": {
    group: "sedatives-acute-calming",
    description: "Sedatives, hypnotics, anxiolytics, and acute calming source pack.",
    priorityNotes: [
      "Respiratory depression, delirium/falls, dependence, withdrawal, rapid tranquillisation, QTc, maximum doses, interactions, and monitoring.",
    ],
    include: (drug) =>
      categoryIs(drug, "Neurology - Sedatives & Hypnotics") ||
      categoryIs(drug, "Psychiatry - Acute Calming & Sedation"),
  },
  "high-risk-general": {
    group: "high-risk-general",
    description: "High-risk general prescribing source pack.",
    priorityNotes: [
      "Renal/hepatic dosing, contraindications, maximum doses, therapeutic monitoring, interactions, anticoagulation, insulin/diabetes safety, antimicrobials, corticosteroids, opioids, antiarrhythmics, and antidotes.",
    ],
    include: (drug) =>
      categoryIncludes(drug, "Analgesia - Opioids") ||
      categoryIncludes(drug, "Haematology -") ||
      categoryIncludes(drug, "Cardiovascular - Antiarrhythmics") ||
      categoryIncludes(drug, "Endocrinology - Insulins") ||
      categoryIncludes(drug, "Endocrinology - Oral Antidiabetics") ||
      categoryIncludes(drug, "Endocrinology - Systemic Corticosteroids") ||
      categoryIncludes(drug, "Infectious Diseases -") ||
      categoryIs(drug, "Toxicology & Antidotes"),
  },
  "remaining-general": {
    group: "remaining-general",
    description: "Remaining general prescribing source pack after priority groups.",
    priorityNotes: [
      "Concise source-backed corrections only; avoid turning entries into exhaustive monographs.",
    ],
    include: () => false,
  },
};

const curatedSources: Record<string, BatchSourceTemplate[]> = {
  acamprosate: [
    {
      sourceId: "acamprosate-tga-artg-286653",
      sourceType: "tga-artg",
      title: "TGA ARTG 286653: ACAMPROSATE-WGR acamprosate calcium 333 mg enteric coated tablets",
      url: "https://www.tga.gov.au/resources/artg/286653",
      lookupTerm: "acamprosate Campral ARTG 286653",
      supports: ["Australian ARTG entry", "product identity", "PI/CMI links available"],
    },
    {
      sourceId: "acamprosate-tga-pi-campral",
      sourceType: "tga-pi",
      title: "CAMPRAL Australian Product Information: acamprosate calcium enteric coated tablets",
      url: "https://apps.medicines.org.au/files/afpcampr.pdf",
      lookupTerm: "Campral Australian Product Information acamprosate calcium",
      supports: [
        "reviewed-full-entry",
        "indication",
        "dose",
        "renal contraindication by serum creatinine threshold",
        "severe hepatic failure contraindication",
        "pregnancy and breastfeeding contraindications",
        "elderly and paediatric cautions",
        "half-life",
        "monitoring depression and suicidality",
      ],
      limitations: [
        "The PI uses serum creatinine for renal contraindication. Any eGFR or CrCl dosing thresholds require a separate source.",
        "Human clinical review remains required before real-world prescribing reliance.",
      ],
    },
    {
      sourceId: "acamprosate-pbs-8357w",
      sourceType: "pbs",
      title: "PBS medicine item 8357W: acamprosate calcium 333 mg enteric tablet",
      url: "https://www.pbs.gov.au/medicine/item/8357W",
      lookupTerm: "PBS 8357W acamprosate calcium 333 mg enteric tablet",
      supports: ["reviewed-full-entry", "PBS item 8357W", "Authority Required (STREAMLINED)", "pack details"],
    },
    {
      sourceId: "acamprosate-australian-prescriber-alcohol-dependence",
      sourceType: "australian-guideline",
      title: "Australian Prescriber: Long-term drug treatment of patients with alcohol dependence",
      url: "https://australianprescriber.tg.org.au/articles/long-term-drug-treatment-of-patients-with-alcohol-dependence.html",
      lookupTerm: "Australian Prescriber acamprosate alcohol dependence first-line abstinence",
      supports: [
        "reviewed-full-entry",
        "naltrexone and acamprosate are first-line treatments",
        "acamprosate is recommended for patients seeking abstinence maintenance",
      ],
      limitations: [
        "Secondary public Australian prescribing review. Exact dose, contraindication, pregnancy, renal, schedule, and PBS facts still use TGA/PBS sources.",
      ],
    },
    {
      sourceId: "acamprosate-dacas-factsheet",
      sourceType: "australian-guideline",
      title: "DACAS GP factsheet: Acamprosate in alcohol dependence",
      url: "https://www.dacas.org.au/clinical-resources/gp-factsheets/acamprosate-alcohol-dependence",
      lookupTerm: "DACAS acamprosate alcohol dependence LFT opioid Child-Pugh C",
      supports: [
        "reviewed-full-entry",
        "acamprosate does not block opioid drugs",
        "severe Child-Pugh C liver failure is contraindicated",
        "LFTs should be part of commencement work-up",
      ],
      limitations: [
        "Secondary public Australian clinical factsheet. Product-specific contraindications and dosing still use the checked Australian PI.",
      ],
    },
  ],
  "buprenorphine-sl-depot": [
    {
      sourceId: "buprenorphine-sl-depot-tga-artg-buvidal-295045",
      sourceType: "tga-artg",
      title: "TGA ARTG 295045: BUVIDAL MONTHLY buprenorphine 64 mg/0.18 mL modified release solution for injection",
      url: "https://www.tga.gov.au/resources/artg/295045",
      lookupTerm: "Buvidal Monthly buprenorphine ARTG 295045",
      supports: ["Australian ARTG entry", "product identity", "PI/CMI links available"],
    },
    {
      sourceId: "buprenorphine-sl-depot-tga-artg-sublocade-303753",
      sourceType: "tga-artg",
      title: "TGA ARTG: SUBLOCADE buprenorphine modified-release injection",
      url: "https://www.tga.gov.au/resources/section-19a-approvals/approval-lapsed-sublocade-buprenorphine-extended-release-300-mg15-ml-injection-usa",
      lookupTerm: "Sublocade buprenorphine AUST R 303753",
      supports: ["Australian product identity", "Sublocade AUST R 303753 reference"],
      limitations: ["Section 19A page is used only to anchor the AUST R identifier; Sublocade clinical claims use the Australian PI."],
    },
    {
      sourceId: "buprenorphine-sl-depot-tga-pi-buvidal",
      sourceType: "tga-pi",
      title: "BUVIDAL Australian Product Information: buprenorphine modified-release injection",
      url: "https://apps.medicines.org.au/files/capbuvwm.pdf",
      lookupTerm: "Buvidal buprenorphine modified-release injection Australian Product Information",
      supports: ["depot buprenorphine formulation", "dose schedules", "contraindications", "precautions"],
    },
    {
      sourceId: "buprenorphine-sl-depot-tga-pi-sublocade",
      sourceType: "tga-pi",
      title: "SUBLOCADE Australian Product Information: buprenorphine extended-release injection",
      url: "https://apps.medicines.org.au/pdf.cfm?drug=Sublocade&handle=irpsublc&src=Updated+Products",
      lookupTerm: "Sublocade buprenorphine Australian Product Information",
      supports: ["depot buprenorphine formulation", "monthly dosing", "administration requirements", "precautions"],
    },
    {
      sourceId: "buprenorphine-sl-depot-pbs-search-buvidal-sublocade",
      sourceType: "pbs",
      title: "PBS search: buprenorphine modified release injection",
      url: "https://www.pbs.gov.au/pbs/search?term=buvidal",
      lookupTerm: "PBS Buvidal Sublocade buprenorphine modified release injection",
      supports: ["pbs-item", "S100 HSD Community Access", "buprenorphine modified release injection strengths"],
      limitations: ["PBS search page is used for listed formulation/access discovery; check individual item/restriction pages before prescribing."],
    },
  ],
  "buprenorphine-naloxone": [
    {
      sourceId: "buprenorphine-naloxone-tga-artg-211117",
      sourceType: "tga-artg",
      title: "TGA ARTG 211117: SUBOXONE buprenorphine/naloxone sublingual film",
      url: "https://www.tga.gov.au/resources/artg/211117",
      lookupTerm: "Suboxone buprenorphine naloxone ARTG 211117",
      supports: ["Australian ARTG entry", "product identity", "PI/CMI links available"],
    },
    {
      sourceId: "buprenorphine-naloxone-tga-pi-suboxone",
      sourceType: "tga-pi",
      title: "SUBOXONE FILM Australian Product Information",
      url: "https://apps.medicines.org.au/files/irpsubsf.pdf",
      lookupTerm: "Suboxone Film Australian Product Information buprenorphine naloxone",
      supports: [
        "reviewed-full-entry",
        "opioid-dependence indication",
        "sublingual and buccal administration",
        "dose adjustment and maintenance",
        "hepatic impairment contraindication and cautions",
        "renal impairment caution",
        "precipitated withdrawal warning",
        "respiratory depression and CNS depressant warnings",
      ],
    },
    {
      sourceId: "buprenorphine-naloxone-tga-cmi-suboxone",
      sourceType: "tga-cmi",
      title: "SUBOXONE Consumer Medicine Information",
      url: "https://apps.medicines.org.au/mob/item.cfm?handle=ircsubsf&src=Direct&type=cmi",
      lookupTerm: "Suboxone Consumer Medicine Information buprenorphine naloxone",
      supports: ["patient-facing formulation and safety information"],
    },
    {
      sourceId: "buprenorphine-naloxone-pbs-search-suboxone",
      sourceType: "pbs",
      title: "PBS search: SUBOXONE Film",
      url: "https://www.pbs.gov.au/pbs/search?term=suboxone",
      lookupTerm: "PBS Suboxone Film buprenorphine naloxone",
      supports: ["pbs-item", "S100 HSD Community Access", "buprenorphine 2 mg + naloxone 500 microgram sublingual film", "buprenorphine 8 mg + naloxone 2 mg sublingual film"],
      limitations: ["PBS search confirms listed Suboxone strengths and S100 HSD schedule; check item pages/restrictions before prescribing."],
    },
  ],
  "bupropion-sr": [
    {
      sourceId: "bupropion-sr-tga-artg-75233",
      sourceType: "tga-artg",
      title: "TGA ARTG 75233: ZYBAN SR bupropion hydrochloride 150 mg tablet blister pack",
      url: "https://www.tga.gov.au/resources/artg/75233",
      lookupTerm: "ZYBAN SR bupropion ARTG 75233",
      supports: ["Australian ARTG entry", "product identity", "PI/CMI links available"],
    },
    {
      sourceId: "bupropion-sr-tga-pi-zyban",
      sourceType: "tga-pi",
      title: "ZYBAN SR Australian Product Information: bupropion hydrochloride sustained-release tablet",
      url: "https://apps.medicines.org.au/files/gwpbupor.pdf",
      lookupTerm: "Zyban SR bupropion Australian Product Information smoking cessation",
      supports: ["smoking cessation indication", "dose schedule", "contraindications", "seizure risk", "interaction precautions"],
    },
  ],
  disulfiram: [
    {
      sourceId: "disulfiram-tga-artg-70468",
      sourceType: "tga-artg",
      title: "TGA ARTG 70468: ANTABUSE disulfiram 200 mg tablet bottle",
      url: "https://www.tga.gov.au/resources/artg/70468",
      lookupTerm: "Antabuse disulfiram ARTG 70468",
      supports: ["Australian ARTG entry", "product identity"],
    },
    {
      sourceId: "disulfiram-tga-pi-antabuse",
      sourceType: "tga-pi",
      title: "ANTABUSE Australian Product Information: disulfiram 200 mg effervescent tablets",
      url: "https://www.safetyandquality.gov.au/medicine-finder/antabuse-effervescent-tablet",
      lookupTerm: "Antabuse disulfiram Australian Product Information",
      supports: [
        "reviewed-full-entry",
        "alcohol-deterrent indication",
        "dose and duration",
        "contraindications",
        "alcohol washout and disulfiram-ethanol reaction warnings",
        "liver monitoring",
        "pregnancy category B2",
        "schedule S4",
      ],
      limitations: ["Medicine Finder renders the Australian PI content; exact ARTG identity is recorded separately from the TGA ARTG page."],
    },
    {
      sourceId: "disulfiram-pbs-not-listed-checked",
      sourceType: "pbs",
      title: "PBS search checked: disulfiram",
      url: "https://www.pbs.gov.au/pbs/search?term=disulfiram",
      lookupTerm: "PBS disulfiram Antabuse",
      supports: ["pbs-not-listed-checked"],
      limitations: ["No PBS item was identified from the public PBS search on the checked date; recheck before making access claims."],
    },
  ],
  methadone: [
    {
      sourceId: "methadone-tga-artg-biodone-64800",
      sourceType: "tga-artg",
      title: "TGA ARTG 64800: BIODONE FORTE methadone hydrochloride oral liquid",
      url: "https://www.tga.gov.au/resources/artg/64800",
      lookupTerm: "Biodone Forte methadone ARTG 64800",
      supports: ["Australian ARTG entry", "product identity"],
    },
    {
      sourceId: "methadone-pbs-13334t",
      sourceType: "pbs",
      title: "PBS medicine item 13334T: methadone hydrochloride oral liquid",
      url: "https://www.pbs.gov.au/medicine/item/13334T",
      lookupTerm: "PBS methadone hydrochloride oral liquid item 13334T",
      supports: ["PBS item", "oral liquid product and pack details"],
    },
    {
      sourceId: "methadone-tga-pi-physeptone",
      sourceType: "tga-pi",
      title: "PHYSEPTONE Australian Product Information: methadone hydrochloride tablets",
      url: "https://apps.medicines.org.au/files/gwpphyse.pdf",
      lookupTerm: "Physeptone methadone Product Information Australia",
      supports: ["methadone contraindications and warnings"],
      limitations: ["Tablet PI may not cover all opioid-dependence liquid dispensing details; use with product-specific sources for OAT edits."],
    },
  ],
  naltrexone: [
    {
      sourceId: "naltrexone-tga-artg-386566",
      sourceType: "tga-artg",
      title: "TGA ARTG 386566: NALTREXONE SXP naltrexone hydrochloride 50 mg tablet blister pack",
      url: "https://www.tga.gov.au/resources/artg/386566",
      lookupTerm: "naltrexone hydrochloride ARTG 386566",
      supports: ["Australian ARTG entry", "product identity", "PI/CMI links available"],
    },
    {
      sourceId: "naltrexone-pbs-8370m",
      sourceType: "pbs",
      title: "PBS medicine item 8370M: naltrexone hydrochloride 50 mg tablet",
      url: "https://www.pbs.gov.au/medicine/item/8370M",
      lookupTerm: "PBS naltrexone hydrochloride 50 mg tablet item 8370M",
      supports: ["PBS item", "tablet formulation"],
    },
  ],
  "nicotine-gum": [
    {
      sourceId: "nicotine-gum-tga-pi-nicorette",
      sourceType: "tga-pi",
      title: "NICORETTE Chewing Gum Australian Product Information",
      url: "https://apps.medicines.org.au/files/pcpnicgu.pdf",
      lookupTerm: "Nicorette gum Australian Product Information nicotine",
      supports: ["gum formulation", "dose limits", "instructions for use", "precautions"],
    },
  ],
  "nicotine-inhalator": [
    {
      sourceId: "nicotine-inhalator-tga-pi-nicorette",
      sourceType: "tga-pi",
      title: "NICORETTE Inhalator Australian Product Information",
      url: "https://apps.medicines.org.au/files/pcpnicin.pdf",
      lookupTerm: "Nicorette inhalator Australian Product Information nicotine",
      supports: ["inhalator formulation", "dose limits", "instructions for use", "precautions"],
    },
  ],
  "nicotine-lozenge": [
    {
      sourceId: "nicotine-lozenge-tga-pi-nicorette",
      sourceType: "tga-pi",
      title: "NICORETTE Lozenge Australian Product Information",
      url: "https://apps.medicines.org.au/mob/item.cfm?fmt=pdf&handle=pcpniloz&src=Updated+Products&type=pi",
      lookupTerm: "Nicorette lozenge Australian Product Information nicotine",
      supports: ["lozenge formulation", "dose limits", "instructions for use", "precautions"],
    },
  ],
  "nicotine-mouth-spray": [
    {
      sourceId: "nicotine-mouth-spray-tga-pi-nicorette-quickmist",
      sourceType: "tga-pi",
      title: "NICORETTE QuickMist Australian Product Information",
      url: "https://apps.medicines.org.au/files/pcpnicqm.pdf",
      lookupTerm: "Nicorette QuickMist Australian Product Information nicotine mouth spray",
      supports: ["mouth spray formulation", "dose limits", "instructions for use", "precautions"],
    },
  ],
  "nicotine-patch": [
    {
      sourceId: "nicotine-patch-tga-pi-nicorette-invisipatch",
      sourceType: "tga-pi",
      title: "NICORETTE INVISIPATCH Australian Product Information",
      url: "https://apps.medicines.org.au/files/pcpinvis.pdf",
      lookupTerm: "Nicorette Invisipatch Australian Product Information nicotine patch",
      supports: ["patch formulation", "dose limits", "instructions for use", "precautions"],
    },
    {
      sourceId: "nicotine-patch-tga-pi-nicabate",
      sourceType: "tga-pi",
      title: "NICABATE Patch Australian Product Information",
      url: "https://apps.medicines.org.au/pdf.cfm?drug=Nicabate%20Patch&handle=gcpnicap&src=Updated+Products",
      lookupTerm: "Nicabate Patch Australian Product Information nicotine",
      supports: ["patch formulation", "dose limits", "instructions for use", "precautions"],
    },
  ],
  "nicotine-sublingual-tablet": [
    {
      sourceId: "nicotine-sublingual-tablet-tga-search",
      sourceType: "tga-pi",
      title: "TGA search: Nicorette Microtab nicotine sublingual tablet",
      url: "https://www.tga.gov.au/search?keywords=Nicorette%20Microtab%20nicotine%20sublingual%20tablet",
      lookupTerm: "Nicorette Microtab nicotine sublingual tablet Product Information",
      supports: [],
      limitations: [
        "Search URL only. Exact Australian PI/CMI source was not recorded in this batch; do not change sublingual-tablet clinical details from this record.",
      ],
    },
  ],
  varenicline: [
    {
      sourceId: "varenicline-tga-artg-124941",
      sourceType: "tga-artg",
      title: "TGA ARTG 124941: CHAMPIX varenicline 1 mg tablet blister pack",
      url: "https://www.tga.gov.au/resources/artg/124941",
      lookupTerm: "Champix varenicline ARTG 124941",
      supports: ["Australian ARTG entry", "product identity"],
    },
    {
      sourceId: "varenicline-tga-cmi",
      sourceType: "tga-cmi",
      title: "Varenicline Consumer Medicine Information",
      url: "https://apps.medicines.org.au/mob/item.cfm?handle=afcvaren&src=Direct&type=cmi",
      lookupTerm: "varenicline Consumer Medicine Information Australia",
      supports: ["patient-facing dosing and safety information"],
    },
    {
      sourceId: "varenicline-pbs-items",
      sourceType: "pbs",
      title: "PBS varenicline item records",
      url: "https://www.pbs.gov.au/medicine/item/12947K-12978C-5469W-9129L",
      lookupTerm: "PBS varenicline 500 microgram 1 mg tablet item records",
      supports: ["pbs-item", "pbs-restriction", "Authority Required (STREAMLINED)", "varenicline tablet PBS item records"],
      limitations: ["PBS source supports access/status wording; product dose and safety use Australian PI."],
    },
  ],
};

function scaffoldSources(slug: string, checkedAt: string): SourceEvidence[] {
  const scaffold = getSourceGapScaffold(slug);
  if (!scaffold) return [];
  return scaffold.sources.map((source) => ({
    ...source,
    sourceId: `${source.sourceId}-${checkedAt}`,
    drugSlug: slug,
    cachePath: `reports/source-cache/${slug}/source-cache.json`,
    checkedAt,
  }));
}

function sourceFromTemplate(slug: string, template: BatchSourceTemplate, checkedAt: string): SourceEvidence {
  const cachePath = `reports/source-cache/${slug}/source-cache.json`;
  return {
    sourceId: `${template.sourceId}-${checkedAt}`,
    drugSlug: slug,
    sourceType: template.sourceType,
    title: template.title,
    url: template.url,
    cachePath,
    checkedAt,
    lookupTerm: template.lookupTerm,
    supports: [`slug:${slug}`, ...template.supports],
    limitations: template.limitations ?? [
      "Batch source pack metadata only. Do not change clinical or regulatory content from this source without exact before/after evidence review.",
    ],
  };
}

function defaultSources(drug: DrugRecord, checkedAt: string): SourceEvidence[] {
  const base = slugify(drug.name);
  return [
    sourceFromTemplate(
      drug.slug,
      {
        sourceId: `${base}-tga-search`,
        sourceType: "tga-artg",
        title: `TGA search: ${drug.name}`,
        url: `https://www.tga.gov.au/search?keywords=${encodeURIComponent(drug.name)}`,
        lookupTerm: drug.name,
        supports: [],
        limitations: [
          "Search URL only. Exact ARTG entry and Australian PI/CMI source must be recorded before clinical or regulatory edits.",
        ],
      },
      checkedAt,
    ),
    sourceFromTemplate(
      drug.slug,
      {
        sourceId: `${base}-pbs-search`,
        sourceType: "pbs",
        title: `PBS search: ${drug.name}`,
        url: `https://www.pbs.gov.au/pbs/search?term=${encodeURIComponent(drug.name)}`,
        lookupTerm: drug.name,
        supports: [],
        limitations: [
          "Search URL only. Exact PBS item/restriction evidence must be recorded before PBS/access edits.",
        ],
      },
      checkedAt,
    ),
  ];
}

export function resolveBatch(group: string, snapshot: DrugRecord[]): ResolvedBatch {
  const rule = groupRules[group as keyof typeof groupRules];
  if (!rule) throw new Error(`Unknown batch group "${group}". Available groups: ${BATCH_GROUP_ORDER.join(", ")}.`);

  const reserved = new Set<string>();
  if (group === "remaining-general") {
    for (const knownGroup of BATCH_GROUP_ORDER) {
      if (knownGroup === "remaining-general") continue;
      for (const drug of snapshot.filter(groupRules[knownGroup].include)) reserved.add(drug.slug);
    }
  }

  const slugs =
    group === "remaining-general"
      ? snapshot.filter((drug) => !reserved.has(drug.slug)).map((drug) => drug.slug)
      : snapshot.filter(rule.include).map((drug) => drug.slug);

  return {
    group: rule.group,
    description: rule.description,
    priorityNotes: rule.priorityNotes,
    slugs,
  };
}

function filterBatch(batch: ResolvedBatch, slugs: string[] | undefined): ResolvedBatch {
  if (!slugs?.length) return batch;

  const allowed = new Set(batch.slugs);
  const unknown = slugs.filter((slug) => !allowed.has(slug));
  if (unknown.length > 0) {
    throw new Error(
      `Slug filter includes entries outside "${batch.group}": ${unknown.join(", ")}. Batch slugs: ${batch.slugs.join(", ")}.`,
    );
  }

  return {
    ...batch,
    slugs,
  };
}

export function buildSources(batch: ResolvedBatch, snapshotBySlug: Map<string, DrugRecord>, checkedAt: string): SourceEvidence[] {
  return batch.slugs.flatMap((slug) => {
    const drug = snapshotBySlug.get(slug);
    if (!drug) throw new Error(`Missing snapshot slug "${slug}".`);
    const templates = curatedSources[slug];
    const scaffold = scaffoldSources(slug, checkedAt);
    if (scaffold.length > 0) return scaffold;
    return templates?.length ? templates.map((template) => sourceFromTemplate(slug, template, checkedAt)) : defaultSources(drug, checkedAt);
  });
}

function mergeSources(sources: SourceEvidence[], extraSources: SourceEvidence[]): SourceEvidence[] {
  const merged = new Map<string, SourceEvidence>();
  for (const source of [...sources, ...extraSources]) merged.set(source.sourceId, source);
  return [...merged.values()];
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function sourceIsSearchOnly(source: SourceEvidence): boolean {
  return source.limitations.some((note) => note.includes("Search URL only"));
}

function sourceSupportsPbsApplicability(source: SourceEvidence): boolean {
  if (source.sourceType !== "pbs" || sourceIsSearchOnly(source)) return false;
  return source.supports.some((claim) =>
    /\b(pbs-item|pbs-restriction|pbs-not-listed-checked|PBS-listed|PBS\s+.*item|Authority Required|S100 HSD|General Schedule)\b/i.test(claim),
  );
}

function hasExactSourceType(sources: SourceEvidence[], sourceType: PublicSourceType): boolean {
  if (sourceType === "tga-pi") {
    return sources.some(
      (source) => (source.sourceType === "tga-pi" || source.sourceType === "tga-cmi") && !sourceIsSearchOnly(source),
    );
  }
  if (sourceType === "pbs") return sources.some(sourceSupportsPbsApplicability);
  return sources.some((source) => source.sourceType === sourceType && !sourceIsSearchOnly(source));
}

function requiredSourceTypesForDrug(drug: DrugRecord): PublicSourceType[] {
  if (drug.schedule === "UNSCHEDULED") return ["tga-pi"];
  return ["tga-artg", "tga-pi", "pbs"];
}

function statusForDrug(
  slug: string,
  mode: BatchSeedMode,
  appraisedSlugs: string[],
  blockedAppraiserErrorSlugs: string[],
  needsSourcePackSlugs: string[],
  sourceReadyPendingAppraiserSlugs: string[],
  blockedSourceGapSlugs: string[],
  sourceGapScaffoldedSlugs: string[],
  proposedEditCount: number,
):
  | "source-seeded"
  | "edited"
  | "already-current"
  | "needs-source-pack"
  | "source-ready-pending-appraiser"
  | "implemented-with-source-gap"
  | "source-gap-scaffolded"
  | "unappraised"
  | "blocked-source-gap"
  | "blocked-appraiser-error" {
  if (mode === "sources") return "source-seeded";
  if (proposedEditCount > 0) return "edited";
  if (appraisedSlugs.includes(slug)) return "already-current";
  if (blockedAppraiserErrorSlugs.includes(slug)) return "blocked-appraiser-error";
  if (needsSourcePackSlugs.includes(slug)) return "needs-source-pack";
  if (sourceReadyPendingAppraiserSlugs.includes(slug)) return "source-ready-pending-appraiser";
  if (blockedSourceGapSlugs.includes(slug)) return "blocked-source-gap";
  if (sourceGapScaffoldedSlugs.includes(slug)) return "source-gap-scaffolded";
  return "unappraised";
}

function writeSourceCaches(
  batch: ResolvedBatch,
  sources: SourceEvidence[],
  proposedEdits: ProposedSnapshotEdit[],
  generatedAt: string,
  checkedAt: string,
  mode: BatchSeedMode,
  appraisedSlugs: string[],
  unappraisedSlugs: string[],
  alreadyCurrentSlugs: string[],
  needsSourcePackSlugs: string[],
  sourceReadyPendingAppraiserSlugs: string[],
  blockedSourceGapSlugs: string[],
  sourceGapScaffoldedSlugs: string[],
  blockedAppraiserErrorSlugs: string[],
  appraiserErrors: Array<{ slug: string; message: string }>,
): void {
  mkdirSync(SOURCE_CACHE_DIR, { recursive: true });
  const editedSlugs = unique(proposedEdits.map((edit) => edit.slug));
  for (const slug of batch.slugs) {
    const slugDir = path.resolve(SOURCE_CACHE_DIR, slug);
    mkdirSync(slugDir, { recursive: true });
    const slugSources = sources.filter((source) => source.drugSlug === slug);
    const proposedEditCount = proposedEdits.filter((edit) => edit.slug === slug).length;
    const appraised = appraisedSlugs.includes(slug);
    const appraisalStatus = statusForDrug(
      slug,
      mode,
      appraisedSlugs,
      blockedAppraiserErrorSlugs,
      needsSourcePackSlugs,
      sourceReadyPendingAppraiserSlugs,
      blockedSourceGapSlugs,
      sourceGapScaffoldedSlugs,
      proposedEditCount,
    );
    const appraiserError = appraiserErrors.find((error) => error.slug === slug);
    writeFileSync(
      path.resolve(slugDir, "source-cache.json"),
      `${JSON.stringify(
        {
          generatedAt,
          group: batch.group,
          mode,
          drugSlug: slug,
          appraised,
          appraisalStatus,
          cacheRule:
            "Metadata cache only. It records exact public source locations and review limitations; it is not a reproduced PI/PBS text cache.",
          sources: slugSources,
          proposedEditCount,
          searchOnlySourceCount: slugSources.filter(sourceIsSearchOnly).length,
          ...(appraiserError ? { appraiserError: appraiserError.message } : {}),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  }

  const batchDir = path.resolve(SOURCE_CACHE_DIR, batch.group);
  mkdirSync(batchDir, { recursive: true });
  const layoutSlugs = editedSlugs.length > 0 ? editedSlugs : appraisedSlugs.length > 0 ? appraisedSlugs : batch.slugs;
  const manifestPayload = {
    generatedAt,
    group: batch.group,
    mode,
    description: batch.description,
    checkedAt,
    slugs: batch.slugs,
    sourceSeededSlugs: batch.slugs,
    appraisedSlugs,
    alreadyCurrentSlugs,
    unappraisedSlugs,
    needsSourcePackSlugs,
    sourceReadyPendingAppraiserSlugs,
    blockedSourceGapSlugs,
    sourceGapScaffoldedSlugs,
    blockedAppraiserErrorSlugs,
    appraiserErrors,
    editedSlugs,
    layoutSlugs,
    sourceCount: sources.length,
    proposedEdits: proposedEdits.length,
    sourceCacheFiles: batch.slugs.map((slug) => `reports/source-cache/${slug}/source-cache.json`),
    priorityNotes: batch.priorityNotes,
    failureModeNotes: [
      "Source search records are not sufficient for clinical edits.",
      "Clinical/regulatory edits must cite exact sourceIds and before/after text.",
      "Appraise mode only creates proposed edits for drugs with curated exact source evidence.",
      "Coverage may mark a registered appraiser as implemented-with-source-gap if its required ARTG/PI/PBS source set is incomplete.",
      "A single appraiser failure is isolated as blocked-appraiser-error so the rest of the batch can still be appraised.",
      "Unresolved gaps remain explicit until human/source review resolves them.",
      "Snapshot remains canonical; database sync is separate and requires explicit approval.",
    ],
  };
  writeFileSync(
    path.resolve(batchDir, "manifest.json"),
    `${JSON.stringify(manifestPayload, null, 2)}\n`,
    "utf8",
  );
  if (editedSlugs.length > 0) {
    writeFileSync(
      path.resolve(SOURCE_CACHE_DIR, "edited-drugs-manifest.json"),
      `${JSON.stringify(
        {
          generatedAt,
          group: batch.group,
          mode,
          checkedAt,
          slugs: editedSlugs,
          editedSlugs,
          appraisedSlugs,
          alreadyCurrentSlugs,
          unappraisedSlugs,
          needsSourcePackSlugs,
          sourceReadyPendingAppraiserSlugs,
          blockedSourceGapSlugs,
          sourceGapScaffoldedSlugs,
          blockedAppraiserErrorSlugs,
          appraiserErrors,
          proposedEdits: proposedEdits.length,
          manifestPath: `reports/source-cache/${batch.group}/manifest.json`,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  }
}

export function writeBatchEvidenceArtifacts(result: BatchEvidenceBuildResult, checkedAt: string): void {
  writeSourceCaches(
    result.batch,
    result.evidenceFile.sources,
    result.evidenceFile.proposedEdits,
    result.evidenceFile.generatedAt ?? new Date().toISOString(),
    checkedAt,
    result.mode,
    result.appraisedSlugs,
    result.unappraisedSlugs,
    result.alreadyCurrentSlugs,
    result.needsSourcePackSlugs,
    result.sourceReadyPendingAppraiserSlugs,
    result.blockedSourceGapSlugs,
    result.sourceGapScaffoldedSlugs,
    result.blockedAppraiserErrorSlugs,
    result.appraiserErrors,
  );
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(result.evidenceFile, null, 2)}\n`, "utf8");
}

export function buildEvidenceForBatch(
  group: string,
  checkedAt: string,
  options: BuildEvidenceForBatchOptions = {},
  snapshot = readSnapshot(),
): BatchEvidenceBuildResult {
  const mode = options.mode ?? "sources";
  const snapshotBySlug = new Map(snapshot.map((drug) => [drug.slug, drug]));
  const batch = filterBatch(resolveBatch(group, snapshot), options.slugs);
  if (batch.slugs.length === 0) throw new Error(`Batch group "${group}" resolved to 0 snapshot entries.`);

  let sources = buildSources(batch, snapshotBySlug, checkedAt);
  let proposedEdits: ProposedSnapshotEdit[] = [];
  const appraisers = options.appraisers ?? SOURCE_REVIEW_APPRAISERS;
  const registrySlugs = new Set(Object.keys(appraisers));
  const appraisedSlugs: string[] = [];
  const appraiserErrors: Array<{ slug: string; message: string }> = [];
  const registeredAppraiserSlugs = mode === "appraise" ? batch.slugs.filter((slug) => registrySlugs.has(slug)) : [];
  const sourceGapScaffoldedSlugs = mode === "appraise" ? batch.slugs.filter((slug) => !registrySlugs.has(slug) && hasSourceGapScaffold(slug)) : [];
  const unappraisedSlugs = mode === "appraise" ? batch.slugs.filter((slug) => !registrySlugs.has(slug) && !hasSourceGapScaffold(slug)) : [];
  const needsSourcePackSlugs =
    mode === "appraise"
      ? unappraisedSlugs.filter((slug) => sources.filter((source) => source.drugSlug === slug).length === 0)
      : [];
  const blockedSourceGapSlugs =
    mode === "appraise"
      ? unappraisedSlugs.filter((slug) => {
          const slugSources = sources.filter((source) => source.drugSlug === slug);
          const drug = snapshotBySlug.get(slug);
          const missingRequiredSource = drug
            ? requiredSourceTypesForDrug(drug).some((sourceType) => !hasExactSourceType(slugSources, sourceType))
            : true;
          return slugSources.length > 0 && (slugSources.every(sourceIsSearchOnly) || missingRequiredSource);
        })
      : [];
  const sourceReadyPendingAppraiserSlugs =
    mode === "appraise"
      ? unappraisedSlugs.filter(
          (slug) => !needsSourcePackSlugs.includes(slug) && !blockedSourceGapSlugs.includes(slug),
        )
      : [];

  if (mode === "appraise") {
    for (const slug of registeredAppraiserSlugs) {
      const drug = snapshotBySlug.get(slug) as Parameters<SourceReviewAppraiser>[0] | undefined;
      const appraiser = appraisers[slug];
      if (!drug || !appraiser) continue;
      try {
        const curatedEvidence = appraiser(drug, checkedAt);
        sources = mergeSources(sources, curatedEvidence.sources);
        proposedEdits.push(...curatedEvidence.proposedEdits);
        appraisedSlugs.push(slug);
      } catch (error) {
        appraiserErrors.push({
          slug,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  const blockedAppraiserErrorSlugs = appraiserErrors.map((error) => error.slug);

  const evidenceFile = sourceReviewEvidenceFileSchema.parse({
    evidenceVersion: SOURCE_REVIEW_POLICY_VERSION,
    generatedAt: new Date().toISOString(),
    sources,
    proposedEdits,
  });
  const editedSlugs = unique(evidenceFile.proposedEdits.map((edit) => edit.slug));
  const alreadyCurrentSlugs = appraisedSlugs.filter((slug) => !editedSlugs.includes(slug));
  return {
    batch,
    evidenceFile,
    mode,
    sourceSeededSlugs: batch.slugs,
    appraisedSlugs,
    alreadyCurrentSlugs,
    unappraisedSlugs,
    needsSourcePackSlugs,
    sourceReadyPendingAppraiserSlugs,
    blockedSourceGapSlugs,
    sourceGapScaffoldedSlugs,
    blockedAppraiserErrorSlugs,
    appraiserErrors,
    editedSlugs,
  };
}

function runCli(): void {
  const group = argValue("--group", "addiction");
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const mode = parseMode(argValue("--mode", "sources"));
  const slugs = parseOptionalSlugs(argValue("--slugs", ""));
  const {
    batch,
    evidenceFile,
    sourceSeededSlugs,
    appraisedSlugs,
    alreadyCurrentSlugs,
    unappraisedSlugs,
    needsSourcePackSlugs,
    sourceReadyPendingAppraiserSlugs,
    blockedSourceGapSlugs,
    sourceGapScaffoldedSlugs,
    blockedAppraiserErrorSlugs,
    appraiserErrors,
    editedSlugs,
  } = buildEvidenceForBatch(group, checkedAt, {
    mode,
    slugs,
  });

  writeBatchEvidenceArtifacts(
    {
      batch,
      evidenceFile,
      mode,
      sourceSeededSlugs,
      appraisedSlugs,
      alreadyCurrentSlugs,
      unappraisedSlugs,
      needsSourcePackSlugs,
      sourceReadyPendingAppraiserSlugs,
      blockedSourceGapSlugs,
      sourceGapScaffoldedSlugs,
      blockedAppraiserErrorSlugs,
      appraiserErrors,
      editedSlugs,
    },
    checkedAt,
  );

  console.log(
    `Source evidence batch seeded.\n` +
      `  Group         : ${batch.group}\n` +
      `  Mode          : ${mode}\n` +
      `  Drugs         : ${batch.slugs.length}\n` +
      `  Source-seeded : ${sourceSeededSlugs.length}\n` +
      `  Appraised     : ${appraisedSlugs.length ? appraisedSlugs.join(", ") : "(none)"}\n` +
      `  Already current: ${alreadyCurrentSlugs.length ? alreadyCurrentSlugs.join(", ") : "(none)"}\n` +
      `  Unappraised   : ${unappraisedSlugs.length ? unappraisedSlugs.join(", ") : "(none)"}\n` +
      `  Needs sources : ${needsSourcePackSlugs.length ? needsSourcePackSlugs.join(", ") : "(none)"}\n` +
      `  Pending appraiser: ${sourceReadyPendingAppraiserSlugs.length ? sourceReadyPendingAppraiserSlugs.join(", ") : "(none)"}\n` +
      `  Source gaps   : ${blockedSourceGapSlugs.length ? blockedSourceGapSlugs.join(", ") : "(none)"}\n` +
      `  Source-gap scaffolds: ${sourceGapScaffoldedSlugs.length ? sourceGapScaffoldedSlugs.join(", ") : "(none)"}\n` +
      `  Appraiser errors: ${blockedAppraiserErrorSlugs.length ? blockedAppraiserErrorSlugs.join(", ") : "(none)"}\n` +
      `  Edited slugs  : ${editedSlugs.length ? editedSlugs.join(", ") : "(none)"}\n` +
      `  Sources       : ${evidenceFile.sources.length}\n` +
      `  Proposed edits: ${evidenceFile.proposedEdits.length}\n` +
      `  Evidence file : ${path.relative(ROOT, EVIDENCE_PATH).replace(/\\/g, "/")}\n` +
      `  Batch manifest: ${path.relative(ROOT, path.resolve(SOURCE_CACHE_DIR, batch.group, "manifest.json")).replace(/\\/g, "/")}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
