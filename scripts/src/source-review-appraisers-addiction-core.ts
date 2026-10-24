import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  SOURCE_REVIEW_POLICY_VERSION,
  sourceReviewEvidenceFileSchema,
  type ProposedSnapshotEdit,
  type SourceEvidence,
} from "./source-review-policy.js";
import {
  appraiserSourceCachePath as sourceCachePath,
  appraiserSourceId as sourceId,
  quickEdit,
  rowEdit,
  sourceReviewEdit,
  statEdit,
  upsertRowEdit,
} from "./source-review-appraiser-helpers.js";
import type { DrugRecord, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SNAPSHOT_PATH = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");
const REPORTS_DIR = path.resolve(ROOT, "reports");
const EVIDENCE_PATH = path.resolve(REPORTS_DIR, "source-review-evidence.json");
const TRIAL_GROUP = "trial";
export const DEFAULT_TRIAL_SLUGS = ["naltrexone", "bupropion-sr", "methadone"] as const;

function argValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const prefix = `${name}=`;
  const withEquals = args.find((arg) => arg.startsWith(prefix));
  if (withEquals) return withEquals.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1]) return args[index + 1];
  return fallback;
}

function readSnapshot(snapshotPath = SNAPSHOT_PATH): DrugRecord[] {
  return JSON.parse(readFileSync(snapshotPath, "utf8")) as DrugRecord[];
}

function findDrug(snapshot: DrugRecord[], slug: string): DrugRecord {
  const drug = snapshot.find((entry) => entry.slug === slug);
  if (!drug) throw new Error(`Could not find ${slug} in scripts/src/drugs-snapshot.json.`);
  return drug;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function acamprosateEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    artg: sourceId("acamprosate", "tga-artg-286653", checkedAt),
    pi: sourceId("acamprosate", "tga-pi-campral", checkedAt),
    pbs: sourceId("acamprosate", "pbs-8357w", checkedAt),
    australianPrescriber: sourceId("acamprosate", "australian-prescriber-alcohol-dependence", checkedAt),
    dacas: sourceId("acamprosate", "dacas-factsheet", checkedAt),
  };
  const cachePath = sourceCachePath("acamprosate");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.artg,
      drugSlug: "acamprosate",
      sourceType: "tga-artg",
      title: "TGA ARTG 286653: ACAMPROSATE-WGR acamprosate calcium 333 mg enteric coated tablets",
      url: "https://www.tga.gov.au/resources/artg/286653",
      cachePath,
      checkedAt,
      lookupTerm: "acamprosate Campral ARTG 286653",
      supports: [
        "slug:acamprosate",
        "Australian ARTG entry for acamprosate calcium 333 mg enteric coated tablets",
        "Product information and consumer medicine information links are available from the ARTG entry",
      ],
      limitations: ["ARTG confirms product identity and registration metadata; dosing and clinical safety claims use the Product Information source."],
    },
    {
      sourceId: ids.pi,
      drugSlug: "acamprosate",
      sourceType: "tga-pi",
      title: "CAMPRAL Australian Product Information: acamprosate calcium enteric coated tablets",
      url: "https://apps.medicines.org.au/files/afpcampr.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "Campral Australian Product Information acamprosate calcium",
      supports: [
        "reviewed-full-entry",
        "Indication: therapy to maintain abstinence in alcohol dependent patients, combined with counselling",
        "Dose: 333 mg enteric coated tablets; 2 tablets three times daily for adults at least 60 kg; reduced tablet count for adults under 60 kg",
        "Dose timing: initiate as soon as possible after withdrawal period; recommended treatment period is 1 year; continue if relapse occurs",
        "Contraindications: pregnancy or breastfeeding, renal insufficiency with serum creatinine >120 micromol/L, severe hepatic failure Child-Pugh C, hypersensitivity",
        "Pregnancy category B2; should not be administered during pregnancy",
        "Lactation: must not be administered to breastfeeding women",
        "Elderly and paediatric use: safety and efficacy not established; should not be administered to elderly patients or children",
        "Monitoring warning: monitor alcohol-dependent patients for depression and suicidality symptoms",
        "Interactions: no pharmacokinetic interaction with diazepam, disulfiram, or imipramine; monitor when used with psychotropics not studied",
        "Interactions: naltrexone increases acamprosate exposure but no dose adjustment is necessary",
        "Half-life: after oral 666 mg, apparent elimination half-life ranged from 13 to 28.4 hours",
        "Hepatic dysfunction does not alter pharmacokinetics, but severe hepatic failure is still a contraindication",
        "Schedule: S4 Prescription Only Medicine",
      ],
      limitations: [
        "Renal contraindication is stated by serum creatinine threshold, not by eGFR threshold.",
        "Cache stores metadata and short claim summaries only; human clinical review remains required before clinical reliance.",
      ],
    },
    {
      sourceId: ids.pbs,
      drugSlug: "acamprosate",
      sourceType: "pbs",
      title: "PBS medicine item 8357W: acamprosate calcium 333 mg enteric tablet",
      url: "https://www.pbs.gov.au/medicine/item/8357W",
      cachePath,
      checkedAt,
      lookupTerm: "PBS 8357W acamprosate calcium 333 mg enteric tablet",
      supports: [
        "slug:acamprosate",
        "PBS item 8357W",
        "Authority Required (STREAMLINED)",
        "Medicinal product pack: acamprosate calcium 333 mg enteric tablet, 180",
      ],
      limitations: ["PBS item page confirms subsidy/access status and pack details; clinical dosing/safety claims use the Product Information source."],
    },
    {
      sourceId: ids.australianPrescriber,
      drugSlug: "acamprosate",
      sourceType: "australian-guideline",
      title: "Australian Prescriber: Long-term drug treatment of patients with alcohol dependence",
      url: "https://australianprescriber.tg.org.au/articles/long-term-drug-treatment-of-patients-with-alcohol-dependence.html",
      cachePath,
      checkedAt,
      lookupTerm: "Australian Prescriber acamprosate alcohol dependence first-line abstinence",
      supports: [
        "slug:acamprosate",
        "Naltrexone and acamprosate have well established efficacy and are first-line treatments",
        "Acamprosate is recommended for patients who have achieved and wish to maintain abstinence",
        "Acamprosate is generally well tolerated and can be given to patients with liver dysfunction",
        "Three-times-daily dosing can reduce adherence",
      ],
      limitations: [
        "Secondary public Australian prescribing review. Exact dose, contraindication, pregnancy, renal, schedule, and PBS facts still use TGA/PBS sources.",
      ],
    },
    {
      sourceId: ids.dacas,
      drugSlug: "acamprosate",
      sourceType: "australian-guideline",
      title: "DACAS GP factsheet: Acamprosate in alcohol dependence",
      url: "https://www.dacas.org.au/clinical-resources/gp-factsheets/acamprosate-alcohol-dependence",
      cachePath,
      checkedAt,
      lookupTerm: "DACAS acamprosate alcohol dependence LFT opioid Child-Pugh C",
      supports: [
        "slug:acamprosate",
        "Acamprosate has no significant drug interactions and does not block opioid drugs",
        "Severe Child-Pugh C liver failure is contraindicated",
        "LFTs should be a routine part of commencement work-up",
        "Patients do not need to stop acamprosate if they relapse",
      ],
      limitations: [
        "Secondary public Australian clinical factsheet. Product-specific contraindications and dosing still use the checked Australian PI.",
      ],
    },
  ];

  const edits = [
    statEdit(drug, "Half-life", "13-28.4 h", "Australian PI gives a 13 to 28.4 hour apparent elimination half-life after oral 666 mg dosing.", [ids.pi]),
    rowEdit(drug, "summary", "Overview", "Anti-craving agent indicated to maintain abstinence in alcohol-dependent patients. Use with counselling; initiate after the withdrawal period and continue if relapse occurs.", "Replaces broad mechanism-style wording with the Australian PI indication and treatment context.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Renal function is the key safety limiter: Australian PI contraindicates use in renal insufficiency (serum creatinine >120 micromol/L). Severe hepatic failure (Child-Pugh C), pregnancy, and breastfeeding are contraindications; avoid use in children/adolescents <18 and adults >65 because safety/efficacy are not established.", "Adds the Product Information age-use cautions while preserving the established renal, hepatic, pregnancy, and lactation contraindications.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Renal Impairment", "CONTRAINDICATED — Australian PI contraindicates acamprosate in renal insufficiency (serum creatinine >120 micromol/L). Do not rely on the current eGFR thresholds unless they are separately source-reviewed.", "The checked Australian PI uses a serum creatinine contraindication threshold, not an eGFR dose-adjustment threshold.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "Authority Required (STREAMLINED PBS), item 8357W; acamprosate calcium 333 mg enteric tablet, 180.", "PBS page confirms streamlined authority status, item number, formulation, and pack size.", [ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL — Contraindicated with hypersensitivity to acamprosate, renal insufficiency (serum creatinine >120 micromol/L), severe hepatic failure (Child-Pugh C), pregnancy, or breastfeeding.", "Consolidates the Product Information contraindications and avoids unsupported eGFR-only framing.", [ids.pi], "clinical", "tga-pi", {
      factors: ["renal"],
      action: "contraindication",
      severity: "danger",
      match: { scr: { gt: 120 } },
      note: "Source-backed from Campral Australian PI; matches serum creatinine >120 micromol/L.",
    }),
    rowEdit(drug, "contra", "Hepatic", "CONTRAINDICATED — Severe hepatic failure (Child-Pugh C). Although hepatic dysfunction does not alter pharmacokinetics, the PI states safety and efficacy are not established in severe hepatic failure.", "Fixes unsafe severe-cirrhosis wording that conflicts with the checked PI contraindication.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "contraindication",
      severity: "danger",
      match: { hepatic: ["severe"] },
      note: "Source-backed from Campral Australian PI; applies to severe hepatic failure (Child-Pugh C).",
    }),
    rowEdit(drug, "contra", "Pregnancy", "CONTRAINDICATED — Pregnancy category B2; do not administer during pregnancy. Breastfeeding is also contraindicated.", "Aligns pregnancy/lactation advice with the checked PI.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "contraindication",
      severity: "danger",
      note: "Source-backed from Campral Australian PI; pregnancy and breastfeeding are contraindicated.",
    }),
    upsertRowEdit(drug, "contra", "Elderly", "AVOID — Safety and efficacy are not established in patients older than 65 years; Australian PI states acamprosate should not be administered to elderly patients.", {
      factors: ["elderly"],
      action: "caution",
      severity: "danger",
      match: { age: { gt: 65 } },
      note: "Source-backed from CAMPRAL Australian PI; applies to patients older than 65 years.",
    }, "Adds the source-backed age caution without recategorising it as a formal contraindication.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "contra", "Paediatric", "AVOID — Safety and efficacy are not established in patients younger than 18 years; Australian PI states acamprosate should not be administered to children.", {
      factors: ["paediatric"],
      action: "caution",
      severity: "danger",
      match: { age: { lt: 18 } },
      note: "Source-backed from CAMPRAL Australian PI; applies to patients younger than 18 years.",
    }, "Adds the source-backed paediatric caution without changing adult dosing advice.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacokinetic", "LOW — No pharmacokinetic interaction shown with diazepam, disulfiram, or imipramine. Naltrexone increases acamprosate exposure, but the PI states no dose adjustment is necessary. Monitor carefully with psychotropics not studied.", "Makes interaction wording more precise and avoids implying all psychotropic combinations are proven safe.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "mon", "Laboratory", "MANDATORY — Check renal function before prescribing; renal insufficiency with serum creatinine >120 micromol/L is contraindicated. If liver disease is suspected, assess hepatic status/LFTs because severe hepatic failure (Child-Pugh C) is contraindicated.", {
      factors: ["hepatic"],
      action: "monitor",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "Assess hepatic status/LFTs where liver disease is suspected; severe hepatic failure (Child-Pugh C) remains contraindicated.",
    }, "Keeps renal function as the mandatory PI-backed check and adds the DACAS commencement-work-up LFT point for suspected liver disease.", [ids.pi, ids.dacas], "clinical", "australian-guideline"),
    rowEdit(drug, "mon", "Bedside", "MONITOR — Monitor depression and suicidality symptoms in alcohol-dependent patients. Also assess adherence, because three-times-daily dosing and tablet burden can limit effectiveness.", "Adds the PI warning to monitor depression/suicidality while preserving the practical adherence point.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "The Post-Detox Start", "Start as soon as possible after the withdrawal period. Continue treatment if relapse occurs; the recommended treatment period is 1 year.", "Aligns timing and duration advice with Product Information wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Mechanism", "Mechanism is not fully established. The PI describes acamprosate as structurally similar to amino acid neuromediators and notes animal evidence of reduced glutamatergic hyperactivity in alcohol withdrawal, rather than a confirmed direct GABA/NMDA effect.", "Reduces overconfident mechanistic claims and aligns the statement with the checked PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Half-life", "Apparent elimination half-life after oral 666 mg dosing ranges from 13 to 28.4 hours. Hepatic dysfunction does not alter pharmacokinetics; acamprosate is not metabolised and is eliminated in urine.", "Updates half-life and pharmacokinetic wording to match the checked PI.", [ids.pi], "clinical", "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated in renal insufficiency (serum creatinine >120 micromol/L), severe hepatic failure (Child-Pugh C), pregnancy, breastfeeding, and hypersensitivity. Do not use in children/adolescents <18 or adults >65 because safety/efficacy are not established. Pregnancy category B2.", "Updates quick-card contraindication and age-use advice from the checked Product Information.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "No pharmacokinetic interaction shown with diazepam, disulfiram, or imipramine. Naltrexone increases acamprosate exposure, but no dose adjustment is necessary. Monitor carefully with psychotropics not studied.", "Updates quick-card interaction wording from the checked Product Information.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Check renal function before prescribing. Assess hepatic status/LFTs where liver disease is suspected. Monitor depression/suicidality symptoms and adherence during treatment.", "Updates quick-card monitoring to include DACAS commencement LFT guidance where liver disease is relevant.", [ids.pi, ids.dacas], "australian-guideline"),
    sourceReviewEdit(drug, `Source Check — TGA ARTG 286653, CAMPRAL Australian PI, PBS item 8357W, Australian Prescriber alcohol-dependence review, and DACAS acamprosate factsheet checked ${checkedAt} for this entry.`, "Updates the app-visible source trail to include the public Australian prescribing/context sources used for this review.", [ids.artg, ids.pi, ids.pbs, ids.australianPrescriber, ids.dacas]),
  ].filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));

  return { sources, proposedEdits: edits };
}

