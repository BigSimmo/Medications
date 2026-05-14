import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, ProposedPatient, SourceReviewAppraiser, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type AdhdStimulantSlug =
  | "armodafinil"
  | "atomoxetine"
  | "dexamfetamine"
  | "guanfacine-mr"
  | "lisdexamfetamine"
  | "methylphenidate";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface AdhdStimulantConfig {
  slug: AdhdStimulantSlug;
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

function tgaSafetyUpdate(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-safety-alert",
    title,
    url,
    lookupTerm,
    supports,
    limitations: [
      "Safety update is used as contextual regulator evidence; exact dose and contraindication edits still require PI/ARTG evidence.",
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
    action: severity === "danger" ? "contraindication" : "caution",
    severity,
    note:
      severity === "danger"
        ? `${drugName} pregnancy row remains a source-backed high-risk/contraindication prompt.`
        : `${drugName} pregnancy row is treated as a source-backed benefit-risk caution, not as an automatic absolute contraindication.`,
  };
}

function monitoringPatient(factors: ProposedPatient["factors"], note: string, match?: ProposedPatient["match"]): ProposedPatient {
  return {
    factors,
    action: "monitor",
    severity: "caution",
    ...(match ? { match } : {}),
    note,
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
    "Aligns ADHD/stimulant pregnancy patient-context metadata with the row's source-backed risk level.",
    primaryIds,
    "clinical",
    "tga-pi",
    pregnancyPatient(drug.name, severity),
  );
}

function makeAppraiser(config: AdhdStimulantConfig): SourceReviewAppraiser {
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
        `Source Check - ${config.sourceLabel} checked ${checkedAt} for ADHD/stimulant batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, pregnancy/lactation, patient-context metadata, and source-row status.`,
        "Adds durable source-review trail for the ADHD/stimulant batch appraiser.",
        sources.map((entry) => entry.sourceId),
      ),
    );

    return { sources, proposedEdits: keepEdits(edits) };
  };
}

