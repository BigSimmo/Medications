import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  rowEdit,
  sourceReviewEdit,
} from "./source-review-appraiser-helpers.js";

type AntidepressantSlug =
  | "agomelatine"
  | "amitriptyline"
  | "citalopram"
  | "clomipramine"
  | "desvenlafaxine"
  | "dosulepin"
  | "doxepin"
  | "duloxetine"
  | "escitalopram"
  | "fluoxetine"
  | "fluvoxamine"
  | "imipramine"
  | "mirtazapine"
  | "moclobemide"
  | "nortriptyline"
  | "paroxetine"
  | "phenelzine"
  | "reboxetine"
  | "sertraline"
  | "tranylcypromine"
  | "venlafaxine-xr"
  | "vortioxetine";

interface SourceTemplate {
  shortName: string;
  sourceType: SourceEvidence["sourceType"];
  title: string;
  url: string;
  lookupTerm: string;
  supports: string[];
  limitations?: string[];
}

interface PregnancyReview {
  proposedText?: string;
  note: string;
  factors?: Array<"pregnancy" | "lactation" | "paediatric">;
  action?: "caution" | "contraindication";
  severity?: "caution" | "danger";
}

interface AntidepressantReviewConfig {
  slug: AntidepressantSlug;
  sourceLabel: string;
  sources: SourceTemplate[];
  pregnancy?: PregnancyReview;
  extraEdits?: (drug: DrugRecord, ids: Record<string, string>) => Array<ProposedSnapshotEdit | null>;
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

function pbsSearch(slug: string, term: string, support: "pbs-item" | "pbs-not-listed-checked" = "pbs-item"): SourceTemplate {
  return {
    shortName: support === "pbs-item" ? "pbs-search" : "pbs-not-listed-checked",
    sourceType: "pbs",
    title: `PBS search checked: ${term}`,
    url: `https://www.pbs.gov.au/pbs/search?term=${encodeURIComponent(term)}`,
    lookupTerm: `PBS ${term}`,
    supports: [support],
    limitations: [
      "PBS search/source status is used for access-status appraisal. Recheck item pages and restrictions before prescribing or syncing production data.",
    ],
  };
}

function artg(slug: string, artgId: string, title: string, lookupTerm: string): SourceTemplate {
  return {
    shortName: `tga-artg-${artgId}`,
    sourceType: "tga-artg",
    title,
    url: `https://www.tga.gov.au/resources/artg/${artgId}`,
    lookupTerm,
    supports: ["Australian ARTG entry", "product identity", "schedule/formulation anchor"],
  };
}

function pi(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-pi",
    title,
    url,
    lookupTerm,
    supports,
  };
}

function cmi(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-cmi",
    title,
    url,
    lookupTerm,
    supports,
  };
}

function medicineFinderPi(shortName: string, title: string, url: string, lookupTerm: string, supports: string[]): SourceTemplate {
  return {
    shortName,
    sourceType: "tga-pi",
    title,
    url,
    lookupTerm,
    supports,
    limitations: ["Australian Medicine Finder renders current Australian PI/CMI text; direct ARTG identity is recorded separately where available."],
  };
}

function pregnancyPatient(review: PregnancyReview): NonNullable<ProposedSnapshotEdit["proposedPatient"]> {
  return {
    factors: review.factors ?? ["pregnancy"],
    action: review.action ?? "caution",
    severity: review.severity ?? "caution",
    note: review.note,
  };
}

function keepEdits(edits: Array<ProposedSnapshotEdit | null>): ProposedSnapshotEdit[] {
  return edits.filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));
}