export function naltrexoneEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    artg: sourceId("naltrexone", "tga-artg-386568", checkedAt),
    pi: sourceId("naltrexone", "tga-pi-arx", checkedAt),
    pbs: sourceId("naltrexone", "pbs-8370m", checkedAt),
    matod: sourceId("naltrexone", "matod-guidelines", checkedAt),
  };
  const cachePath = sourceCachePath("naltrexone");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.artg,
      drugSlug: "naltrexone",
      sourceType: "tga-artg",
      title: "TGA ARTG 386568: ARX-NALTREXONE naltrexone hydrochloride 50 mg tablet bottle",
      url: "https://www.tga.gov.au/resources/artg/386568",
      cachePath,
      checkedAt,
      lookupTerm: "naltrexone ARTG 386568 ARX-NALTREXONE",
      supports: ["slug:naltrexone", "Australian registered naltrexone hydrochloride 50 mg tablet product"],
      limitations: ["ARTG confirms product identity; dosing and contraindications use Product Information."],
    },
    {
      sourceId: ids.pi,
      drugSlug: "naltrexone",
      sourceType: "tga-pi",
      title: "ARX-NALTREXONE Australian Product Information",
      url: "https://www.ebs.tga.gov.au/ebs/picmi/picmirepository.nsf/pdf?OpenAgent&id=CP-2024-PI-01545-1",
      cachePath,
      checkedAt,
      lookupTerm: "ARX-NALTREXONE Product Information naltrexone hydrochloride",
      supports: [
        "reviewed-full-entry",
        "Alcohol dependence indication within comprehensive treatment program",
        "Adjunctive therapy in maintenance of formerly opioid-dependent patients who have ceased opioids",
        "Alcohol dependence dose 50 mg once daily",
        "Opioid-dependence relapse-prevention initiation requires opioid-free 7-10 days, no withdrawal signs, and urine/naloxone challenge if uncertain",
        "Contraindications include opioid analgesics, current opioid dependence, acute opioid withdrawal, failed naloxone challenge or positive opioid screen, acute hepatitis or liver failure, and hypersensitivity",
        "Caution in renal impairment because naltrexone and metabolite are primarily excreted in urine",
        "Hepatic exposure increases in compensated and decompensated cirrhosis; active liver disease requires careful consideration",
        "Pregnancy category B3 and use only if benefit justifies risk; nursing caution because excretion in human milk is unknown",
        "Opioid blockade can lead to fatal overdose if patients try to overcome blockade; after stopping naltrexone, lower opioid doses may be dangerous",
        "Emergency opioid analgesia may require higher doses and deeper/prolonged respiratory depression",
        "Half-life about 4 hours for naltrexone and 13 hours for 6-beta-naltrexol",
      ],
      limitations: ["Public PI PDF requires the TGA PI/CMI licence flow; cache stores metadata and short claim summaries only."],
    },
    {
      sourceId: ids.pbs,
      drugSlug: "naltrexone",
      sourceType: "pbs",
      title: "PBS item 8370M: NALTREXONE naltrexone hydrochloride 50 mg tablet",
      url: "https://www.pbs.gov.au/medicine/item/8370M",
      cachePath,
      checkedAt,
      lookupTerm: "PBS 8370M naltrexone hydrochloride 50 mg tablet",
      supports: [
        "slug:naltrexone",
        "PBS item 8370M",
        "Authority Required (STREAMLINED)",
        "Alcohol dependence and relapse-prevention restrictions",
      ],
      limitations: ["PBS supports access/restriction wording; clinical precautions use Product Information."],
    },
    {
      sourceId: ids.matod,
      drugSlug: "naltrexone",
      sourceType: "australian-guideline",
      title: "National guidelines for medication-assisted treatment of opioid dependence",
      url: "https://www.health.gov.au/sites/default/files/national-guidelines-for-medication-assisted-treatment-of-opioid-dependence_0.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "Australian MATOD guidelines oral naltrexone opioid dependence",
      supports: [
        "slug:naltrexone",
        "Oral naltrexone is not recommended for routine opioid-dependence maintenance because retention/compliance are poor",
        "May be considered only for selected highly motivated patients with supervision",
      ],
      limitations: ["Guideline context refines clinical-place wording; exact product contraindications use PI."],
    },
  ];

  const edits = [
    statEdit(drug, "Half-life", "4 h; metabolite 13 h", "PI gives separate half-lives for naltrexone and active 6-beta-naltrexol.", [ids.pi]),
    quickEdit(drug, "Usual Dose & Max", "Alcohol dependence: PO 50 mg once daily. Opioid-dependence relapse prevention: initiate only after opioid-free 7-10 days; consider 25 mg test dose then 50 mg daily if no withdrawal.", "Replaces broad dosing with PI-supported alcohol and opioid-dependence initiation details.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Indication Doses", "AUD: 50 mg once daily within a comprehensive treatment program. OUD relapse prevention: only after verified opioid washout; urine opioid screen or naloxone challenge if uncertain.", "Aligns quick-card dosing with checked PI and avoids implying naltrexone can be started during opioid exposure.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated with opioid analgesics, current opioid dependence, acute opioid withdrawal, positive opioid screen or failed naloxone challenge, acute hepatitis or liver failure, and hypersensitivity. Caution in renal impairment, active liver disease, pregnancy, and lactation.", "Consolidates PI contraindications and major cautions.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "Blocks opioid analgesia. Attempts to overcome blockade can cause fatal opioid overdose; emergency opioid analgesia may require higher doses with deeper/prolonged respiratory depression. Avoid combined hepatotoxic risk unless benefit clearly outweighs risk.", "Replaces imprecise opioid-interaction wording with PI-backed overdose and emergency analgesia language.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Verify opioid-free 7-10 days before initiation; use urine opioid screen or naloxone challenge if uncertain. Check baseline/clinically indicated LFTs and counsel on opioid blockade/medical alert information.", "Adds PI-supported opioid-free verification and practical monitoring.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Opioid antagonist used within comprehensive treatment for alcohol dependence and as adjunctive relapse-prevention therapy after opioid cessation. It blocks opioid effects rather than directly treating withdrawal.", "Corrects overbroad efficacy wording and matches PI indication scope.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Confirm the patient is opioid-free for 7-10 days before starting. If opioid exposure is uncertain, use urine testing and/or a naloxone challenge; starting too early can precipitate withdrawal.", "Replaces dramatic wording with source-backed washout and verification requirements.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Bottom Line", "Naltrexone is useful for alcohol dependence and selected opioid-relapse prevention, but it requires verified opioid washout, careful hepatic assessment, and clear counselling about opioid blockade and overdose risk.", "Adds the key practical safety frame from PI and MATOD guidance.", [ids.pi, ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "risk", "Hepatic", "HIGH — Acute hepatitis or liver failure is contraindicated. Active liver disease needs careful benefit-risk review; hepatocellular injury was reported with excessive doses, while 50 mg/day was not an apparent hepatotoxin in PI data.", "Replaces vague hepatotoxicity wording with the PI dose-context and contraindication wording.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "caution",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "Active liver disease requires careful benefit-risk review; acute hepatitis or liver failure is contraindicated.",
    }),
    rowEdit(drug, "dose", "Alcohol / Opioid Use Disorder", "Alcohol dependence: PO 50 mg once daily. Opioid-dependence relapse prevention: start only after opioid-free 7-10 days with no withdrawal signs; if uncertain, use a naloxone challenge or urine opioid screen before dosing.", "Updates dosing/admin to the PI-supported initiation requirements.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Sinclair Method (Off-Label)", "Source check pending — targeted/as-needed naltrexone dosing was not supported by the sources checked for this edit. Prefer the PI-supported 50 mg once-daily regimen unless separately source-reviewed.", "Avoids presenting unreviewed off-label targeted dosing as equivalent to PI-supported dosing.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "Authority Required (STREAMLINED PBS), item 8370M, for listed alcohol-dependence and opioid-relapse-prevention restrictions. Check the current PBS restriction wording before prescribing.", "PBS item confirms streamlined authority status and listed indications.", [ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Primary", "TGA/PBS — Alcohol dependence within a comprehensive treatment program; adjunctive relapse-prevention therapy in formerly opioid-dependent patients who have ceased opioids.", "Aligns indication wording with PI and PBS scope.", [ids.pi, ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Clinical Place", "AUD: useful where opioid analgesia is not needed and hepatic status is acceptable. OUD: oral naltrexone is not routine first-line maintenance because retention/compliance are poor; reserve for selected motivated/supervised patients after verified opioid cessation.", "Adds MATOD context so the OUD role is not overstated.", [ids.pi, ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL — Contraindicated with opioid analgesics, current opioid dependence, acute opioid withdrawal, failed naloxone challenge or positive urine opioid screen, acute hepatitis or liver failure, and hypersensitivity.", "Updates contraindications to the checked PI list and replaces stale inferred hepatic metadata with source-backed contraindication metadata.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "contraindication",
      severity: "danger",
      match: { hepatic: ["severe"] },
      note: "Acute hepatitis or liver failure is contraindicated in the checked Australian PI.",
    }),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION — Pregnancy category B3; use only if benefit justifies risk. Lactation: use caution because excretion in human milk is unknown.", "Current patient-alert severity overstated pregnancy/lactation as contraindicated; PI frames as benefit-risk/caution.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "caution",
      severity: "caution",
      note: "Pregnancy category B3; lactation excretion unknown. Use only after benefit-risk review.",
    }),
    upsertRowEdit(drug, "contra", "Renal", "CAUTION — Naltrexone and its primary metabolite are excreted primarily in urine; use caution in renal impairment.", {
      factors: ["renal"],
      action: "caution",
      severity: "caution",
      note: "PI advises caution in renal impairment because naltrexone/metabolite are primarily renally excreted.",
    }, "Adds missing PI-backed renal caution and patient metadata.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacodynamic", "CRITICAL — Opioid analgesia is antagonised. Attempts to overcome blockade can cause fatal overdose; emergency opioid analgesia may require higher opioid doses and closer respiratory monitoring because respiratory depression may be deeper and prolonged.", "Makes opioid interaction and emergency analgesia risk explicit from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Laboratory", "MANDATORY — Confirm opioid-free status before initiation; check baseline and clinically indicated LFTs. Acute hepatitis or liver failure is contraindicated; active liver disease requires careful benefit-risk review.", "Combines PI opioid-free and hepatic precautions into monitoring.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "monitor",
      severity: "caution",
      note: "Existing row requires baseline/clinically indicated LFTs and repeats that acute hepatitis/liver failure is contraindicated.",
    }),
    rowEdit(drug, "mon", "Bedside", "MONITOR — Counsel that opioid blockade changes pain-management options and overdose risk; advise patients to carry medical-alert information and warn clinicians before opioid analgesia or surgery.", "Strengthens counselling from PI emergency opioid analgesia and overdose warnings.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "The Washout Rule", "Do not initiate until the patient has been opioid-free for 7-10 days and has no withdrawal signs. If uncertain, use urine opioid screen and/or naloxone challenge before treatment.", "Refines washout rule to PI wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "Pain Crisis", "For planned or emergency pain care, prefer non-opioid, regional, or general anaesthesia strategies where possible. If opioids are required, higher doses and close monitoring may be needed.", "Replaces 'massive doses' wording with PI emergency-management language.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Half-life", "Naltrexone half-life is about 4 hours; the active 6-beta-naltrexol metabolite is about 13 hours.", "Matches PI pharmacokinetics.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check — TGA ARTG 386568, ARX-NALTREXONE Australian PI, PBS item 8370M, and Australian MATOD guidelines checked ${checkedAt} for this entry.`, "Adds source-review trail for the applied naltrexone update.", [ids.artg, ids.pi, ids.pbs, ids.matod]),
  ].filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));

  return { sources, proposedEdits: edits };
}

