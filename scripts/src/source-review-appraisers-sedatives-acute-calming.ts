import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type SedativeAcuteCalmingSlug =
  | "alprazolam"
  | "clonazepam"
  | "diazepam"
  | "lorazepam"
  | "midazolam"
  | "nitrazepam"
  | "oxazepam"
  | "temazepam"
  | "zolpidem"
  | "zopiclone"
  | "benzatropine"
  | "cyproheptadine"
  | "dexmedetomidine"
  | "droperidol"
  | "ketamine"
  | "propranolol"
  | "ziprasidone-im";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface SedativeAcuteCalmingConfig {
  slug: SedativeAcuteCalmingSlug;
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
      "ARTG page is used as the durable public anchor for the current PI/CMI download links; re-open the linked PDF before production prescribing reliance.",
    ],
  };
}

function cmiFromArtg(artgId: string, title: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName: `tga-cmi-artg-${artgId}`,
    sourceType: "tga-cmi",
    title,
    url: `https://www.tga.gov.au/resources/artg/${artgId}`,
    lookupTerm,
    supports: ["Australian Consumer Medicine Information linked from ARTG entry", ...supports],
    limitations: [
      "CMI is accepted for source readiness where no public PI was identified; do not use it to override exact PI-level dosing or contraindication text without rechecking sponsor PI.",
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

function patient(
  factors: ProposedPatient["factors"],
  action: ProposedPatient["action"],
  severity: ProposedPatient["severity"],
  note: string,
  match?: ProposedPatient["match"],
): ProposedPatient {
  return { factors, action, severity, ...(match ? { match } : {}), note };
}

function pregnancyPatient(
  drugName: string,
  severity: "caution" | "danger" | "info",
  existing?: ProposedPatient,
): ProposedPatient {
  const action = severity === "danger" ? "contraindication" : severity === "info" ? "info" : "caution";
  // Keep a reviewed note when the row already carries the same risk level.
  if (existing?.note && existing.action === action && existing.severity === severity) return existing;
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
    "Aligns sedative/acute-calming pregnancy patient-context metadata with the row's source-backed risk level.",
    primaryIds,
    "clinical",
    "tga-pi",
    pregnancyPatient(drug.name, severity, row.patient),
  );
}

function makeAppraiser(config: SedativeAcuteCalmingConfig): SourceReviewAppraiser {
  return (drug: DrugRecord, checkedAt: string): TrialEvidence => {
    const sources = config.sources.map((template) => source(config.slug, checkedAt, template));
    const ids = Object.fromEntries(config.sources.map((template) => [template.shortName, appraiserSourceId(config.slug, template.shortName, checkedAt)]));
    const primaryIds = sources
      .filter((entry) => entry.sourceType === "tga-pi" || entry.sourceType === "tga-cmi")
      .map((entry) => entry.sourceId);
    const edits: Array<ProposedSnapshotEdit | null> = [];

    if (config.pregnancy) edits.push(pregnancyEdit(drug, primaryIds, config.pregnancy));
    edits.push(...(config.extraEdits?.(drug, ids, primaryIds) ?? []));
    edits.push(
      sourceReviewEdit(
        drug,
        `Source Check - ${config.sourceLabel} checked ${checkedAt} for sedative/acute-calming batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, pregnancy/lactation, patient-context metadata, and source-row status.`,
        "Adds durable source-review trail for the sedative/acute-calming batch appraiser.",
        sources.map((entry) => entry.sourceId),
      ),
    );

    return { sources, proposedEdits: keepEdits(edits) };
  };
}

const benzoSupports = [
  "benzodiazepine dosing and dependence/withdrawal warnings",
  "respiratory depression and CNS depressant interaction warnings",
  "pregnancy/category and population cautions",
];

const configs: SedativeAcuteCalmingConfig[] = [
  {
    slug: "alprazolam",
    sourceLabel: "KALMA/ALPRAX ARTG/PI and PBS search",
    sources: [
      artg("385850", "TGA ARTG 385850: KALMA alprazolam 0.25 mg tablet", "Kalma alprazolam ARTG 385850"),
      piFromArtg("385850", "KALMA Australian PI linked from ARTG 385850", "Kalma alprazolam Australian Product Information", benzoSupports),
      pbs("alprazolam"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "clonazepam",
    sourceLabel: "RIVOTRIL ARTG/PI and PBS search",
    sources: [
      artg("285708", "TGA ARTG 285708: RIVOTRIL clonazepam 0.5 mg tablet", "Rivotril clonazepam ARTG 285708"),
      piFromArtg("285708", "RIVOTRIL Australian PI linked from ARTG 285708", "Rivotril clonazepam Australian Product Information", benzoSupports),
      pbs("clonazepam"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Elderly / Frail",
        "CAUTION — Accumulates over weeks. Can cause stealthy, severe falls/fractures in the elderly. Use Oxazepam instead.",
        "Changes elderly clonazepam patient-context metadata from automatic contraindication to high-risk caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "caution", "caution", "Older adults are high-risk for accumulation, sedation, falls, and fractures.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "diazepam",
    sourceLabel: "DIAZEPAM-WGR ARTG/PI and PBS search",
    sources: [
      artg("335819", "TGA ARTG 335819: DIAZEPAM-WGR diazepam 2 mg tablet", "Diazepam-WGR ARTG 335819"),
      piFromArtg("335819", "DIAZEPAM-WGR Australian PI linked from ARTG 335819", "Diazepam Australian Product Information", benzoSupports),
      pbs("diazepam"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "lorazepam",
    sourceLabel: "LORAZEPAM-WGR ARTG/PI and PBS search",
    sources: [
      artg("439655", "TGA ARTG 439655: LORAZEPAM-WGR lorazepam 2.5 mg tablet", "Lorazepam-WGR ARTG 439655"),
      piFromArtg("439655", "LORAZEPAM-WGR Australian PI linked from ARTG 439655", "Lorazepam Australian Product Information", benzoSupports),
      pbs("lorazepam"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Hepatic Impairment",
        "SAFE — One of the 'L.O.T.' benzos (Lorazepam, Oxazepam, Temazepam) that do not require CYP450 oxidation. The safest options in liver disease.",
        "Removes false hepatic contraindication patient-context metadata from a row that describes relative hepatic safety.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
    ],
  },
  {
    slug: "midazolam",
    sourceLabel: "MIDAZOLAM VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("160206", "TGA ARTG 160206: MIDAZOLAM VIATRIS 5 mg/5 mL injection", "Midazolam Viatris ARTG 160206"),
      piFromArtg("160206", "MIDAZOLAM VIATRIS Australian PI linked from ARTG 160206", "Midazolam Australian Product Information", [
        "midazolam procedural sedation and ICU sedation context",
        "respiratory depression and cardiorespiratory monitoring warnings",
        "elderly dose sensitivity and CNS depressant interaction warnings",
      ]),
      pbs("midazolam"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Neurological",
        "HIGH — Profound anterograde amnesia (desired for procedures, dangerous otherwise), paradoxical agitation (especially in kids/elderly).",
        "Changes elderly paradoxical-agitation patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults need close monitoring for paradoxical agitation, oversedation, and falls.", {
          age: { gte: 65 },
        }),
      ),
      rowEdit(
        drug,
        "contra",
        "Elderly & Frail",
        "CAUTION — Markedly increased sensitivity. For IV conscious sedation in elderly or severely ill patients the PI initial dose is 1-1.5 mg, and total doses above 3.5 mg are not usually necessary; titrate slowly.",
        "Changes elderly midazolam patient-context metadata from contraindication to dose-adjust caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "dose-adjust", "caution", "Hypnovel PI: reduce the initial IV sedation dose to 1-1.5 mg in elderly or severely ill patients and titrate slowly.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "nitrazepam",
    sourceLabel: "MOGADON/ALODORM nitrazepam ARTG, PI/CMI, and PBS search",
    sources: [
      artg("13751", "TGA ARTG 13751: MOGADON nitrazepam 5 mg tablet blister pack", "Mogadon nitrazepam ARTG 13751"),
      piFromArtg("13751", "MOGADON Australian PI linked from ARTG 13751", "Mogadon nitrazepam Australian Product Information", benzoSupports),
      cmiFromArtg("54009", "ALODORM Australian CMI linked from ARTG 54009", "Alodorm nitrazepam Australian Consumer Medicine Information", benzoSupports),
      pbs("nitrazepam"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Elderly",
        "CRITICAL — Avoid routine use in older/frail patients because prolonged sedation, confusion, unsteadiness and falls are common. If unavoidable, use the lowest dose for the shortest duration and review frequently.",
        "Replaces informal elderly-risk wording with source-backed benzodiazepine harm language from Australian PI/CMI sources.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["elderly"],
          "contraindication",
          "danger",
          "Nitrazepam is long-acting and substantially increases sedation, confusion, unsteadiness and falls in older/frail patients.",
          { age: { gte: 65 } },
        ),
      ),
    ],
  },
  {
    slug: "oxazepam",
    sourceLabel: "SEREPAX ARTG/PI and PBS search",
    sources: [
      artg("174675", "TGA ARTG 174675: SEREPAX oxazepam 15 mg tablet", "Serepax oxazepam ARTG 174675"),
      piFromArtg("174675", "SEREPAX Australian PI linked from ARTG 174675", "Serepax oxazepam Australian Product Information", benzoSupports),
      pbs("oxazepam"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Hepatic Impairment",
        "SAFE — The drug of choice for anxiety/withdrawal in severe liver failure (alongside Lorazepam).",
        "Removes false hepatic contraindication patient-context metadata from a row that describes relative hepatic safety.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
      rowEdit(
        drug,
        "mon",
        "Bedside",
        "MANDATORY — Assess falls risk in the elderly.",
        "Changes elderly oxazepam bedside patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults require falls-risk and sedation monitoring with benzodiazepines.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "temazepam",
    sourceLabel: "TEMAZE ARTG/PI and PBS search",
    sources: [
      artg("408408", "TGA ARTG 408408: TEMAZE temazepam 10 mg tablet", "Temaze temazepam ARTG 408408"),
      piFromArtg("408408", "TEMAZE Australian PI linked from ARTG 408408", "Temazepam Australian Product Information", benzoSupports),
      pbs("temazepam"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Hepatic Impairment",
        "SAFE — The 'T' in the L.O.T. benzos (Lorazepam, Oxazepam, Temazepam). Very safe in cirrhosis.",
        "Removes false hepatic contraindication patient-context metadata from a row that describes relative hepatic safety.",
        primaryIds,
        "clinical",
        "tga-pi",
      ),
      rowEdit(
        drug,
        "mon",
        "Bedside",
        "MANDATORY — Ensure the elderly patient has a urinal or commode next to the bed. If they walk to the bathroom at 2 AM under the influence of Temazepam, they will fall and break their hip.",
        "Changes elderly temazepam bedside patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults require falls-risk and sedation monitoring with hypnotics.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "zolpidem",
    sourceLabel: "ZOLPIDEM-WGR ARTG/PI and PBS search",
    sources: [
      artg("127172", "TGA ARTG 127172: ZOLPIDEM-WGR zolpidem 10 mg tablet", "Zolpidem-WGR ARTG 127172"),
      piFromArtg("127172", "ZOLPIDEM-WGR Australian PI linked from ARTG 127172", "Zolpidem Australian Product Information", [
        "zolpidem insomnia dosing",
        "complex sleep behaviours and next-day impairment warnings",
        "elderly dose sensitivity and pregnancy cautions",
      ]),
      pbs("zolpidem"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "zopiclone",
    sourceLabel: "IPCA-ZOPICLONE ARTG/CMI and PBS search",
    sources: [
      artg("239212", "TGA ARTG 239212: IPCA-ZOPICLONE zopiclone 7.5 mg tablet", "IPCA-Zopiclone ARTG 239212"),
      cmiFromArtg("239212", "IPCA-ZOPICLONE Australian CMI linked from ARTG 239212", "Zopiclone Australian Consumer Medicine Information", [
        "zopiclone use warnings and population cautions",
        "respiratory/hepatic caution context",
        "pregnancy and elderly caution context",
      ]),
      pbs("zopiclone"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "benzatropine",
    sourceLabel: "BENZTROP ARTG/PI and PBS search",
    sources: [
      artg("83130", "TGA ARTG 83130: BENZTROP benzatropine 2 mg tablet", "Benztrop benzatropine ARTG 83130"),
      piFromArtg("83130", "BENZTROP Australian PI linked from ARTG 83130", "Benzatropine Australian Product Information", [
        "benzatropine dosing for extrapyramidal symptoms",
        "anticholinergic contraindications and delirium risk",
        "elderly and urinary retention cautions",
      ]),
      pbs("benzatropine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Neurological",
        "CRITICAL — Toxic psychosis, hallucinations, delirium, memory loss (especially in older adults).",
        "Changes elderly anticholinergic delirium patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults require monitoring for anticholinergic delirium, cognitive impairment, urinary retention, and falls.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "cyproheptadine",
    sourceLabel: "PERIACTIN ARTG/PI and PBS search",
    sources: [
      artg("62384", "TGA ARTG 62384: PERIACTIN cyproheptadine 4 mg tablet", "Periactin cyproheptadine ARTG 62384"),
      piFromArtg("62384", "PERIACTIN Australian PI linked from ARTG 62384", "Periactin cyproheptadine Australian Product Information", [
        "cyproheptadine dosing and anticholinergic/sedation cautions",
        "MAOI and neonatal/paediatric warnings",
        "pregnancy category context",
      ]),
      pbs("cyproheptadine"),
    ],
    pregnancy: "info",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Neurological",
        "HIGH — Profound sedation, dizziness, confusion, paradoxical excitation in children.",
        "Changes paediatric sedation/paradoxical-excitation patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["paediatric"], "monitor", "caution", "Children require monitoring for paradoxical excitation and sedation.", {
          age: { lt: 18 },
        }),
      ),
    ],
  },
  {
    slug: "dexmedetomidine",
    sourceLabel: "DEXMEDETOMIDINE VIATRIS ARTG/PI and PBS search",
    sources: [
      artg("271410", "TGA ARTG 271410: DEXMEDETOMIDINE VIATRIS 200 microgram/2 mL vial", "Dexmedetomidine Viatris ARTG 271410"),
      piFromArtg("271410", "DEXMEDETOMIDINE VIATRIS Australian PI linked from ARTG 271410", "Dexmedetomidine Australian Product Information", [
        "dexmedetomidine ICU/procedural sedation dosing context",
        "bradycardia, hypotension, and monitoring warnings",
        "elderly titration cautions",
      ]),
      pbs("dexmedetomidine"),
    ],
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Elderly",
        "CAUTION — High risk of profound bradycardia. Titrate very slowly.",
        "Changes elderly dexmedetomidine patient-context metadata from contraindication to monitoring/caution.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(["elderly"], "monitor", "caution", "Older adults require slow titration and close heart-rate/BP monitoring.", {
          age: { gte: 65 },
        }),
      ),
    ],
  },
  {
    slug: "droperidol",
    sourceLabel: "DROPERIDOL LUPIN ARTG/PI and PBS search",
    sources: [
      artg("256892", "TGA ARTG 256892: DROPERIDOL LUPIN 5 mg/2 mL injection", "Droperidol Lupin ARTG 256892"),
      piFromArtg("256892", "DROPERIDOL LUPIN Australian PI linked from ARTG 256892", "Droperidol Australian Product Information", [
        "droperidol injection dosing and sedation context",
        "QT prolongation, torsades, and ECG monitoring warnings",
        "pregnancy and population cautions",
      ]),
      pbs("droperidol"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — QTc > 450 ms (women) or > 440 ms (men); acquired long QT (e.g. QT-prolonging drugs, hypokalaemia, hypomagnesaemia, clinically significant bradycardia); congenital long QT or a family history of it. Also: severe CNS depression, coma, Parkinson's disease, phaeochromocytoma, breastfeeding, hypersensitivity.",
        "Aligns droperidol absolute QTc contraindication metadata with the PI thresholds (> 450 ms women, > 440 ms men) and the breastfeeding contraindication.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc", "lactation"],
          "contraindication",
          "danger",
          "Droperidol Medsurge PI 4.3: not to be used with QTc > 450 ms (women) or > 440 ms (men); the alert uses the lower (male) threshold because the patient profile records no sex (Droperidol Lupin PI: > 450 ms). Breastfeeding is also a PI contraindication.",
          { qtc: { gte: 441 } },
        ),
      ),
    ],
  },
  {
    slug: "ketamine",
    sourceLabel: "KETAMINE INTERPHARMA ARTG/PI and PBS search",
    sources: [
      artg("310912", "TGA ARTG 310912: KETAMINE INTERPHARMA 250 mg/5 mL injection", "Ketamine Interpharma ARTG 310912"),
      piFromArtg("310912", "KETAMINE INTERPHARMA Australian PI linked from ARTG 310912", "Ketamine Australian Product Information", [
        "ketamine anaesthetic dosing context",
        "emergence reactions, cardiovascular stimulation, respiratory/airway monitoring",
        "Schedule 8 and abuse/misuse caution context",
      ]),
      pbs("ketamine"),
    ],
  },
  {
    slug: "propranolol",
    sourceLabel: "PROPRANOLOL-WGR ARTG/PI and PBS search",
    sources: [
      artg("222960", "TGA ARTG 222960: PROPRANOLOL-WGR propranolol 40 mg tablet", "Propranolol-WGR ARTG 222960"),
      piFromArtg("222960", "PROPRANOLOL-WGR Australian PI linked from ARTG 222960", "Propranolol Australian Product Information", [
        "propranolol dosing and cardiovascular monitoring",
        "asthma/bronchospasm, bradycardia, hypotension, diabetes, and interaction warnings",
        "pregnancy category and population cautions",
      ]),
      pbs("propranolol"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "ziprasidone-im",
    sourceLabel: "ZELDOX IM ARTG/PI and PBS search",
    sources: [
      artg("408532", "TGA ARTG 408532: ZELDOX IM ziprasidone 20 mg powder for injection", "Zeldox IM ziprasidone ARTG 408532"),
      piFromArtg("408532", "ZELDOX IM Australian PI linked from ARTG 408532", "Zeldox IM ziprasidone Australian Product Information", [
        "IM ziprasidone dosing and acute agitation context",
        "QT prolongation and cardiac contraindication warnings",
        "pregnancy and monitoring cautions",
      ]),
      pbs("ziprasidone"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — QT-interval prolongation or a history of it (any degree), congenital long QT syndrome, use with other drugs known to prolong the QT interval, arrhythmias treated with Class IA or III antiarrhythmics, recent acute myocardial infarction, uncompensated heart failure, hypersensitivity.",
        "Aligns ziprasidone IM absolute QTc contraindication metadata with the PI, which contraindicates any QT prolongation, so the alert uses the default QTc threshold.",
        primaryIds,
        "clinical",
        "tga-pi",
        patient(
          ["qtc"],
          "contraindication",
          "danger",
          "ZELDOX IM PI 4.3 contraindicates any QT-interval prolongation or a history of it; the PI gives no number, so the alert uses the default QTc threshold.",
        ),
      ),
    ],
  },
];

export const SEDATIVE_ACUTE_CALMING_APPRAISERS: Record<string, SourceReviewAppraiser> = Object.fromEntries(
  configs.map((config) => [config.slug, makeAppraiser(config)]),
);