function makeAppraiser(config: AntidepressantReviewConfig) {
  return (drug: DrugRecord, checkedAt: string): TrialEvidence => {
    const sources = config.sources.map((template) => source(config.slug, checkedAt, template));
    const ids = Object.fromEntries(
      config.sources.map((template) => [template.shortName, appraiserSourceId(config.slug, template.shortName, checkedAt)]),
    );
    const primaryIds = sources
      .filter((entry) => entry.sourceType === "tga-pi" || entry.sourceType === "tga-cmi")
      .map((entry) => entry.sourceId);
    const sourceIds = sources.map((entry) => entry.sourceId);
    const edits: Array<ProposedSnapshotEdit | null> = [];

    if (config.pregnancy) {
      const row = drug.sections.find((section) => section.type === "contra")?.rows.find((item) => item.key === "Pregnancy");
      if (row) {
        edits.push(
          rowEdit(
            drug,
            "contra",
            "Pregnancy",
            config.pregnancy.proposedText ?? row.val,
            "Aligns patient-context severity with source-backed pregnancy/lactation caution wording rather than treating every pregnancy row as an automatic absolute contraindication.",
            primaryIds,
            "clinical",
            sources.find((entry) => entry.sourceType === "tga-pi") ? "tga-pi" : "tga-cmi",
            pregnancyPatient(config.pregnancy),
          ),
        );
      }
    }

    edits.push(...(config.extraEdits?.(drug, ids) ?? []));
    edits.push(
      sourceReviewEdit(
        drug,
        `Source Check - ${config.sourceLabel} checked ${checkedAt} for antidepressant batch appraisal: identity/access, indication, dosing, contraindications/populations, interactions, monitoring, patient-context metadata, and source-row status.`,
        "Adds durable source-review trail for the antidepressant batch appraiser.",
        sourceIds,
      ),
    );

    return { sources, proposedEdits: keepEdits(edits) };
  };
}

const commonPregnancy = (drugName: string): PregnancyReview => ({
  note: `${drugName} pregnancy row is a caution/benefit-risk prompt in this guide; it is not treated as an automatic absolute contraindication from the checked Australian source.`,
});