export function bupropionEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    pi: sourceId("bupropion-sr", "tga-pi-zyban", checkedAt),
    pbs: sourceId("bupropion-sr", "pbs-8465m-8710k", checkedAt),
  };
  const cachePath = sourceCachePath("bupropion-sr");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.pi,
      drugSlug: "bupropion-sr",
      sourceType: "tga-pi",
      title: "ZYBAN SR Australian Product Information: bupropion hydrochloride modified release tablet",
      url: "https://apps.medicines.org.au/files/gwpbupor.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "ZYBAN bupropion Australian Product Information",
      supports: [
        "reviewed-full-entry",
        "Indication: short-term adjunctive therapy for nicotine dependence in patients committed to quitting with counselling",
        "Dose: start while still smoking; target stop date in first two weeks; 150 mg daily for 3 days then 150 mg twice daily; at least 8 hours between doses; max single 150 mg and max daily 300 mg",
        "Discontinue if no significant abstinence progress by week 7",
        "Swallow tablets whole; do not crush, divide, or chew",
        "Contraindications: seizure disorder/history, CNS tumour, abrupt alcohol or benzodiazepine withdrawal, current/previous bulimia or anorexia, concomitant MAOI or within 14 days, hypersensitivity",
        "Seizure risk is dose-related; about 0.1% at sustained-release doses up to 300 mg/day",
        "Caution and reduced dose/frequency in renal impairment and hepatic impairment; severe hepatic cirrhosis maximum 150 mg every other day",
        "Elderly may require reduced frequency/dose because renal function is more likely reduced",
        "Under 18 years: safety and effectiveness not established",
        "Pregnancy category B2; pregnant smokers should be encouraged to quit without pharmacotherapy; use only if expected benefit outweighs risk",
        "Bupropion and metabolites are excreted in human milk; mothers are advised not to breastfeed",
        "Bupropion and hydroxybupropion inhibit CYP2D6; use low starting doses or reduce dose for narrow-therapeutic-index CYP2D6 substrates",
        "Alcohol should be minimised or avoided; monitor blood pressure with nicotine transdermal systems",
      ],
      limitations: ["Australian PI is used for exact dosing/safety; off-label antidepressant use needs separate source review."],
    },
    {
      sourceId: ids.pbs,
      drugSlug: "bupropion-sr",
      sourceType: "pbs",
      title: "PBS bupropion hydrochloride 150 mg modified release tablet items 8465M and 8710K",
      url: "https://www.pbs.gov.au/medicine/item/8465M",
      cachePath,
      checkedAt,
      lookupTerm: "PBS bupropion hydrochloride 150 mg modified release tablet",
      supports: [
        "slug:bupropion-sr",
        "PBS-listed bupropion hydrochloride 150 mg modified release tablet items",
        "Smoking-cessation access context should be checked against current item/restriction pages",
      ],
      limitations: ["PBS item pair requires current PBS page review before exact authority wording is used beyond general access context."],
    },
  ];

  const edits = [
    quickEdit(drug, "Route / Formulation", "Modified-release tablets (150 mg). Swallow whole; do not crush, divide, or chew because altered release increases adverse-event/seizure risk.", "Adds PI administration warning.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Usual Dose & Max", "Start while still smoking: 150 mg daily for 3 days, then 150 mg twice daily. Separate doses by at least 8 hours. Max single dose 150 mg; max daily dose 300 mg.", "Aligns quick-card dose with PI maximum single and daily dose rules.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Indication Doses", "Smoking cessation: set quit date within the first 2 weeks, preferably week 2. Treat at least 7 weeks; discontinue if no significant abstinence progress by week 7.", "Adds PI quit-date and stopping-rule detail.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated with seizure disorder/history, CNS tumour, current/previous bulimia or anorexia, abrupt alcohol or benzodiazepine withdrawal, MAOI use within 14 days, or hypersensitivity. Reduce dose/frequency in renal or hepatic impairment; severe hepatic cirrhosis max 150 mg every other day.", "Consolidates PI contraindications and renal/hepatic dose cautions.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Risks", "Dose-related seizure risk (~0.1% up to 300 mg/day SR). Insomnia, agitation, tremor, hypertension/tachycardia, neuropsychiatric symptoms, and anorexia/weight loss can occur.", "Replaces absolute/overstated risk phrasing with PI frequency and key adverse effects.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "Strong CYP2D6 inhibition: start CYP2D6 substrates at low dose or consider dose reduction. Avoid/minimise alcohol. Use caution with medicines that lower seizure threshold, levodopa/amantadine, and nicotine patches because BP can rise.", "Updates interaction wording from PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Check seizure risk factors, BP (especially with nicotine patches), renal/hepatic impairment, alcohol/benzodiazepine withdrawal risk, mood/neuropsychiatric symptoms, and adherence to dose spacing.", "Creates a clinically usable monitoring row from PI warnings.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "A noradrenaline-dopamine reuptake inhibitor approved in Australia as short-term adjunctive therapy for smoking cessation in patients committed to quitting with counselling.", "Corrects the entry from antidepressant-centred language to the checked Australian indication.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Seizure risk is dose-related and patient-factor dependent. Avoid in seizure history, eating disorders, abrupt alcohol/benzodiazepine withdrawal, CNS tumour, and MAOI exposure; keep single doses at 150 mg and daily dose at 300 mg.", "Rewrites the key safety frame with PI contraindications and dose limits.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Bottom Line", "Bupropion SR can help smoking cessation when combined with counselling, but it is a poor fit when seizure threshold is low, eating disorder history is present, alcohol/benzodiazepine withdrawal is likely, or CYP2D6 interactions are clinically important.", "Adds practical selection advice without unsupported benefit claims.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "risk", "Neurological", "CRITICAL — Seizure risk is dose-related; PI estimates about 0.1% at sustained-release doses up to 300 mg/day. Risk rises with seizure history, eating disorders, CNS tumour, abrupt alcohol/benzodiazepine withdrawal, and other seizure-threshold-lowering factors.", "Replaces overdramatic wording with PI risk estimate and risk factors.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "risk", "Cardiovascular", "HIGH — Hypertension and tachycardia can occur; monitor BP, especially if combined with nicotine transdermal systems.", "Adds PI monitoring context to cardiovascular risk.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "risk", "Metabolic", "LOW — Anorexia and weight loss can occur. Do not frame weight or sexual effects as guaranteed clinical benefits.", "Removes unsupported guarantee-style wording while retaining clinically relevant appetite/weight signal.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Smoking Cessation", "Start while the patient is still smoking: 150 mg daily for 3 days, then 150 mg twice daily. Separate doses by at least 8 hours; max single dose 150 mg and max daily dose 300 mg. Set quit date within the first 2 weeks, preferably week 2.", "Aligns dosing row with PI dose and timing rules.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Major Depression (Off-Label)", "Source check pending — the checked Australian PI indication is smoking cessation, not depression. Any antidepressant or augmentation use should be treated as off-label and separately source-reviewed.", "Prevents Australian indication overclaiming for depression use.", [ids.pi], "regulatory", "tga-pi"),
    rowEdit(drug, "form", "Oral Routes", "Modified-release tablet; swallow whole. Do not crush, divide, or chew.", "Adds essential formulation-administration warning from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "PBS-listed bupropion hydrochloride 150 mg modified-release tablet items exist for smoking-cessation access; confirm the current item/restriction details before prescribing.", "Keeps PBS wording cautious because item pages were source-checked but exact restriction wording should remain current.", [ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Primary", "TGA/PBS — Short-term adjunctive therapy for nicotine dependence in patients committed to quitting, used with counselling.", "Aligns indication wording with Australian PI.", [ids.pi, ids.pbs], "regulatory", "tga-pi"),
    rowEdit(drug, "ind", "Off-Label", "Off-label note: antidepressant use or antidepressant augmentation is outside the checked Australian PI indication and needs separate source review before being presented as Australian-approved use.", "Prevents unreviewed off-label use from reading as approved local indication.", [ids.pi], "regulatory", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL — Contraindicated with seizure disorder/history, CNS tumour, current or previous bulimia/anorexia nervosa, abrupt alcohol or benzodiazepine withdrawal, MAOI use within 14 days, hypersensitivity, or another bupropion-containing product.", "Updates absolute contraindications to the PI list.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION — Pregnancy category B2; encourage quitting without pharmacotherapy where possible and use only if expected benefit outweighs risk. Lactation: bupropion/metabolites are excreted in human milk; mothers are advised not to breastfeed.", "Corrects patient-alert severity and adds lactation advice from PI.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "caution",
      severity: "caution",
      note: "Pregnancy category B2; lactation is not recommended in the PI because bupropion/metabolites enter milk.",
    }),
    upsertRowEdit(drug, "contra", "Renal", "CAUTION — Use reduced frequency and/or dose in renal impairment and monitor closely for adverse effects because active metabolites may accumulate.", {
      factors: ["renal"],
      action: "dose-adjust",
      severity: "caution",
      note: "PI advises reduced frequency and/or dose and close monitoring in renal impairment.",
    }, "Adds missing PI-backed renal prescribing caution.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "contra", "Hepatic", "CAUTION — Mild/moderate hepatic cirrhosis requires reduced frequency. Severe hepatic cirrhosis: extreme caution; dose must not exceed 150 mg every other day.", {
      factors: ["hepatic"],
      action: "dose-adjust",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "PI gives reduced-frequency advice for hepatic cirrhosis and a severe-cirrhosis maximum of 150 mg every other day.",
    }, "Adds missing PI-backed hepatic dose limits.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "contra", "Paediatric", "AVOID — Safety and effectiveness are not established in patients younger than 18 years.", {
      factors: ["paediatric"],
      action: "caution",
      severity: "caution",
      match: { age: { lt: 18 } },
      note: "PI states safety and effectiveness are not established under 18.",
    }, "Adds missing source-backed paediatric caution.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacokinetic", "HIGH — Bupropion and hydroxybupropion inhibit CYP2D6. For CYP2D6 substrates with narrow therapeutic index or dose-sensitive toxicity, start low or reduce the existing medicine dose; monitor closely. Also avoid/minimise alcohol and use caution with levodopa/amantadine or seizure-threshold-lowering drugs.", "Replaces exaggerated interaction language with PI-backed CYP2D6 and interaction advice.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Bedside", "MONITOR — BP, insomnia/agitation, neuropsychiatric symptoms, seizure risk factors, alcohol intake, renal/hepatic impairment, and exact dose spacing. Monitor BP more closely if combined with nicotine patches.", "Expands monitoring from PI warnings and adds structured renal/hepatic metadata for patient-context matching.", [ids.pi], "clinical", "tga-pi", {
      factors: ["renal", "hepatic"],
      action: "monitor",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "PI advises dose/frequency caution and adverse-effect monitoring in renal or hepatic impairment.",
    }),
    rowEdit(drug, "pearl", "The SSRI Antidote", "Do not rely on this entry as an Australian antidepressant-switching or augmentation protocol. The checked Australian PI indication is smoking cessation; psychiatric off-label use needs separate source review.", "Removes unsupported therapeutic-positioning claim.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "The Quit Date", "Start before the quit date; set the target quit date within the first 2 weeks, preferably the second week. Stop if there is no significant abstinence progress by week 7.", "Aligns pearl with PI dosing workflow.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Mechanism", "Bupropion selectively inhibits neuronal noradrenaline and dopamine reuptake with minimal serotonin reuptake effect; its smoking-cessation mechanism is presumed to involve noradrenergic/dopaminergic effects.", "Updates mechanism to PI wording and avoids unsupported stronger claims.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check — ZYBAN SR Australian PI and PBS bupropion item pages checked ${checkedAt} for this entry.`, "Adds source-review trail for the applied bupropion update.", [ids.pi, ids.pbs]),
  ].filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));

  return { sources, proposedEdits: edits };
}

export function methadoneEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    pi: sourceId("methadone", "tga-pi-physeptone", checkedAt),
    pbs: sourceId("methadone", "pbs-13334t", checkedAt),
    matod: sourceId("methadone", "matod-guidelines", checkedAt),
  };
  const cachePath = sourceCachePath("methadone");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.pi,
      drugSlug: "methadone",
      sourceType: "tga-pi",
      title: "Physeptone Australian Product Information: methadone hydrochloride tablet",
      url: "https://apps.medicines.org.au/files/gwpphyse.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "Physeptone methadone Australian Product Information",
      supports: [
        "reviewed-full-entry",
        "Methadone half-life after chronic administration about 22 hours with range 15-60 hours",
        "Contraindications include severe respiratory depression, MAOI use within 2 weeks, ulcerative colitis, severe hepatic impairment, biliary/renal tract spasm, and existing QT prolongation including congenital long QT",
        "Respiratory depression is the major hazard; peak depressant effects persist longer than peak analgesia",
        "Deaths from respiratory depression and cardiac arrhythmias may occur during initiation/conversion",
        "QT prolongation and torsade have been observed, especially with higher doses and risk factors",
        "Hepatic impairment: metabolise more slowly; less than normal dose and response-guided dosing where not contraindicated",
        "Renal impairment: use caution and increase dosing interval to at least 8-hourly if GFR 10-50 and 12-hourly if GFR <10",
        "Pregnancy category C; use only if benefit justifies risk; neonates may have withdrawal",
        "Breastfeeding is permissible in methadone-treated mothers with infant monitoring for sedation/respiratory depression and withdrawal",
        "Interactions include CYP inducers, CNS depressants, MAOIs, QT-prolonging medicines, and electrolyte-lowering medicines",
        "Overdose management requires naloxone and ECG monitoring; naloxone duration is shorter than methadone and infusion is preferred",
      ],
      limitations: ["Physeptone PI is analgesia-focused; OAT induction/maintenance wording also uses Australian MATOD guidance."],
    },
    {
      sourceId: ids.pbs,
      drugSlug: "methadone",
      sourceType: "pbs",
      title: "PBS item 13334T: METHADONE methadone hydrochloride 5 mg/mL oral liquid",
      url: "https://www.pbs.gov.au/medicine/item/13334T",
      cachePath,
      checkedAt,
      lookupTerm: "PBS 13334T methadone hydrochloride oral liquid",
      supports: ["slug:methadone", "PBS methadone oral liquid item", "Access/formulation context for methadone oral liquid"],
      limitations: ["PBS item supports access/formulation context; OAT program rules vary by jurisdiction and require local protocol review."],
    },
    {
      sourceId: ids.matod,
      drugSlug: "methadone",
      sourceType: "australian-guideline",
      title: "National guidelines for medication-assisted treatment of opioid dependence",
      url: "https://www.health.gov.au/sites/default/files/national-guidelines-for-medication-assisted-treatment-of-opioid-dependence_0.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "Australian MATOD methadone induction initial dose 20 30 40 maintenance 60 100",
      supports: [
        "slug:methadone",
        "Methadone induction: initial 20-30 mg daily for unsanctioned opioid use; up to 40 mg for higher tolerance; first-day total generally should not exceed 40 mg unless clear high tolerance and supervised monitoring",
        "Do not give additional dose for at least 3 hours after first dose",
        "Increase by 5-10 mg every few days if no sedation/intoxication; avoid increases over 20 mg per week",
        "Therapeutic maintenance dose is generally 60-100 mg",
      ],
      limitations: ["Guideline is used for OAT induction/maintenance context; PI remains source for product contraindications and renal/hepatic/pregnancy details."],
    },
  ];

  const edits = [
    quickEdit(drug, "Usual Dose & Max", "OAT induction (WA CPOP): first dose not above 25 mg (lower if tolerance is low or uncertain); CAS consultation is required for a higher first dose. No increase for the first 2-3 days, then 5 mg every 2-3 days; no more than 35-40 mg by the end of week 1. Maintenance is generally 60-100 mg; WA standard CPOP authorisation is up to 120 mg/day.", "Replaces vague titration wording with MATOD induction and maintenance guidance.", [ids.matod], "australian-guideline"),
    quickEdit(drug, "Key Indication Doses", "OUD: supervised induction and maintenance under OAT rules. Analgesia use follows product-specific pain dosing and requires separate careful conversion because respiratory depression lasts longer than analgesia.", "Separates OAT from analgesia and adds PI respiratory-depression caution.", [ids.pi, ids.matod], "australian-guideline"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated with respiratory depression, acute asthma attack, acute alcoholism, head injury/raised intracranial pressure, MAOI use/current or within 2 weeks, severe hepatic impairment, ulcerative colitis, renal/biliary tract spasm, and existing QT prolongation/congenital long QT (Biodone Forte PI). Use caution in renal impairment and QT-risk states.", "Updates quick contraindications from PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Risks", "Delayed respiratory depression from accumulation, sedation/overdose during initiation, QT prolongation/torsade, constipation, sweating, and major interaction risk with CNS depressants, QT-prolongers, CYP inducers, and electrolyte-lowering medicines.", "Creates high-yield risk summary from PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "CNS depressants increase sedation/respiratory depression. MAOIs are contraindicated. QT-prolongers and electrolyte-lowering medicines increase torsade risk. CYP inducers such as rifampicin, phenytoin, carbamazepine, St John's Wort, and some antiretrovirals can precipitate withdrawal.", "Rewrites interaction summary from PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Monitor sedation and respiratory status during initiation/titration, QTc and electrolytes where risk factors exist, constipation, adherence/diversion, hepatic impairment, renal impairment, and interacting medicines.", "Adds source-backed monitoring priorities.", [ids.pi, ids.matod], "australian-guideline"),
    rowEdit(drug, "summary", "Overview", "Long-acting full mu-opioid receptor agonist used in opioid agonist treatment and selected pain settings. Its long, variable half-life makes supervised initiation and slow titration essential.", "Reframes overview with clinical safety focus.", [ids.pi, ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "summary", "Maximum Dose", "No simple fixed maximum for OAT; titrate under specialist/program protocol. MATOD guidance describes maintenance generally 60-100 mg; WA standard CPOP authorisation is up to 120 mg/day (higher doses need an excess-dose application). Induction is capped: first dose not above 25 mg and no more than 35-40 mg by the end of week 1 (WA CPOP).", "Avoids implying a universal maximum dose while preserving practical maintenance range.", [ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "summary", "Clinical Focus", "Methadone accumulates because respiratory-depressant effects last longer than analgesic effects and the half-life is highly variable. Early dose increases must be conservative, with sedation/respiratory checks before escalation.", "Replaces dramatic wording with PI-backed accumulation and respiratory-depression explanation.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Bottom Line", "Methadone is effective but high-risk: initiation/titration, QTc risk, CNS depressant interactions, renal/hepatic impairment, pregnancy/neonatal issues, and program access rules need active management.", "Adds practical risk domains from PI/MATOD.", [ids.pi, ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "risk", "Respiratory", "CRITICAL — Respiratory depression is the major hazard. Peak depressant effects can persist longer than peak analgesia, so accumulation during initiation or dose conversion can cause delayed overdose.", "Uses PI wording rather than non-clinical phrasing.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "risk", "Cardiovascular", "CRITICAL — QT prolongation and torsade have been reported, particularly with higher doses and risk factors. Existing QT prolongation, including congenital long QT syndrome, is contraindicated.", "Aligns QT risk with PI and keeps patient metadata for QTc caution.", [ids.pi], "clinical", "tga-pi", {
      factors: ["qtc"],
      action: "monitor",
      severity: "caution",
      match: { qtc: { gte: 450 } },
      note: "QTc risk needs ECG/electrolyte review; existing QT prolongation is contraindicated in the PI.",
    }),
    rowEdit(drug, "dose", "Opioid Use Disorder (Induction)", "WA CPOP: the first dose should not exceed 25 mg; give a lower dose if tolerance is low or uncertain. Consultation with CAS (Clinical Advisory Service) is required if a first dose above 25 mg is considered necessary. Observe 3-4 hours after the first dose; a supplementary 5 mg may be given if significant withdrawal is present at 4 hours. Do not increase for at least the first 2-3 days, then increase by 5 mg every 2-3 days subject to clinical assessment. No more than 35-40 mg by the end of week 1, and total weekly increases should not exceed 15-20 mg. (Biodone Forte PI: initial 10-20 mg.)", "Updates OAT induction to MATOD guidance.", [ids.matod], "clinical", "australian-guideline"),
    rowEdit(drug, "dose", "Severe Chronic Pain", "Analgesia dosing requires careful individual conversion and monitoring. The PI warns that respiratory-depressant effects can persist longer than analgesic effects, so initiation and conversion can be fatal if titrated too quickly.", "Replaces fixed pain dosing emphasis with PI-backed safety warning.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Renal Impairment", "CAUTION — Do not treat methadone as simply 'safe in CKD'. The PI advises caution in renal dysfunction; for repeated analgesic dosing, increase interval to at least 8-hourly when GFR is 10-50 mL/min and at least 12-hourly when GFR is <10 mL/min.", "Corrects unsafe renal simplification and adds PI interval advice.", [ids.pi], "clinical", "tga-pi", {
      factors: ["renal"],
      action: "dose-adjust",
      severity: "caution",
      match: { egfr: { lt: 50 } },
      note: "PI advises caution and longer intervals in renal dysfunction; apply with clinical context and local protocol.",
    }),
    rowEdit(drug, "form", "Prescribing & PBS", "Methadone access depends on indication, formulation, and local OAT program rules. PBS item 13334T covers methadone hydrochloride oral liquid; confirm jurisdictional authority, supervised dosing, and dispensing requirements.", "Adds PBS item and local-program caution.", [ids.pbs, ids.matod], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Primary", "TGA/PBS — Opioid agonist treatment for opioid dependence under supervised program arrangements; methadone products also have analgesia indications depending on formulation/product.", "Improves indication scope while distinguishing OAT and pain-product contexts.", [ids.pi, ids.pbs, ids.matod], "regulatory", "pbs"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL — Contraindicated with respiratory depression (especially with cyanosis and excessive bronchial secretions), during an acute asthma attack, acute alcoholism, head injury or raised intracranial pressure, MAOI use/current or within 2 weeks, severe hepatic impairment, biliary or renal tract spasm, ulcerative colitis, and existing QT prolongation including congenital long QT syndrome.", "Updates contraindication row to PI wording and broadens beyond QTc threshold alone.", [ids.pi], "clinical", "tga-pi", {
      factors: ["qtc", "hepatic"],
      action: "contraindication",
      severity: "danger",
      match: { qtc: { gte: 500 }, hepatic: ["severe"] },
      note: "Existing QT prolongation and severe hepatic impairment are PI contraindications.",
    }),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION — Pregnancy category C; use only if benefit justifies risk. For opioid dependence, avoid abrupt destabilisation and follow specialist/OAT guidance; monitor neonates for withdrawal after maternal maintenance treatment.", "Corrects contraindication-style patient metadata and adds PI/MATOD pregnancy context.", [ids.pi, ids.matod], "clinical", "australian-guideline", {
      factors: ["pregnancy"],
      action: "caution",
      severity: "caution",
      note: "Pregnancy category C; specialist/OAT context required and neonates may need withdrawal monitoring.",
    }),
    upsertRowEdit(drug, "contra", "Lactation", "CAUTION — Breastfeeding is permissible in methadone-treated mothers, but monitor the infant for sedation, respiratory depression, adequate weight gain, and withdrawal if breastfeeding stops or maternal dose changes.", {
      factors: ["lactation"],
      action: "monitor",
      severity: "caution",
      note: "PI allows breastfeeding with infant monitoring for sedation/respiratory depression and withdrawal.",
    }, "Adds missing lactation guidance from PI.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "contra", "Hepatic", "CONTRAINDICATED — Severe hepatic impairment is contraindicated. Other hepatic impairment can slow metabolism; use less than normal dosing and titrate by response where treatment is not contraindicated.", {
      factors: ["hepatic"],
      action: "dose-adjust",
      severity: "danger",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "Severe hepatic impairment is contraindicated; lesser impairment may require lower response-guided dosing.",
    }, "Adds PI hepatic impairment guidance.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacokinetic", "HIGH — CYP inducers such as rifampicin, phenytoin, carbamazepine, St John's Wort, and some antiretrovirals can lower methadone exposure and precipitate withdrawal. CNS depressants increase sedation/respiratory depression; QT-prolongers and electrolyte-lowering medicines increase torsade risk.", "Rewrites interactions using PI examples and decision-changing risks.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Cardiac", "MANDATORY — Assess QT-risk factors and interacting medicines; obtain ECG/electrolytes where clinically indicated or high dose/risk factors are present. Existing QT prolongation, including congenital long QT, is contraindicated.", "Aligns cardiac monitoring with PI QT-risk language.", [ids.pi], "clinical", "tga-pi", {
      factors: ["qtc"],
      action: "monitor",
      severity: "caution",
      match: { qtc: { gte: 450 } },
      note: "QTc elevation or risk factors require ECG/electrolyte review before and during treatment.",
    }),
    rowEdit(drug, "mon", "Bedside", "MONITOR — Check sedation, intoxication, respiratory rate, adherence/diversion risk, constipation, overdose risk, pregnancy/lactation status, renal/hepatic impairment, and concurrent CNS depressants before dose escalation.", "Adds bedside checks tied to PI/MATOD high-risk domains and structured metadata for patient-context matching.", [ids.pi, ids.matod], "clinical", "australian-guideline", {
      factors: ["renal", "hepatic", "pregnancy", "lactation"],
      action: "monitor",
      severity: "caution",
      match: { egfr: { lt: 50 }, hepatic: ["mild", "moderate", "severe"] },
      note: "Monitor renal/hepatic impairment and pregnancy/lactation status before dose escalation.",
    }),
    rowEdit(drug, "pearl", "The Half-Life Trap", "Do not judge safety from early analgesic or craving response alone. Respiratory depressant effects can persist longer than analgesia, and accumulation may become evident after repeated dosing.", "Refines practical teaching point from PI pharmacology.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Half-life", "After chronic administration, half-life is about 22 hours but can range from 15 to 60 hours. This variability is why repeated dosing and titration require caution.", "Matches PI pharmacokinetic range and interpretation.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check — Physeptone Australian PI, PBS item 13334T, and Australian MATOD guidelines checked ${checkedAt} for this entry.`, "Adds source-review trail for the applied methadone update.", [ids.pi, ids.pbs, ids.matod]),
  ].filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));

  return { sources, proposedEdits: edits };
}