const configs: AdhdStimulantConfig[] = [
  {
    slug: "armodafinil",
    sourceLabel: "NUVIGIL ARTG/PI, TGA safety update, and PBS search",
    sources: [
      artg("226558", "TGA ARTG 226558: NUVIGIL armodafinil 250 mg tablet", "Nuvigil armodafinil ARTG 226558"),
      piFromArtg("226558", "NUVIGIL Australian PI linked from ARTG 226558", "Nuvigil armodafinil Australian Product Information", [
        "armodafinil dosing and severe hepatic impairment adjustment",
        "rash/SJS/TEN and cardiovascular warnings",
        "pregnancy category and contraceptive interaction warnings",
      ]),
      pbs("armodafinil"),
    ],
    pregnancyMetadata: "danger",
  },
  {
    slug: "atomoxetine",
    sourceLabel: "ATOMOXETINE SANDOZ ARTG/PI and PBS search",
    sources: [
      artg("238366", "TGA ARTG 238366: ATOMOXETINE SANDOZ atomoxetine 10 mg capsule", "Atomoxetine Sandoz ARTG 238366"),
      piFromArtg("238366", "ATOMOXETINE SANDOZ Australian PI linked from ARTG 238366", "Atomoxetine Australian Product Information", [
        "atomoxetine dosing and CYP2D6 interaction cautions",
        "hepatic impairment dose adjustment and severe hepatic warning",
        "suicidal ideation, cardiovascular, and pregnancy cautions",
      ]),
      pbs("atomoxetine"),
    ],
    pregnancyMetadata: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Hepatic",
        "CRITICAL — Severe idiosyncratic hepatotoxicity/liver failure (rare, but potentially fatal).",
        "Changes the liver injury patient-context action from dose-adjust to monitoring/caution for the hepatotoxicity warning row.",
        primaryIds,
        "clinical",
        "tga-pi",
        monitoringPatient(["hepatic"], "Atomoxetine hepatic-risk rows should trigger liver-safety monitoring and clinical review."),
      ),
      rowEdit(
        drug,
        "risk",
        "Psychiatric",
        "HIGH — Increased suicidal ideation in children/adolescents during the first month. Somnolence, fatigue.",
        "Changes paediatric suicidal-ideation patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        monitoringPatient(["paediatric"], "Paediatric atomoxetine use requires monitoring for suicidal ideation, especially early in treatment.", {
          age: { lt: 18 },
        }),
      ),
    ],
  },
  {
    slug: "dexamfetamine",
    sourceLabel: "ASPEN DEXAMFETAMINE ARTG/PI and PBS search",
    sources: [
      artg("19684", "TGA ARTG 19684: ASPEN DEXAMFETAMINE dexamfetamine sulfate 5 mg tablet", "Aspen dexamfetamine ARTG 19684"),
      piFromArtg("19684", "ASPEN DEXAMFETAMINE Australian PI linked from ARTG 19684", "Dexamfetamine Australian Product Information", [
        "dexamfetamine dosing and Schedule 8 access",
        "cardiovascular, psychiatric, misuse/diversion, and MAOI warnings",
        "pregnancy and lactation cautions",
      ]),
      pbs("dexamfetamine"),
    ],
    pregnancyMetadata: "caution",
  },
  {
    slug: "guanfacine-mr",
    sourceLabel: "INTUNIV ARTG/PI and PBS search",
    sources: [
      artg("275278", "TGA ARTG 275278: INTUNIV guanfacine 1 mg modified-release tablet", "Intuniv guanfacine ARTG 275278"),
      piFromArtg("275278", "INTUNIV Australian PI linked from ARTG 275278", "Intuniv guanfacine Australian Product Information", [
        "guanfacine MR dosing and tapering",
        "hypotension, bradycardia, sedation, and CYP3A4 interaction warnings",
        "pregnancy category and population cautions",
      ]),
      pbs("guanfacine"),
    ],
    pregnancyMetadata: "caution",
  },
  {
    slug: "lisdexamfetamine",
    sourceLabel: "VYVANSE ARTG/PI, TGA safety update, and PBS search",
    sources: [
      artg("284019", "TGA ARTG 284019: VYVANSE lisdexamfetamine dimesilate 20 mg capsule", "Vyvanse lisdexamfetamine ARTG 284019"),
      piFromArtg("284019", "VYVANSE Australian PI linked from ARTG 284019", "Vyvanse lisdexamfetamine Australian Product Information", [
        "lisdexamfetamine dosing and renal impairment maximum doses",
        "cardiovascular, psychiatric, misuse/diversion, and MAOI warnings",
        "pregnancy category and population cautions",
      ]),
      tgaSafetyUpdate(
        "tga-safety-vyvanse-2025",
        "TGA safety update: Vyvanse (lisdexamfetamine dimesilate)",
        "https://www.tga.gov.au/news/safety-updates/vyvanse-lisdexamfetamine-dimesilate",
        "Vyvanse lisdexamfetamine TGA safety update",
        ["2025 TGA review found no quality/safety/effectiveness concern from tested batches", "context for recent adverse-event reports"],
      ),
      pbs("lisdexamfetamine"),
    ],
    pregnancyMetadata: "caution",
  },
  {
    slug: "methylphenidate",
    sourceLabel: "RITALIN/CONCERTA ARTG/PI and PBS search",
    sources: [
      artg("11052", "TGA ARTG 11052: RITALIN 10 methylphenidate 10 mg tablet", "Ritalin methylphenidate ARTG 11052"),
      piFromArtg("11052", "RITALIN 10 Australian PI linked from ARTG 11052", "Ritalin methylphenidate Australian Product Information", [
        "immediate-release methylphenidate dosing",
        "cardiovascular, psychiatric, growth/appetite, misuse/diversion, and MAOI warnings",
        "pregnancy category and population cautions",
      ]),
      artg("93863", "TGA ARTG 93863: CONCERTA methylphenidate 36 mg modified-release tablet", "Concerta methylphenidate ARTG 93863"),
      piFromArtg("93863", "CONCERTA Australian PI linked from ARTG 93863", "Concerta methylphenidate Australian Product Information", [
        "extended-release methylphenidate dosing/formulation",
        "do-not-crush modified-release formulation advice",
        "cardiovascular and growth monitoring warnings",
      ]),
      pbs("methylphenidate"),
    ],
    pregnancyMetadata: "caution",
    extraEdits: (drug, _ids, primaryIds) => [
      rowEdit(
        drug,
        "risk",
        "Metabolic/GI",
        "HIGH — Severe appetite suppression, weight loss, stunted growth in children.",
        "Changes paediatric growth/appetite patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        monitoringPatient(["paediatric"], "Children prescribed methylphenidate require growth, weight, appetite, BP, and pulse monitoring.", {
          age: { lt: 18 },
        }),
      ),
      rowEdit(
        drug,
        "mon",
        "Bedside",
        "MANDATORY — Baseline and 6-monthly **BP**, **HR**, **Weight**, and Height (in children).",
        "Changes paediatric monitoring-row patient-context action from dose-adjust to monitoring.",
        primaryIds,
        "clinical",
        "tga-pi",
        monitoringPatient(["paediatric"], "Children prescribed methylphenidate require height/weight monitoring as part of routine review.", {
          age: { lt: 18 },
        }),
      ),
    ],
  },
];

export const ADHD_STIMULANT_APPRAISERS: Record<string, SourceReviewAppraiser> = Object.fromEntries(
  configs.map((config) => [config.slug, makeAppraiser(config)]),
);