const antidepressants: AntidepressantReviewConfig[] = [
  {
    slug: "agomelatine",
    sourceLabel: "VALDOXAN/VALOMEL Australian PI, TGA ARTG 159712, and PBS non-listing search",
    sources: [
      artg("agomelatine", "159712", "TGA ARTG 159712: VALDOXAN agomelatine 25 mg film-coated tablet", "VALDOXAN agomelatine ARTG 159712"),
      pi("tga-pi-valdoxan", "VALDOXAN Australian Product Information", "https://apps.medicines.org.au/files/sepvaldx.pdf", "Valdoxan agomelatine Australian Product Information", [
        "MDD/GAD indications by Australian product",
        "25 mg nocte with max 50 mg nocte",
        "liver function testing schedule",
        "hepatic contraindication and CYP1A2 inhibitor contraindication",
        "pregnancy category B1 and population cautions",
      ]),
      pbsSearch("agomelatine", "agomelatine", "pbs-not-listed-checked"),
    ],
    pregnancy: commonPregnancy("Agomelatine"),
  },
  {
    slug: "amitriptyline",
    sourceLabel: "ENDEP Australian PI/CMI, ARTG 71044/59788/64425, and PBS search",
    sources: [
      artg("amitriptyline", "71044", "TGA ARTG 71044: ENDEP amitriptyline 10 mg tablet", "Endep amitriptyline ARTG 71044"),
      pi("tga-pi-endep", "ENDEP Australian Product Information", "https://apps.medicines.org.au/files/afpendep.pdf", "Endep amitriptyline Australian Product Information", [
        "major depression indication",
        "tablet strengths",
        "recent myocardial infarction contraindication",
        "MAOI and cisapride contraindications",
        "TCA adverse effect profile and half-life",
      ]),
      cmi("tga-cmi-endep", "ENDEP Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afcendep&src=Direct&type=cmi", "Endep amitriptyline CMI", [
        "patient-facing contraindications",
        "MAOI washout",
        "not approved for depression in children/adolescents under 18",
      ]),
      pbsSearch("amitriptyline", "amitriptyline"),
    ],
    pregnancy: commonPregnancy("Amitriptyline"),
  },
  {
    slug: "citalopram",
    sourceLabel: "CELAPRAM Australian PI/CMI, ARTG 82904, and PBS search",
    sources: [
      artg("citalopram", "82904", "TGA ARTG 82904: CELAPRAM citalopram 20 mg tablet", "Celapram citalopram ARTG 82904"),
      pi("tga-pi-celapram", "CELAPRAM Australian Product Information", "https://apps.medicines.org.au/files/afpcelap.pdf", "Celapram citalopram Australian Product Information", [
        "major depression indication",
        "adult max 40 mg/day",
        "elderly max 20 mg/day",
        "not for children/adolescents under 18",
        "QT and interaction cautions",
      ]),
      pbsSearch("citalopram", "citalopram"),
    ],
    pregnancy: commonPregnancy("Citalopram"),
    extraEdits: (drug, ids) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL - Baseline prolonged QTc or congenital long QT syndrome, concurrent MAOI use, or medicines known to prolong QTc without specialist review.",
        "Replaces a single hard QTc threshold with PI-consistent QT-risk wording while preserving the MAOI contraindication.",
        [ids["tga-pi-celapram"]],
        "clinical",
        "tga-pi",
        {
          factors: ["qtc"],
          action: "contraindication",
          severity: "danger",
          match: { qtc: { gte: 500 } },
          note: "Citalopram PI/source review supports avoiding significant QT prolongation risk; ECG review is needed before dose escalation.",
        },
      ),
    ],
  },
  {
    slug: "clomipramine",
    sourceLabel: "PLACIL Australian CMI/ARTG 143879 and PBS search",
    sources: [
      artg("clomipramine", "143879", "TGA ARTG 143879: PLACIL clomipramine 25 mg tablet", "Placil clomipramine ARTG 143879"),
      cmi("tga-cmi-placil", "PLACIL Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afcplaci", "Placil clomipramine Consumer Medicine Information", [
        "depression/OCD/phobia/narcolepsy cataplexy indications",
        "25 mg formulation",
        "TCA safety and interaction warnings",
      ]),
      pbsSearch("clomipramine", "clomipramine"),
    ],
    pregnancy: commonPregnancy("Clomipramine"),
  },
  {
    slug: "desvenlafaxine",
    sourceLabel: "PRISTIQ Australian PI/CMI, ARTG 227804, and PBS search",
    sources: [
      artg("desvenlafaxine", "227804", "TGA ARTG 227804: DESVENLAFAXINE AN XR 100 mg extended-release tablet", "desvenlafaxine ARTG 227804"),
      pi("tga-pi-pristiq", "PRISTIQ Australian Product Information", "https://apps.medicines.org.au/files/pfpprist.pdf", "Pristiq desvenlafaxine Australian Product Information", [
        "MDD indication",
        "50 mg recommended dose",
        "extended-release tablets must not be crushed/chewed/divided",
        "paediatric not indicated",
        "blood pressure and serotonin syndrome cautions",
      ]),
      pbsSearch("desvenlafaxine", "desvenlafaxine"),
    ],
    pregnancy: commonPregnancy("Desvenlafaxine"),
  },
  {
    slug: "dosulepin",
    sourceLabel: "DOTHEP/Dosulepin Australian PI/CMI, ARTG 34419/62910, and PBS search",
    sources: [
      artg("dosulepin", "34419", "TGA ARTG 34419: DOTHEP dosulepin 25 mg capsule", "Dothep dosulepin ARTG 34419"),
      pi("tga-pi-dothep", "DOTHEP Australian Product Information", "https://apps.medicines.org.au/files/afpdothe.pdf", "Dothep dosulepin Australian Product Information", [
        "major depression indication",
        "maximum 200 mg/day",
        "contraindications including epilepsy, recent MI, hepatic failure, MAOI use",
        "not for children/adolescents under 18 for depression",
      ]),
      cmi("tga-cmi-dothep", "DOTHEP Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afcdothe", "Dothep dosulepin CMI", [
        "patient-facing contraindications",
        "overdose and storage cautions",
      ]),
      pbsSearch("dosulepin", "dosulepin"),
    ],
  },
  {
    slug: "doxepin",
    sourceLabel: "DEPTRAN Australian PI/CMI, ARTG 308999, and PBS search",
    sources: [
      artg("doxepin", "308999", "TGA ARTG 308999: DEPTRAN doxepin 10 mg capsule", "Deptran doxepin ARTG 308999"),
      pi("tga-pi-deptran", "DEPTRAN Australian Product Information", "https://apps.medicines.org.au/files/afpdeptr.pdf", "Deptran doxepin Australian Product Information", [
        "major depression indication",
        "10/25/50/75 mg formulations",
        "30-300 mg/day dose range",
        "MAOI contraindication",
        "TCA interaction warnings",
      ]),
      pbsSearch("doxepin", "doxepin"),
    ],
    pregnancy: commonPregnancy("Doxepin"),
  },
  {
    slug: "duloxetine",
    sourceLabel: "CYMBALTA Australian PI, ARTG 199254, and PBS search",
    sources: [
      artg("duloxetine", "199254", "TGA ARTG 199254: DULOXETINE SANDOZ duloxetine 60 mg enteric capsule", "Duloxetine Sandoz ARTG 199254"),
      pi("tga-pi-cymbalta", "CYMBALTA Australian Product Information", "https://apps.medicines.org.au/files/lypcymbt.pdf", "Cymbalta duloxetine Australian Product Information", [
        "MDD/GAD/diabetic peripheral neuropathic pain indications",
        "30 mg and 60 mg enteric capsule formulation",
        "hepatic disease and renal impairment precautions",
        "MAOI and narrow-angle glaucoma cautions",
      ]),
      pbsSearch("duloxetine", "duloxetine"),
    ],
    pregnancy: commonPregnancy("Duloxetine"),
  },
  {
    slug: "escitalopram",
    sourceLabel: "LEXAPRO Australian PI/CMI and PBS search",
    sources: [
      artg("escitalopram", "128781", "TGA ARTG 128781: ESIPRAM escitalopram 10 mg tablet", "Esipram escitalopram ARTG 128781"),
      pi("tga-pi-lexapro", "LEXAPRO Australian Product Information", "https://apps.medicines.org.au/files/luplexap.pdf", "Lexapro escitalopram Australian Product Information", [
        "MDD/social anxiety/GAD/OCD indications",
        "10 mg starting dose and 20 mg max adult dose",
        "elderly and hepatic dose limits",
        "not for children/adolescents under 18",
        "QT and MAOI precautions",
      ]),
      cmi("tga-cmi-lexapro", "LEXAPRO Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=luclexat&src=Direct&type=cmi", "Lexapro escitalopram CMI", [
        "tablet strengths",
        "patient-facing interaction and pregnancy cautions",
      ]),
      pbsSearch("escitalopram", "escitalopram"),
    ],
    pregnancy: commonPregnancy("Escitalopram"),
    extraEdits: (drug, ids) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL - Concurrent MAOI use, congenital long QT syndrome, baseline clinically significant QT prolongation, or unreviewed combination with other QT-prolonging medicines.",
        "Replaces an isolated QTc number with source-consistent QT-risk wording while preserving MAOI contraindication.",
        [ids["tga-pi-lexapro"]],
        "clinical",
        "tga-pi",
        {
          factors: ["qtc"],
          action: "contraindication",
          severity: "danger",
          match: { qtc: { gte: 500 } },
          note: "Escitalopram source review supports avoiding clinically significant QT prolongation risk and QT-prolonging combinations.",
        },
      ),
    ],
  },
  {
    slug: "fluoxetine",
    sourceLabel: "PROZAC Australian PI/CMI and PBS search",
    sources: [
      artg("fluoxetine", "64564", "TGA ARTG 64564: FLUOXETINE SANDOZ fluoxetine 20 mg capsule", "Fluoxetine Sandoz ARTG 64564"),
      pi("tga-pi-prozac", "PROZAC Australian Product Information", "https://apps.medicines.org.au/files/lypproza.pdf", "Prozac fluoxetine Australian Product Information", [
        "MDD/OCD/PMDD indications",
        "20 mg capsule formulation",
        "long half-life and washout implications",
        "MAOI/pimozide contraindications",
        "CYP2D6 and serotonin syndrome cautions",
      ]),
      cmi("tga-cmi-zactin", "ZACTIN Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afczactc&src=Direct&type=cmi", "Zactin fluoxetine CMI", [
        "patient-facing fluoxetine safety information",
      ]),
      pbsSearch("fluoxetine", "fluoxetine"),
    ],
    pregnancy: commonPregnancy("Fluoxetine"),
  },
  {
    slug: "fluvoxamine",
    sourceLabel: "LUVOX Australian CMI and PBS search",
    sources: [
      artg("fluvoxamine", "57633", "TGA ARTG 57633: LUVOX fluvoxamine maleate 100 mg tablet", "Luvox fluvoxamine ARTG 57633"),
      cmi("tga-cmi-luvox", "LUVOX Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=gocluvox&label=Luvox&src=Direct&type=cmi", "Luvox fluvoxamine Consumer Medicine Information", [
        "adult depression indication",
        "not recommended for depression in children/adolescents",
        "interaction warnings",
      ]),
      pbsSearch("fluvoxamine", "fluvoxamine"),
    ],
    pregnancy: commonPregnancy("Fluvoxamine"),
    extraEdits: (drug, ids) => [
      rowEdit(
        drug,
        "contra",
        "Absolute",
        "CRITICAL - Concurrent use of MAOIs, tizanidine, agomelatine, or other contraindicated serotonergic/interacting medicines. Avoid concurrent clozapine unless under specialist monitoring.",
        "Removes duplicated tizanidine text while preserving the source-backed interaction warning.",
        [ids["tga-cmi-luvox"]],
        "clinical",
        "tga-cmi",
      ),
    ],
  },
  {
    slug: "imipramine",
    sourceLabel: "TOFRANIL Australian PI/CMI, ARTG 11064/60673, and PBS search",
    sources: [
      artg("imipramine", "11064", "TGA ARTG 11064: TOFRANIL imipramine 10 mg tablet", "Tofranil imipramine ARTG 11064"),
      pi("tga-pi-tofranil", "TOFRANIL Australian Product Information", "https://apps.medicines.org.au/files/ghpimipr.pdf", "Tofranil imipramine Australian Product Information", [
        "major depression and nocturnal enuresis indications",
        "TCA dosing principles",
        "MAOI contraindication",
        "children/adolescents safety cautions",
      ]),
      pbsSearch("imipramine", "imipramine"),
    ],
  },
  {
    slug: "mirtazapine",
    sourceLabel: "AXIT Australian PI/CMI and PBS search",
    sources: [
      artg("mirtazapine", "117165", "TGA ARTG 117165: MIRTAZAPINE SANDOZ 15 mg tablet", "Mirtazapine Sandoz ARTG 117165"),
      pi("tga-pi-axit", "AXIT Australian Product Information", "https://apps.medicines.org.au/files/afpaxit_.pdf", "Axit mirtazapine Australian Product Information", [
        "major depression and relapse prevention indication",
        "15-45 mg usual effective dose range",
        "20-40 hour half-life",
        "renal/hepatic clearance caution",
        "withdrawal taper advice",
      ]),
      cmi("tga-cmi-axit", "AXIT Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afcaxit_&src=Updated+products&type=cmi", "Axit mirtazapine CMI", [
        "patient-facing pregnancy and breastfeeding cautions",
      ]),
      pbsSearch("mirtazapine", "mirtazapine"),
    ],
    pregnancy: {
      proposedText: "CAUTION - Pregnancy category B3. Use in pregnancy or lactation only after benefit-risk review; do not conflate pregnancy advice with the separate low sexual-dysfunction profile.",
      note: "Mirtazapine pregnancy/lactation is a benefit-risk caution; source review does not support treating the current pregnancy row as an automatic absolute contraindication.",
    },
  },
  {
    slug: "moclobemide",
    sourceLabel: "AURORIX Australian PI/CMI, ARTG 9987/51626, and PBS search",
    sources: [
      artg("moclobemide", "9987", "TGA ARTG 9987: AURORIX moclobemide 150 mg tablet", "Aurorix moclobemide ARTG 9987"),
      pi("tga-pi-aurorix", "AURORIX Australian Product Information", "https://apps.medicines.org.au/files/gopauror.pdf", "Aurorix moclobemide Australian Product Information", [
        "major depression indication",
        "300-600 mg/day dosing after meals",
        "contraindicated interacting serotonergic/opioid medicines",
        "renal/hepatic dosing cautions",
        "under-18 not established",
      ]),
      pbsSearch("moclobemide", "moclobemide"),
    ],
    pregnancy: commonPregnancy("Moclobemide"),
  },
  {
    slug: "nortriptyline",
    sourceLabel: "ALLEGRON Australian Medicine Finder PI/CMI and PBS search",
    sources: [
      artg("nortriptyline", "14619", "TGA ARTG 14619: ALLEGRON nortriptyline 10 mg tablet", "Allegron nortriptyline ARTG 14619"),
      medicineFinderPi("tga-pi-allegron", "ALLEGRON Australian Medicine Finder PI/CMI", "https://www.safetyandquality.gov.au/medicine-finder/allegron-tablets", "Allegron nortriptyline Australian Product Information", [
        "major depression indication",
        "10 mg and 25 mg tablets",
        "lower dosing in elderly/adolescents",
        "MAOI contraindication",
      ]),
      pbsSearch("nortriptyline", "nortriptyline"),
    ],
    pregnancy: commonPregnancy("Nortriptyline"),
  },
  {
    slug: "paroxetine",
    sourceLabel: "Paroxetine Australian CMI/PI search and PBS search",
    sources: [
      artg("paroxetine", "227120", "TGA ARTG 227120: PAXTINE paroxetine 20 mg tablet", "Paxtine paroxetine ARTG 227120"),
      cmi("tga-cmi-paxtine", "PAXTINE Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=afcpaxti&src=Direct&type=cmi", "Paxtine paroxetine CMI", [
        "patient-facing paroxetine pregnancy and breastfeeding cautions",
        "MAOI and interacting medicines warnings",
      ]),
      pbsSearch("paroxetine", "paroxetine"),
    ],
    pregnancy: {
      note: "Paroxetine has higher pregnancy concern than many SSRIs and should trigger avoid/specialist review rather than routine caution.",
      action: "contraindication",
      severity: "danger",
    },
  },
  {
    slug: "phenelzine",
    sourceLabel: "NARDIL phenelzine ARTG/PI/CMI, TGA historical discontinuation notice, Healthdirect, and PBS search",
    sources: [
      artg("phenelzine", "462329", "TGA ARTG 462329: NARDIL phenelzine 15 mg tablet bottle", "Nardil phenelzine ARTG 462329"),
      medicineFinderPi(
        "medicine-finder-nardil-pi",
        "NARDIL Australian Medicine Finder PI/CMI",
        "https://www.safetyandquality.gov.au/medicine-finder/nardil-phenelzine-tablets",
        "Nardil phenelzine Australian Product Information",
        [
          "MAOI antidepressant indication and dosing",
          "hypertensive crisis and tyramine restriction warnings",
          "serotonergic and sympathomimetic interaction contraindications",
          "washout requirements",
        ],
      ),
      {
        shortName: "tga-safety-nardil-discontinuation",
        sourceType: "tga-safety-alert",
        title: "TGA: Discontinuation of Nardil phenelzine",
        url: "https://www.tga.gov.au/sites/default/files/phenelzine-nardil-discontinuation.pdf",
        lookupTerm: "TGA Nardil phenelzine discontinuation Australia",
        supports: ["Australian availability/source-gap context", "Nardil supply discontinuation context"],
      },
      {
        shortName: "healthdirect-nardil",
        sourceType: "australian-guideline",
        title: "Healthdirect: Nardil phenelzine medicine record",
        url: "https://www.healthdirect.gov.au/medicines/brand/amt%2C3801011000036100/nardil",
        lookupTerm: "Healthdirect Nardil phenelzine",
        supports: ["Australian medicine identity and patient-facing source pointer"],
      },
      pbsSearch("phenelzine", "phenelzine", "pbs-not-listed-checked"),
    ],
  },
  {
    slug: "reboxetine",
    sourceLabel: "EDRONAX Australian PI/CMI, ARTG 521130, and PBS search",
    sources: [
      artg("reboxetine", "521130", "TGA ARTG 521130: EDRONAX reboxetine 4 mg tablet", "Edronax reboxetine ARTG 521130"),
      pi("tga-pi-edronax", "EDRONAX Australian Product Information", "https://apps.medicines.org.au/files/pfpedrot.pdf", "Edronax reboxetine Australian Product Information", [
        "major depression indication and relapse prevention",
        "adult 4 mg twice daily with max 10 mg/day",
        "elderly 2 mg twice daily with max 6 mg/day",
        "glaucoma contraindication",
        "renal/hepatic cautions",
      ]),
      pbsSearch("reboxetine", "reboxetine", "pbs-not-listed-checked"),
    ],
    pregnancy: commonPregnancy("Reboxetine"),
  },
  {
    slug: "sertraline",
    sourceLabel: "ZOLOFT Australian PI/CMI and PBS search",
    sources: [
      artg("sertraline", "321601", "TGA ARTG 321601: ZOLOFT sertraline 50 mg tablet", "Zoloft sertraline ARTG 321601"),
      pi("tga-pi-zoloft", "ZOLOFT Australian Product Information", "https://apps.medicines.org.au/files/gopzolof.pdf", "Zoloft sertraline Australian Product Information", [
        "adult MDD/OCD/panic/social anxiety/PMDD indications",
        "paediatric OCD indication from age 6 years",
        "50-200 mg/day dosing",
        "MAOI contraindication",
        "SIADH and bleeding cautions",
      ]),
      cmi("tga-cmi-zoloft", "ZOLOFT Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=goczolof&src=New+products&type=cmi", "Zoloft sertraline CMI", [
        "patient-facing pregnancy/lactation and interaction cautions",
      ]),
      pbsSearch("sertraline", "sertraline"),
    ],
    pregnancy: {
      proposedText: "CAUTION - Pregnancy category C. Often selected when an SSRI is needed in pregnancy or lactation, but still requires individual benefit-risk review and neonatal/perinatal counselling.",
      note: "Sertraline is commonly used in perinatal practice, but the source-reviewed row should remain a caution rather than SAFE or an absolute contraindication.",
      factors: ["pregnancy", "lactation"],
    },
  },
  {
    slug: "tranylcypromine",
    sourceLabel: "PARNATE Australian Medicine Finder PI/CMI, ARTG 174086, and PBS search",
    sources: [
      artg("tranylcypromine", "174086", "TGA ARTG 174086: PARNATE tranylcypromine 10 mg tablet", "Parnate tranylcypromine ARTG 174086"),
      medicineFinderPi("tga-pi-parnate", "PARNATE Australian Medicine Finder PI/CMI", "https://www.safetyandquality.gov.au/medicine-finder/parnate-tablets", "Parnate tranylcypromine Australian Product Information", [
        "treatment-resistant depressive illness indication",
        "10 mg tablets",
        "maximum 30 mg/day in current Australian Medicine Finder text",
        "under-18 not indicated",
        "MAOI diet and drug interaction cautions",
      ]),
      pbsSearch("tranylcypromine", "tranylcypromine"),
    ],
    extraEdits: (drug, ids) => [
      rowEdit(
        drug,
        "summary",
        "Maximum Dose",
        "Max **30 mg/day** in the current Australian Parnate source; any higher specialist dosing should be explicitly source-checked before display.",
        "Corrects the previous 60 mg/day maximum against the current public Australian Medicine Finder source.",
        [ids["tga-pi-parnate"]],
        "clinical",
        "tga-pi",
      ),
      rowEdit(
        drug,
        "dose",
        "Treatment Resistant Depression",
        "Start **PO** 10 mg morning and 10 mg afternoon. If no satisfactory response after two weeks, add 10 mg at midday; doses above 30 mg/day are not supported by the checked Australian source.",
        "Aligns dose wording with current public Australian Parnate source.",
        [ids["tga-pi-parnate"]],
        "clinical",
        "tga-pi",
      ),
    ],
  },
  {
    slug: "venlafaxine-xr",
    sourceLabel: "EFEXOR-XR Australian PI/CMI and PBS search",
    sources: [
      artg("venlafaxine-xr", "285342", "TGA ARTG 285342: VENLAFAXINE APPL XR 75 mg modified-release capsule", "Venlafaxine XR ARTG 285342"),
      pi("tga-pi-efexor-xr", "EFEXOR-XR Australian Product Information", "https://apps.medicines.org.au/files/gopefexc.pdf", "Efexor-XR venlafaxine Australian Product Information", [
        "MDD/GAD/social anxiety/panic indications",
        "37.5/75/150 mg XR capsule formulation",
        "75-225 mg/day dosing",
        "capsules must not be divided/crushed/chewed/dissolved",
        "MAOI washout and blood pressure cautions",
      ]),
      cmi("tga-cmi-efexor-xr", "EFEXOR-XR Consumer Medicine Information", "https://apps.medicines.org.au/mob/item.cfm?handle=gocefexc&src=Direct&type=cmi", "Efexor-XR venlafaxine CMI", [
        "ghost spheroids in stool counselling",
        "MAOI washout after stopping venlafaxine",
      ]),
      pbsSearch("venlafaxine-xr", "venlafaxine"),
    ],
    pregnancy: {
      note: "Venlafaxine pregnancy row should trigger benefit-risk and neonatal adaptation counselling; it should not trigger a paediatric contraindication simply because neonatal symptoms are mentioned.",
    },
  },
  {
    slug: "vortioxetine",
    sourceLabel: "BRINTELLIX Australian PI/CMI, ARTG 203970, and PBS search",
    sources: [
      artg("vortioxetine", "203970", "TGA ARTG 203970: BRINTELLIX vortioxetine 20 mg tablet", "Brintellix vortioxetine ARTG 203970"),
      pi("tga-pi-brintellix", "BRINTELLIX Australian Product Information", "https://apps.medicines.org.au/files/lupbrint.pdf", "Brintellix vortioxetine Australian Product Information", [
        "adult MDD indication and relapse prevention",
        "5/10/15/20 mg tablet strengths",
        "10 mg starting dose and 20 mg maximum",
        "elderly dose caution",
        "CYP2D6 interaction cautions",
      ]),
      pbsSearch("vortioxetine", "vortioxetine"),
    ],
    pregnancy: commonPregnancy("Vortioxetine"),
  },
];

export const ANTIDEPRESSANT_APPRAISERS = Object.fromEntries(
  antidepressants.map((config) => [config.slug, makeAppraiser(config)]),
) satisfies Record<string, (drug: DrugRecord, checkedAt: string) => TrialEvidence>;