export function vareniclineEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    pi: sourceId("varenicline", "tga-pi", checkedAt),
    pbs: sourceId("varenicline", "pbs-items", checkedAt),
    pbac: sourceId("varenicline", "pbac-smoking-cessation", checkedAt),
  };
  const cachePath = sourceCachePath("varenicline");
  const sources: SourceEvidence[] = [
    {
      sourceId: ids.pi,
      drugSlug: "varenicline",
      sourceType: "tga-pi",
      title: "Varenicline Australian Product Information",
      url: "https://apps.medicines.org.au/files/afpvaren.pdf",
      cachePath,
      checkedAt,
      lookupTerm: "varenicline Australian Product Information smoking cessation renal neuropsychiatric",
      supports: [
        "reviewed-full-entry",
        "Indicated as an aid to smoking cessation in adults",
        "Usual titration: 0.5 mg once daily days 1-3, 0.5 mg twice daily days 4-7, then 1 mg twice daily",
        "Patient should set a target quit date and usually begin dosing 1-2 weeks before it; alternative flexible quit approaches may be used",
        "Severe renal impairment requires lower dosing; end-stage renal disease requires further maximum-dose restriction",
        "Hypersensitivity is a contraindication",
        "Nausea is common and is reduced by taking tablets after food with water",
        "Neuropsychiatric symptoms including mood, behaviour change and suicidal ideation have been reported; monitor and stop/seek advice if serious symptoms occur",
        "Seizures have been reported; use caution in patients with seizure history or other seizure-threshold risks",
        "Co-administration with transdermal nicotine replacement increased adverse reactions in clinical study data",
        "No clinically meaningful CYP450 interaction profile",
        "Pregnancy category B3; use only if benefit justifies risk",
      ],
      limitations: [
        "Cache stores metadata and short claim summaries only; review the public PI before clinical reliance.",
        "Exact current PBS restriction wording is supported by PBS source records, not the PI.",
      ],
    },
    {
      sourceId: ids.pbs,
      drugSlug: "varenicline",
      sourceType: "pbs",
      title: "PBS varenicline items 12947K, 12978C, 5469W, and 9129L",
      url: "https://www.pbs.gov.au/medicine/item/12947K-12978C-5469W-9129L",
      cachePath,
      checkedAt,
      lookupTerm: "PBS varenicline 500 microgram 1 mg tablet streamlined authority smoking cessation",
      supports: [
        "slug:varenicline",
        "PBS item records for varenicline 500 microgram and 1 mg tablets",
        "Authority Required (STREAMLINED)",
        "Pack/item details for starter and continuation therapy",
      ],
      limitations: ["PBS supports access wording; product dose/safety details use the Australian PI."],
    },
    {
      sourceId: ids.pbac,
      drugSlug: "varenicline",
      sourceType: "pbs",
      title: "PBAC public summary: varenicline smoking cessation restriction context",
      url: "https://www.pbs.gov.au/pbs/industry/listing/elements/pbac-meetings/psd/2012-11/varenicline",
      cachePath,
      checkedAt,
      lookupTerm: "PBAC varenicline smoking cessation course 12 weeks 24 weeks counselling program",
      supports: [
        "slug:varenicline",
        "Varenicline PBS restriction context includes comprehensive support/counselling program",
        "Course commonly 12 weeks, with up to 24 weeks in selected successful initial treatment context",
        "Only one PBS-subsidised course per year and spacing from bupropion or another varenicline course requires review of current PBS wording",
      ],
      limitations: ["PBAC source is historical restriction context; always check current PBS item pages before prescribing."],
    },
  ];

  const edits = [
    quickEdit(drug, "Usual Dose & Max", "Days 1-3: PO 0.5 mg daily. Days 4-7: 0.5 mg twice daily. Day 8 onward: 1 mg twice daily for 12 weeks. Take after food with water. Max 2 mg/day; reduce dose in severe renal impairment.", "Keeps PI titration but adds administration and renal-dose caveat.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Indication Doses", "Set a target quit date and usually start varenicline 1-2 weeks before it. If abrupt quitting is not suitable, use a flexible quit date or gradual reduction plan supported by the PI rather than telling the patient they must continue smoking.", "Replaces rigid quit-date instruction with PI-supported flexible cessation options.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated in hypersensitivity. Use caution with severe renal impairment, end-stage renal disease, seizure history, significant neuropsychiatric symptoms, pregnancy, and lactation; monitor mood and behaviour during treatment.", "Consolidates PI contraindication and high-yield cautions without overstating psychiatric illness as a formal contraindication.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "Minimal CYP450 interaction burden. Combining with transdermal nicotine replacement can increase adverse effects such as nausea, headache, vomiting, dizziness, dyspepsia, and fatigue; use combination only with clear review.", "Tempers NRT-interaction wording and preserves the key PI adverse-effect signal.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Check renal function before dose selection. Monitor mood, behaviour change, agitation, depressed mood, suicidal ideation, seizures, nausea, sleep disturbance, and smoking-cessation progress.", "Adds source-backed renal, neuropsychiatric, seizure, and tolerability monitoring.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Selective alpha-4-beta-2 nicotinic receptor partial agonist used as an aid to smoking cessation in adults. It reduces withdrawal/craving and blunts nicotine reward if smoking occurs.", "Replaces promotional wording with PI-supported role and mechanism.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Use varenicline with a quit plan and behavioural support. Monitor for serious mood, behaviour, suicidal-ideation, seizure, and tolerability problems; do not present EAGLES or any single trial as proving universal psychiatric safety.", "Corrects overconfident psychiatric-safety wording and aligns with PI monitoring language.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Bottom Line", "Varenicline is a highly effective smoking-cessation medicine when paired with counselling/support, but renal dosing, neuropsychiatric monitoring, seizure history, nausea, sleep disturbance, and PBS course rules need active review.", "Adds practical source-backed risk and access frame.", [ids.pi, ids.pbs, ids.pbac], "clinical", "pbs"),
    rowEdit(drug, "risk", "Gastrointestinal", "HIGH — Nausea is common and dose-limiting for some patients. Taking tablets after food with a full glass of water improves tolerability.", "Replaces deterministic nausea wording with PI-style tolerability advice.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "risk", "Psychiatric", "MONITOR — Mood changes, agitation, behaviour change and suicidal ideation have been reported during smoking cessation and varenicline treatment. Stop and reassess urgently if serious symptoms emerge.", "Aligns psychiatric risk with PI monitoring rather than attributing it solely to nicotine withdrawal.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "The Quit Date", "MONITOR — Set a target quit date and usually start varenicline 1-2 weeks beforehand. Some patients may use a flexible quit date or gradual reduction approach if abrupt cessation is not suitable.", "Corrects the current mandatory continued-smoking instruction.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Renal Impairment", "MANDATORY — Severe renal impairment: start 0.5 mg daily and do not exceed 0.5 mg twice daily. End-stage renal disease/on haemodialysis: max 0.5 mg daily if tolerated. No hepatic dose adjustment is expected.", "Adds PI-supported severe renal and ESRD dosing rather than an incomplete eGFR rule.", [ids.pi], "clinical", "tga-pi", {
      factors: ["renal"],
      action: "dose-adjust",
      severity: "caution",
      match: { egfr: { lt: 30 } },
      note: "Severe renal impairment requires varenicline dose reduction; ESRD max is lower.",
    }),
    rowEdit(drug, "form", "Prescribing & PBS", "S4. Authority Required (STREAMLINED PBS) varenicline tablet items are listed for smoking cessation; check current PBS restrictions, course limits, counselling/support requirements, and spacing from bupropion or repeat varenicline courses.", "Replaces generic PBS wording with current PBS-item and restriction-check framing.", [ids.pbs, ids.pbac], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Clinical Place", "First-line option for adults ready to stop smoking when renal function, neuropsychiatric history, seizure risk, pregnancy/lactation, and tolerability are acceptable. Pair with behavioural support; do not combine with NRT routinely without review.", "Keeps clinical usefulness while adding source-backed patient selection.", [ids.pi, ids.pbac], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", "CONTRAINDICATED — Known hypersensitivity to varenicline or excipients. Other major cautions are handled in the dedicated caution, monitoring, and interaction rows.", "Keeps the formal contraindication row separate from caution rows so patient-context matching does not overstate cautions as contraindications.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION — Pregnancy category B3; use only if the expected benefit justifies fetal risk. Prefer non-drug support first and consider alternatives after individual risk-benefit review.", "Aligns pregnancy wording with PI category and benefit-risk approach.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "caution",
      severity: "caution",
      note: "Pregnancy category B3; lactation/pregnancy require individual benefit-risk review.",
    }),
    rowEdit(drug, "inter", "Pharmacodynamic", "CAUTION — Transdermal NRT co-administration increased adverse effects in study data. Avoid routine combination unless there is a clear plan to monitor nausea, headache, vomiting, dizziness, dyspepsia, fatigue, and overall tolerability.", "Replaces exaggerated combination warning with PI-supported adverse-effect framing.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacokinetic", "LOW — Varenicline has minimal clinically meaningful CYP450 interaction burden and is largely renally excreted unchanged; renal function matters more than CYP-mediated interactions.", "Clarifies why renal function is clinically important while preserving low CYP interaction risk.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Bedside", "MANDATORY — Review mood, behaviour change, suicidal ideation, agitation, sleep disturbance, nausea, seizure symptoms, adherence, and quit progress. Stop and reassess if serious neuropsychiatric or seizure symptoms occur.", "Updates bedside monitoring to PI-backed safety domains.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Laboratory", "MANDATORY — Check renal function before selecting dose and re-check if renal status changes. Hepatic dose adjustment is not expected.", "Makes renal-dose monitoring explicit and avoids unnecessary hepatic monitoring emphasis.", [ids.pi], "clinical", "tga-pi", {
      factors: ["renal"],
      action: "monitor",
      severity: "caution",
      match: { egfr: { lt: 30 } },
      note: "Renal function determines dose reduction in severe impairment and ESRD.",
    }),
    rowEdit(drug, "pearl", "The Nausea Fix", "Take varenicline after food with a full glass of water; dose reduction can be considered if nausea is not tolerated.", "Replaces deterministic wording with practical PI-consistent advice.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Mechanism", "Partial agonist at alpha-4-beta-2 nicotinic receptors: provides enough agonist activity to reduce craving/withdrawal while reducing the reinforcing effect of nicotine from cigarettes.", "Rewords mechanism in clinically precise terms.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Onset", "Begin 1-2 weeks before the target quit date; alternative flexible quit-date or gradual-reduction approaches may be used when abrupt cessation is not suitable.", "Replaces unqualified 'full blockade at 1 week' with source-backed quit-date timing.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check — Varenicline Australian PI, PBS item records, and PBAC smoking-cessation restriction context checked ${checkedAt} for this entry.`, "Adds source-review trail for the varenicline update.", [ids.pi, ids.pbs, ids.pbac]),
  ].filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));

  return { sources, proposedEdits: edits };
}

