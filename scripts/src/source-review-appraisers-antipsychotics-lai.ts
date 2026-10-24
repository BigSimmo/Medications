import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type AntipsychoticSlug =
  | "aripiprazole"
  | "clozapine"
  | "olanzapine-wafer-odt"
  | "quetiapine"
  | "risperidone"
  | "aripiprazole-lai"
  | "flupentixol-decanoate"
  | "haloperidol-decanoate"
  | "olanzapine-pamoate-lai"
  | "paliperidone-lai"
  | "risperidone-lai"
  | "zuclopenthixol-acetate"
  | "zuclopenthixol-decanoate"
  | "amisulpride"
  | "asenapine"
  | "brexpiprazole"
  | "cariprazine"
  | "chlorpromazine"
  | "lurasidone"
  | "paliperidone-er"
  | "periciazine"
  | "trifluoperazine"
  | "ziprasidone"
  | "zuclopenthixol";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface AntipsychoticConfig {
  slug: AntipsychoticSlug;
  sourceLabel: string;
  sources: SourceTemplate[];
  pregnancy?: "caution" | "danger-caution";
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

function ausparPi(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-pi",
    title,
    url,
    lookupTerm,
    supports,
    limitations: [
      "AusPAR attachment/PI is used where a current direct Australian PI page was not available in the public index; re-check the latest PI before production prescribing reliance.",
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

function pregnancyPatient(drugName: string, severity: "caution" | "danger" = "caution"): ProposedPatient {
  return {
    factors: ["pregnancy"],
    action: "caution",
    severity,
    note: `${drugName} pregnancy row is treated as a source-backed benefit-risk caution, not as an automatic absolute contraindication.`,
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
    "Aligns antipsychotic pregnancy patient-context metadata with the row's caution wording instead of treating the row as an automatic contraindication.",
    primaryIds,
    "clinical",
    "tga-pi",
    pregnancyPatient(drug.name, severity),
  );
}

function makeAppraiser(config: AntipsychoticConfig): SourceReviewAppraiser {
  return (drug: DrugRecord, checkedAt: string): TrialEvidence => {
    const sources = config.sources.map((template) => source(config.slug, checkedAt, template));
    const ids = Object.fromEntries(config.sources.map((template) => [template.shortName, appraiserSourceId(config.slug, template.shortName, checkedAt)]));
    const primaryIds = sources
      .filter((entry) => entry.sourceType === "tga-pi" || entry.sourceType === "tga-cmi")
      .map((entry) => entry.sourceId);
    const edits: Array<ProposedSnapshotEdit | null> = [];

    if (config.pregnancy) edits.push(replacePregnancyMetadata(drug, primaryIds, config.pregnancy === "danger-caution" ? "danger" : "caution"));
    edits.push(...(config.extraEdits?.(drug, ids, primaryIds) ?? []));
    edits.push(
      sourceReviewEdit(
        drug,
        `Source Check - ${config.sourceLabel} checked ${checkedAt} for antipsychotic/LAI batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, patient-context metadata, and source-row status.`,
        "Adds durable source-review trail for the antipsychotic/LAI batch appraiser.",
        sources.map((entry) => entry.sourceId),
      ),
    );

    return { sources, proposedEdits: keepEdits(edits) };
  };
}

const ziprasidoneQtPatient: ProposedPatient = {
  factors: ["qtc"],
  action: "contraindication",
  severity: "danger",
  note: "ZELDOX PI 4.3 contraindicates any QT-interval prolongation or a history of it; the PI gives no number, so the alert uses the default QTc threshold. Co-prescribed QT-prolonging drugs (including macrolides) are checked by the interaction engine, not as an allergy.",
};

const configs: AntipsychoticConfig[] = [
  {
    slug: "aripiprazole",
    sourceLabel: "ABILIFY oral ARTG/PI and PBS search",
    sources: [
      artg("91001", "TGA ARTG 91001: ABILIFY aripiprazole 2 mg tablet", "Abilify aripiprazole ARTG 91001"),
      piFromArtg("91001", "ABILIFY Australian PI linked from ARTG 91001", "Abilify aripiprazole Australian Product Information", [
        "oral aripiprazole dosing",
        "CYP2D6/CYP3A4 interaction dose adjustment",
        "pregnancy category and population cautions",
      ]),
      pbs("aripiprazole"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "clozapine",
    sourceLabel: "CLOZARIL/CLOPINE ARTG/PI and PBS search",
    sources: [
      artg("50511", "TGA ARTG 50511: CLOZARIL clozapine 100 mg tablet", "Clozaril clozapine ARTG 50511"),
      piFromArtg("50511", "CLOZARIL Australian PI linked from ARTG 50511", "Clozaril clozapine Australian Product Information", [
        "treatment-resistant schizophrenia indication",
        "haematological monitoring",
        "myocarditis, seizure, constipation, and smoking interaction warnings",
        "pregnancy category and population cautions",
      ]),
      pbs("clozapine"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "olanzapine-wafer-odt",
    sourceLabel: "ZYPREXA/TOLAZE ODT ARTG/PI and PBS search",
    sources: [
      artg("177804", "TGA ARTG 177804: TOLAZE ODT olanzapine 5 mg orodispersible tablet", "Tolaze ODT olanzapine ARTG 177804"),
      artg("56606", "TGA ARTG 56606: ZYPREXA olanzapine 10 mg tablet", "Zyprexa olanzapine ARTG 56606"),
      piFromArtg("56606", "ZYPREXA Australian PI linked from ARTG 56606", "Zyprexa olanzapine Australian Product Information", [
        "oral olanzapine dosing",
        "metabolic and sedation risk",
        "pregnancy category and population cautions",
      ]),
      pbs("olanzapine"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "quetiapine",
    sourceLabel: "SEROQUEL ARTG/PI and PBS search",
    sources: [
      artg("58112", "TGA ARTG 58112: SEROQUEL quetiapine 25 mg tablet", "Seroquel quetiapine ARTG 58112"),
      piFromArtg("58112", "SEROQUEL Australian PI linked from ARTG 58112", "Seroquel quetiapine Australian Product Information", [
        "dose ranges by indication",
        "CYP3A4 interaction contraindication",
        "metabolic, sedation, QTc, and pregnancy cautions",
      ]),
      pbs("quetiapine"),
    ],
  },
  {
    slug: "risperidone",
    sourceLabel: "RISPERDAL ARTG/PI and PBS search",
    sources: [
      artg("48486", "TGA ARTG 48486: RISPERDAL risperidone 2 mg tablet", "Risperdal risperidone ARTG 48486"),
      piFromArtg("48486", "RISPERDAL Australian PI linked from ARTG 48486", "Risperdal risperidone Australian Product Information", [
        "oral risperidone indications and dosing",
        "prolactin/EPS/metabolic warnings",
        "elderly dementia warning",
      ]),
      pbs("risperidone"),
    ],
  },
  {
    slug: "aripiprazole-lai",
    sourceLabel: "ABILIFY MAINTENA/ASIMTUFII ARTG/PI and PBS search",
    sources: [
      artg("297644", "TGA ARTG 297644: ABILIFY MAINTENA aripiprazole 400 mg LAI", "Abilify Maintena aripiprazole ARTG 297644"),
      artg("410032", "TGA ARTG 410032: ABILIFY ASIMTUFII aripiprazole LAI", "Abilify Asimtufii aripiprazole ARTG 410032"),
      piFromArtg("297644", "ABILIFY MAINTENA Australian PI linked from ARTG 297644", "Abilify Maintena Australian Product Information", [
        "LAI initiation and oral overlap",
        "dose adjustment with CYP2D6/CYP3A4 interactions",
        "pregnancy and hepatic cautions",
      ]),
      pbs("aripiprazole maintena"),
    ],
  },
  {
    slug: "flupentixol-decanoate",
    sourceLabel: "FLUANXOL DEPOT ARTG/PI and PBS search",
    sources: [
      artg("47109", "TGA ARTG 47109: FLUANXOL DEPOT flupentixol decanoate 20 mg/mL", "Fluanxol Depot flupentixol ARTG 47109"),
      piFromArtg("47109", "FLUANXOL DEPOT Australian PI linked from ARTG 47109", "Fluanxol Depot Australian Product Information", [
        "depot dosing interval",
        "EPS/QTc cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("flupentixol decanoate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "haloperidol-decanoate",
    sourceLabel: "HALDOL DECANOATE ARTG/PI and PBS search",
    sources: [
      artg("46901", "TGA ARTG 46901: HALDOL DECANOATE haloperidol decanoate injection", "Haldol Decanoate haloperidol ARTG 46901"),
      piFromArtg("46901", "HALDOL DECANOATE Australian PI linked from ARTG 46901", "Haldol Decanoate Australian Product Information", [
        "depot conversion and maintenance dosing",
        "QTc/EPS/NMS cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("haloperidol decanoate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "olanzapine-pamoate-lai",
    sourceLabel: "ZYPREXA RELPREVV ARTG/PI and PBS search",
    sources: [
      artg("143658", "TGA ARTG 143658: ZYPREXA RELPREVV olanzapine pamoate 210 mg", "Zyprexa Relprevv ARTG 143658"),
      artg("143636", "TGA ARTG 143636: ZYPREXA RELPREVV olanzapine pamoate 405 mg", "Zyprexa Relprevv ARTG 143636"),
      piFromArtg("143658", "ZYPREXA RELPREVV Australian PI linked from ARTG 143658", "Zyprexa Relprevv Australian Product Information", [
        "post-injection syndrome risk and observation",
        "LAI dose schedules",
        "pregnancy category and population cautions",
      ]),
      pbs("olanzapine pamoate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "paliperidone-lai",
    sourceLabel: "INVEGA SUSTENNA ARTG/PI/AusPAR and PBS search",
    sources: [
      artg("160857", "TGA ARTG 160857: INVEGA SUSTENNA paliperidone palmitate 150 mg", "Invega Sustenna ARTG 160857"),
      piFromArtg("160857", "INVEGA SUSTENNA Australian PI linked from ARTG 160857", "Invega Sustenna Australian Product Information", [
        "initiation regimen",
        "renal impairment dose limits",
        "prolactin/metabolic/EPS cautions",
      ]),
      ausparPi("tga-auspar-paliperidone-palmitate", "TGA AusPAR: Paliperidone palmitate / Invega Sustenna", "https://www.tga.gov.au/resources/auspar/auspar-paliperidone-palmitate", "Invega Sustenna AusPAR paliperidone palmitate", [
        "LAI regulatory context",
        "renal impairment source context",
      ]),
      pbs("paliperidone palmitate"),
    ],
  },
  {
    slug: "risperidone-lai",
    sourceLabel: "RISPERDAL CONSTA ARTG/PI and PBS search",
    sources: [
      artg("81489", "TGA ARTG 81489: RISPERDAL CONSTA risperidone 25 mg LAI", "Risperdal Consta risperidone ARTG 81489"),
      piFromArtg("81489", "RISPERDAL CONSTA Australian PI linked from ARTG 81489", "Risperdal Consta Australian Product Information", [
        "depot dosing and oral overlap",
        "elderly dementia warning",
        "prolactin/metabolic/EPS cautions",
      ]),
      pbs("risperdal consta"),
    ],
  },
  {
    slug: "zuclopenthixol-acetate",
    sourceLabel: "CLOPIXOL ACUPHASE ARTG/PI and PBS search",
    sources: [
      artg("46061", "TGA ARTG 46061: CLOPIXOL ACUPHASE zuclopenthixol acetate injection", "Clopixol Acuphase ARTG 46061"),
      piFromArtg("46061", "CLOPIXOL ACUPHASE Australian PI linked from ARTG 46061", "Clopixol Acuphase Australian Product Information", [
        "short-acting depot use and repeat-dose limits",
        "sedation/EPS cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("zuclopenthixol acetate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "zuclopenthixol-decanoate",
    sourceLabel: "CLOPIXOL DEPOT ARTG/PI and PBS search",
    sources: [
      artg("45082", "TGA ARTG 45082: CLOPIXOL DEPOT zuclopenthixol decanoate 200 mg/mL", "Clopixol Depot ARTG 45082"),
      piFromArtg("45082", "CLOPIXOL DEPOT Australian PI linked from ARTG 45082", "Clopixol Depot Australian Product Information", [
        "depot dosing interval",
        "EPS/sedation/QTc cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("zuclopenthixol decanoate"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "amisulpride",
    sourceLabel: "SOLIAN ARTG/PI and PBS search",
    sources: [
      artg("96425", "TGA ARTG 96425: SOLIAN amisulpride 200 mg tablet", "Solian amisulpride ARTG 96425"),
      piFromArtg("96425", "SOLIAN Australian PI linked from ARTG 96425", "Solian amisulpride Australian Product Information", [
        "renal dose adjustment and severe renal contraindication",
        "QTc/prolactin cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("amisulpride"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "asenapine",
    sourceLabel: "SAPHRIS ARTG/PI and PBS search",
    sources: [
      artg("166562", "TGA ARTG 166562: SAPHRIS asenapine 5 mg sublingual wafer", "Saphris asenapine ARTG 166562"),
      piFromArtg("166562", "SAPHRIS Australian PI linked from ARTG 166562", "Saphris asenapine Australian Product Information", [
        "sublingual administration",
        "severe hepatic impairment contraindication",
        "pregnancy category and population cautions",
      ]),
      pbs("asenapine"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "brexpiprazole",
    sourceLabel: "REXULTI ARTG/PI and PBS search",
    sources: [
      artg("273225", "TGA ARTG 273225: REXULTI brexpiprazole 0.25 mg tablet", "Rexulti brexpiprazole ARTG 273225"),
      piFromArtg("273225", "REXULTI Australian PI linked from ARTG 273225", "Rexulti brexpiprazole Australian Product Information", [
        "schizophrenia and adjunctive MDD indications",
        "CYP dose adjustment",
        "elderly dementia and pregnancy cautions",
      ]),
      pbs("brexpiprazole"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "cariprazine",
    sourceLabel: "REAGILA ARTG/PI/AusPMDS and PBS search",
    sources: [
      artg("325479", "TGA ARTG 325479: REAGILA cariprazine 4.5 mg capsule", "Reagila cariprazine ARTG 325479"),
      piFromArtg("325479", "REAGILA Australian PI linked from ARTG 325479", "Reagila cariprazine Australian Product Information", [
        "schizophrenia indication",
        "long half-life and CYP3A4 interaction cautions",
        "pregnancy category and population cautions",
      ]),
      {
        shortName: "tga-auspmd-reagila",
        sourceType: "tga-artg",
        title: "TGA AusPMD: Reagila cariprazine approval summary",
        url: "https://www.tga.gov.au/resources/auspmd/reagila",
        lookupTerm: "Reagila cariprazine AusPMD",
        supports: ["Australian approval summary", "schizophrenia indication"],
      },
      pbs("cariprazine"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "chlorpromazine",
    sourceLabel: "LARGACTIL ARTG/PI and PBS search",
    sources: [
      artg("27511", "TGA ARTG 27511: LARGACTIL chlorpromazine 50 mg/2 mL injection", "Largactil chlorpromazine ARTG 27511"),
      piFromArtg("27511", "LARGACTIL Australian PI linked from ARTG 27511", "Largactil chlorpromazine Australian Product Information", [
        "chlorpromazine indications and dosing context",
        "sedation, hypotension, QTc, anticholinergic cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("chlorpromazine"),
    ],
    pregnancy: "caution",
  },
  {
    slug: "lurasidone",
    sourceLabel: "LATUDA ARTG/PI and PBS search",
    sources: [
      artg("206654", "TGA ARTG 206654: LATUDA lurasidone 20 mg tablet", "Latuda lurasidone ARTG 206654"),
      piFromArtg("206654", "LATUDA Australian PI linked from ARTG 206654", "Latuda lurasidone Australian Product Information", [
        "schizophrenia and bipolar depression indication context",
        "food administration requirement",
        "strong CYP3A4 contraindications",
        "pregnancy category and population cautions",
      ]),
      pbs("lurasidone"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Pregnancy",
        "CAUTION — **Pregnancy** Category B1. Use only after individual benefit-risk review; avoid describing fetal safety as guaranteed.",
        "Removes over-certain pregnancy wording while preserving the lower Australian pregnancy category signal.",
        primaryIds,
        "clinical",
        "tga-pi",
        pregnancyPatient("Lurasidone"),
      ),
    ],
  },
  {
    slug: "paliperidone-er",
    sourceLabel: "INVEGA ARTG/PI and PBS search",
    sources: [
      artg("130732", "TGA ARTG 130732: INVEGA paliperidone 12 mg modified release tablet", "Invega paliperidone ARTG 130732"),
      piFromArtg("130732", "INVEGA Australian PI linked from ARTG 130732", "Invega paliperidone Australian Product Information", [
        "renal impairment dose limits",
        "mechanical GI obstruction caution",
        "elderly dementia warning",
      ]),
      pbs("paliperidone"),
    ],
  },
  {
    slug: "periciazine",
    sourceLabel: "NEULACTIL ARTG/PI and PBS search",
    sources: [
      artg("27523", "TGA ARTG 27523: NEULACTIL periciazine 10 mg tablet", "Neulactil periciazine ARTG 27523"),
      piFromArtg("27523", "NEULACTIL Australian PI linked from ARTG 27523", "Neulactil periciazine Australian Product Information", [
        "periciazine formulation and indication context",
        "sedation, hypotension, anticholinergic, and elderly cautions",
      ]),
      pbs("periciazine"),
    ],
  },
  {
    slug: "trifluoperazine",
    sourceLabel: "STELAZINE cancellation evidence and PBS search",
    sources: [
      {
        shortName: "tga-cancellation-stelazine-71780",
        sourceType: "tga-artg",
        title: "TGA cancellation record: STELAZINE trifluoperazine 5 mg bottle ARTG 71780",
        url: "https://www.tga.gov.au/resources/cancellations-by-sponsors/stelazine-trifluoperazine-5mg-hydrochloride-tablet-bottle-cancelled-under-s301c",
        lookupTerm: "Stelazine trifluoperazine ARTG 71780 cancellation",
        supports: ["historical Australian ARTG identity", "trifluoperazine supply/source-gap context"],
        limitations: ["Cancelled ARTG record. Use current Australian sponsor/PI evidence if re-supply or active ARTG status changes."],
      },
      {
        shortName: "tga-cmi-stelazine",
        sourceType: "tga-cmi",
        title: "STELAZINE trifluoperazine Australian Consumer Medicine Information",
        url: "https://medsinfo.com.au/api/documents/Stelazine_CMI?format=pdf",
        lookupTerm: "Stelazine trifluoperazine Australian Consumer Medicine Information",
        supports: [
          "Australian patient-facing medicine information",
          "trifluoperazine indication and administration context",
          "population cautions and interaction warnings",
          "source-reviewed status for current guide row appraisal",
        ],
        limitations: [
          "CMI is patient-facing and is not a substitute for the latest full PI where exact dose-limit or specialist prescribing detail is required.",
        ],
      },
      pbs("trifluoperazine"),
    ],
  },
  {
    slug: "ziprasidone",
    sourceLabel: "ZELDOX ARTG/PI and PBS search",
    sources: [
      artg("65528", "TGA ARTG 65528: ZELDOX ziprasidone 60 mg capsule", "Zeldox ziprasidone ARTG 65528"),
      piFromArtg("65528", "ZELDOX Australian PI linked from ARTG 65528", "Zeldox ziprasidone Australian Product Information", [
        "QTc contraindications and monitoring",
        "food administration requirement",
        "pregnancy category and population cautions",
      ]),
      pbs("ziprasidone"),
    ],
    pregnancy: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL — QT-interval prolongation or a history of it (any degree), congenital long QT syndrome, use with other drugs known to prolong the QT interval (e.g. Sotalol, Amiodarone, Macrolides), arrhythmias treated with Class IA or III antiarrhythmics, recent acute myocardial infarction, uncompensated heart failure, hypersensitivity.",
        "Keeps the contraindication text unchanged; the PI contraindicates any QT prolongation, so the QTc alert uses the default threshold rather than 500 ms.",
        primaryIds,
        "clinical",
        "tga-pi",
        ziprasidoneQtPatient,
      ),
    ],
  },
  {
    slug: "zuclopenthixol",
    sourceLabel: "CLOPIXOL oral ARTG/PI and PBS search",
    sources: [
      artg("45077", "TGA ARTG 45077: CLOPIXOL zuclopenthixol 10 mg tablet", "Clopixol zuclopenthixol ARTG 45077"),
      piFromArtg("45077", "CLOPIXOL oral Australian PI linked from ARTG 45077", "Clopixol zuclopenthixol Australian Product Information", [
        "oral dosing and transition to depot context",
        "EPS/sedation/QTc cautions",
        "pregnancy category and population cautions",
      ]),
      pbs("zuclopenthixol"),
    ],
    pregnancy: "caution",
  },
];

export const ANTIPSYCHOTIC_LAI_APPRAISERS: Record<string, SourceReviewAppraiser> = Object.fromEntries(
  configs.map((config) => [config.slug, makeAppraiser(config)]),
);