export const SOURCE_REVIEW_APPRAISERS: Record<string, SourceReviewAppraiser> = {
  acamprosate: acamprosateEvidence,
  "bupropion-sr": bupropionEvidence,
  methadone: methadoneEvidence,
  naltrexone: naltrexoneEvidence,
  varenicline: vareniclineEvidence,
};

export function listCuratedSourceReviewAppraiserSlugs(): string[] {
  return Object.keys(SOURCE_REVIEW_APPRAISERS).sort();
}

export function hasCuratedSourceReviewAppraiser(slug: string): boolean {
  return Boolean(SOURCE_REVIEW_APPRAISERS[slug]);
}

export function buildEvidenceForAppraisedSlugs(slugs: string[], checkedAt: string, snapshot = readSnapshot()): TrialEvidence {
  const requested = slugs.length > 0 ? slugs : [...DEFAULT_TRIAL_SLUGS];
  const sources: SourceEvidence[] = [];
  const proposedEdits: ProposedSnapshotEdit[] = [];

  for (const slug of requested) {
    const drug = findDrug(snapshot, slug);
    const appraiser = SOURCE_REVIEW_APPRAISERS[slug];
    if (!appraiser) {
      throw new Error(
        `No curated source-review appraiser is registered for slug "${slug}". Registered slugs: ${listCuratedSourceReviewAppraiserSlugs().join(", ")}.`,
      );
    }
    const evidence = appraiser(drug, checkedAt);
    sources.push(...evidence.sources);
    proposedEdits.push(...evidence.proposedEdits);
  }

  return { sources, proposedEdits };
}

export function buildEvidenceForTrial(slugs: string[], checkedAt: string, snapshot = readSnapshot()): TrialEvidence {
  return buildEvidenceForAppraisedSlugs(slugs, checkedAt, snapshot);
}

function writeCaches(sources: SourceEvidence[], proposedEdits: ProposedSnapshotEdit[], checkedAt: string): void {
  const bySlug = new Map<string, SourceEvidence[]>();
  for (const source of sources) {
    if (!source.drugSlug) continue;
    bySlug.set(source.drugSlug, [...(bySlug.get(source.drugSlug) ?? []), source]);
  }

  for (const [slug, slugSources] of bySlug.entries()) {
    const dir = path.resolve(REPORTS_DIR, "source-cache", slug);
    const cachePath = path.resolve(dir, "source-cache.json");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      cachePath,
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          drugSlug: slug,
          checkedAt,
          cacheRule: "Cached metadata and short claim summaries only. Review linked public sources before clinical reliance.",
          sources: slugSources,
          proposedEditCount: proposedEdits.filter((edit) => edit.slug === slug).length,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  }

  const manifestDir = path.resolve(REPORTS_DIR, "source-cache", TRIAL_GROUP);
  mkdirSync(manifestDir, { recursive: true });
  const editedSlugs = unique(proposedEdits.map((edit) => edit.slug));
  const sourceSlugs = [...bySlug.keys()];
  writeFileSync(
    path.resolve(manifestDir, "manifest.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        checkedAt,
        group: TRIAL_GROUP,
        mode: "appraise",
        slugs: sourceSlugs,
        editedSlugs,
        layoutSlugs: editedSlugs.length > 0 ? editedSlugs : sourceSlugs,
        sources: sources.map((source) => ({
          sourceId: source.sourceId,
          drugSlug: source.drugSlug,
          sourceType: source.sourceType,
          title: source.title,
          url: source.url,
          limitations: source.limitations,
        })),
        proposedEdits: proposedEdits.map((edit) => ({
          slug: edit.slug,
          location: edit.location,
          sourceIds: edit.sourceIds,
          riskLevel: edit.riskLevel,
        })),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  writeFileSync(
    path.resolve(REPORTS_DIR, "source-cache", "edited-drugs-manifest.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        checkedAt,
        group: TRIAL_GROUP,
        mode: "appraise",
        slugs: editedSlugs.length > 0 ? editedSlugs : sourceSlugs,
        editedSlugs,
        appraisedSlugs: sourceSlugs,
        proposedEdits: proposedEdits.length,
        manifestPath: `reports/source-cache/${TRIAL_GROUP}/manifest.json`,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

function runCli(): void {
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const slugList = argValue("--slugs", DEFAULT_TRIAL_SLUGS.join(","))
    .split(",")
    .map((slug) => slug.trim())
    .filter(Boolean);
  const { sources, proposedEdits } = buildEvidenceForTrial(slugList, checkedAt);
  const evidenceFile = sourceReviewEvidenceFileSchema.parse({
    evidenceVersion: SOURCE_REVIEW_POLICY_VERSION,
    generatedAt: new Date().toISOString(),
    sources,
    proposedEdits,
  });

  mkdirSync(REPORTS_DIR, { recursive: true });
  writeCaches(evidenceFile.sources, evidenceFile.proposedEdits, checkedAt);
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidenceFile, null, 2)}\n`, "utf8");

  console.log(
    `Three-drug source-backed trial seeded.\n` +
      `  Slugs         : ${slugList.join(", ")}\n` +
      `  Sources       : ${evidenceFile.sources.length}\n` +
      `  Proposed edits: ${evidenceFile.proposedEdits.length}\n` +
      `  Evidence file : ${path.relative(ROOT, EVIDENCE_PATH).replace(/\\/g, "/")}\n` +
      `  Manifest      : reports/source-cache/${TRIAL_GROUP}/manifest.json`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
