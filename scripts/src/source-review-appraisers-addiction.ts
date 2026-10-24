import type { ProposedSnapshotEdit, SourceEvidence } from "./source-review-policy.js";
import type { DrugRecord, TrialEvidence } from "./source-review-appraiser-types.js";
import {
  appraiserSourceCachePath,
  appraiserSourceId,
  quickEdit,
  rowEdit,
  sourceReviewEdit,
  statEdit,
  upsertRowEdit,
} from "./source-review-appraiser-helpers.js";
import {
  acamprosateEvidence,
  bupropionEvidence,
  methadoneEvidence,
  naltrexoneEvidence,
  vareniclineEvidence,
} from "./source-review-appraisers-addiction-core.js";

export {
  acamprosateEvidence,
  bupropionEvidence,
  methadoneEvidence,
  naltrexoneEvidence,
  vareniclineEvidence,
};

function keepEdits(edits: Array<ProposedSnapshotEdit | null>): ProposedSnapshotEdit[] {
  return edits.filter((edit): edit is ProposedSnapshotEdit => Boolean(edit));
}

function source(slug: string, shortName: string, checkedAt: string, sourceType: SourceEvidence["sourceType"], title: string, url: string, lookupTerm: string, supports: string[], limitations: string[] = []): SourceEvidence {
  return {
    sourceId: appraiserSourceId(slug, shortName, checkedAt),
    drugSlug: slug,
    sourceType,
    title,
    url,
    cachePath: appraiserSourceCachePath(slug),
    checkedAt,
    lookupTerm,
    supports: [`slug:${slug}`, "reviewed-full-entry", ...supports],
    limitations: [...limitations, "Human clinical review remains required before real-world prescribing reliance."],
  };
}

function nrtPregnancyPatient(note: string): NonNullable<ProposedSnapshotEdit["proposedPatient"]> {
  return {
    factors: ["pregnancy", "lactation"],
    action: "caution",
    severity: "caution",
    note,
  };
}

function nrtAbsoluteText(product: string): string {
  return `CONTRAINDICATED - Do not use ${product} in non-tobacco users, children under 12 years, or patients with hypersensitivity to nicotine or product components. Use medical review for pregnancy/lactation, unstable cardiovascular disease, diabetes, active GI disease, severe renal/hepatic impairment, uncontrolled hyperthyroidism, phaeochromocytoma, or seizure history.`;
}

export function buprenorphineNaloxoneEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    artg: appraiserSourceId("buprenorphine-naloxone", "tga-artg-211117", checkedAt),
    pi: appraiserSourceId("buprenorphine-naloxone", "tga-pi-suboxone", checkedAt),
    pbs: appraiserSourceId("buprenorphine-naloxone", "pbs-search-suboxone", checkedAt),
  };
  const sources = [
    source("buprenorphine-naloxone", "tga-artg-211117", checkedAt, "tga-artg", "TGA ARTG 211117: SUBOXONE buprenorphine/naloxone sublingual film", "https://www.tga.gov.au/resources/artg/211117", "Suboxone buprenorphine naloxone ARTG 211117", [
      "Australian ARTG entry",
      "product identity",
      "PI/CMI links available",
    ]),
    source("buprenorphine-naloxone", "tga-pi-suboxone", checkedAt, "tga-pi", "SUBOXONE FILM Australian Product Information", "https://apps.medicines.org.au/files/irpsubsf.pdf", "Suboxone Film Australian Product Information buprenorphine naloxone", [
      "opioid-dependence indication",
      "sublingual and buccal administration",
      "film should not be swallowed whole or split",
      "usual maintenance 8-24 mg/day and maximum 32 mg/day buprenorphine",
      "severe hepatic impairment contraindication",
      "moderate hepatic impairment caution",
      "severe renal impairment caution",
      "pregnancy category C and lactation caution",
      "respiratory depression and CNS depressant warnings",
      "liver function monitoring before and during treatment",
    ]),
    source("buprenorphine-naloxone", "pbs-search-suboxone", checkedAt, "pbs", "PBS search: SUBOXONE Film", "https://www.pbs.gov.au/pbs/search?term=suboxone", "PBS Suboxone Film buprenorphine naloxone", [
      "pbs-item",
      "S100 HSD Community Access",
      "buprenorphine 2 mg + naloxone 500 microgram sublingual film",
      "buprenorphine 8 mg + naloxone 2 mg sublingual film",
    ], ["PBS search confirms listed strengths and S100 HSD schedule; check current item/restriction details before prescribing."]),
  ];

  const edits = keepEdits([
    quickEdit(drug, "Route / Formulation", "Sublingual/buccal films (2/0.5 mg and 8/2 mg supplied in Australia). Do not swallow whole, cut, chew, or split films; allow complete dissolution.", "Aligns formulation and administration with Suboxone PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Usual Dose & Max", "Induct only when objective opioid withdrawal is present: at least 6 hours after a short-acting opioid (Day 1 usually 4-8 mg, target 8-12 mg) or at least 24 hours after methadone. Maintenance commonly 8-24 mg/day; max 32 mg/day buprenorphine (WA standard CPOP authorisation is up to 24 mg/day).", "Replaces rigid COWS-only wording with PI-consistent induction and maintenance framing.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated in severe respiratory insufficiency, severe hepatic impairment, and hypersensitivity. Moderate hepatic impairment may be inappropriate and needs cautious specialist review. Use caution in severe renal impairment, pregnancy, lactation, and with CNS depressants.", "Adds PI hepatic/renal/pregnancy/lactation safety distinctions.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "CNS depressants including benzodiazepines, alcohol, gabapentinoids and other opioids increase sedation, respiratory depression, coma and death risk. Full opioid agonist analgesia may be blunted but can still cause toxicity; manage acute pain with specialist input.", "Replaces unsafe 'opioids will fail' wording with PI-consistent interaction risk.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Monitor induction response, sedation/respiratory status, precipitated withdrawal, LFTs before and during treatment, hepatic status, renal impairment, dental health, and interacting CNS depressants.", "Adds PI liver monitoring and removes a single-score-only monitoring rule.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Buprenorphine/naloxone soluble film for opioid-dependence treatment within medical, social and psychological care. Buprenorphine provides partial mu-agonist activity; naloxone is included to reduce injection misuse.", "Aligns overview with PI indication and avoids promotional wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Start only when withdrawal is established enough to reduce precipitated-withdrawal risk. Severe hepatic impairment is contraindicated; moderate hepatic impairment requires caution because naloxone exposure rises disproportionately.", "Adds the PI hepatic safety issue and removes stigmatising wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Bottom Line", "Useful OAT option with lower overdose risk than full agonists, but induction timing, hepatic function, CNS depressants, dental effects, and acute-pain planning need active management.", "Keeps the practical role while adding decision-changing monitoring domains.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Opioid Use Disorder (Induction)", "**SL** first dose only when objective, clear withdrawal is present (use the sublingual site during induction). Heroin or other short-acting opioids: at least 6 hours after last use; mild withdrawal (COWS 5-12) can be acceptable with clinical assessment; 4-8 mg on Day 1 with a possible extra 4 mg (Day 1 target 8-12 mg, maximum 12 mg). Methadone: reduce to the lowest tolerated dose, wait at least 24 hours after the last dose, then 2 mg when moderate withdrawal is apparent (COWS ≥ 13), with further doses by withdrawal severity (Day 1 target 8-16 mg). Lower Day 1 doses (2-4 mg) suit low or uncertain tolerance or high-risk polydrug use. Monitor closely during transfer because buprenorphine can precipitate withdrawal if started too soon.", "Aligns induction warning with PI without encoding a single local COWS cutoff as universal.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Maintenance", "**SL/buccal** usual maintenance is commonly 8-24 mg/day buprenorphine; maximum is 32 mg/day. Do not substitute film strengths without prescriber approval because exposures can differ.", "Adds PI maximum, route, and strength-switching caution.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Oral Routes", "Soluble films for sublingual or buccal administration. Supplied strengths include 2/0.5 mg and 8/2 mg in Australia; films are not designed to be split or swallowed whole.", "Corrects formulation details from the PI.", [ids.pi], "regulatory", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "S8. PBS search confirms Suboxone Film listings under the Section 100 Opioid Dependence Treatment Program (ODTP) for 2/0.5 mg and 8/2 mg films (transitioned from legacy S100 HSD Community Access post-July 2023); confirm current jurisdictional OAT authority and PBS restriction details before prescribing.", "Replaces vague restricted wording with source-backed PBS/access framing.", [ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL - Contraindicated in severe respiratory insufficiency, severe hepatic impairment, and hypersensitivity to buprenorphine, naloxone, or excipients.", "Updates formal contraindications from the PI.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "contraindication",
      severity: "danger",
      match: { hepatic: ["severe"] },
      note: "Suboxone PI contraindicates use in severe hepatic impairment.",
    }),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Pregnancy category C. Use in pregnancy or lactation only after specialist benefit-risk review; avoid treating pregnancy as an absolute contraindication from the current sources.", "Corrects patient-context severity from contraindication to caution.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "caution",
      severity: "caution",
      note: "Pregnancy category C and lactation require benefit-risk review; not recorded here as an absolute contraindication.",
    }),
    upsertRowEdit(drug, "contra", "Renal", "CAUTION - No renal dose change is generally required, but use caution in severe renal impairment because metabolites can accumulate.", {
      factors: ["renal"],
      action: "caution",
      severity: "caution",
      match: { egfr: { lt: 30 } },
      note: "Suboxone PI advises caution in severe renal impairment.",
    }, "Adds missing renal caution from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacodynamic", "CRITICAL - CNS depressants, alcohol, benzodiazepines, gabapentinoids and other opioids can cause profound sedation, respiratory depression, coma and death. Acute pain may need specialist strategies; do not assume high-dose opioids are safe or ineffective.", "Replaces unsafe acute-pain wording with source-backed respiratory-depression warning.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Laboratory", "MANDATORY - Check LFTs before treatment and during treatment. Use caution with moderate hepatic impairment and avoid severe hepatic impairment; assess renal status when severe impairment is present.", "Adds PI liver monitoring and renal caveat.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic", "renal"],
      action: "monitor",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"], egfr: { lt: 30 } },
      note: "Monitor LFTs and severe renal impairment risk during treatment.",
    }),
    rowEdit(drug, "pearl", "The Naloxone Trick", "Naloxone has low sublingual/buccal bioavailability and is included to reduce injection misuse. Avoid punitive counselling language; explain that injecting or misusing the film can precipitate withdrawal and harm.", "Removes stigmatising wording and keeps the clinically relevant misuse-deterrent message.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "The Ceiling Effect", "Buprenorphine has a ceiling effect for respiratory depression compared with full agonists, but serious or fatal respiratory depression can still occur, especially with CNS depressants or non-tolerant exposure.", "Corrects unsafe overdose reassurance.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Mechanism", "Buprenorphine is a high-affinity partial mu-opioid agonist. Naloxone is included to deter parenteral misuse; the film is intended for sublingual or buccal use only.", "Clarifies mechanism and route from PI.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - SUBOXONE ARTG 211117, Suboxone Film Australian PI, and PBS Suboxone search checked ${checkedAt} for this entry.`, "Adds source-review trail for buprenorphine/naloxone appraiser.", [ids.artg, ids.pi, ids.pbs]),
  ]);
  return { sources, proposedEdits: edits };
}

export function buprenorphineDepotEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    buvidalArtg: appraiserSourceId("buprenorphine-sl-depot", "tga-artg-buvidal-295045", checkedAt),
    buvidalPi: appraiserSourceId("buprenorphine-sl-depot", "tga-pi-buvidal", checkedAt),
    sublocadePi: appraiserSourceId("buprenorphine-sl-depot", "tga-pi-sublocade", checkedAt),
    pbs: appraiserSourceId("buprenorphine-sl-depot", "pbs-search-buvidal-sublocade", checkedAt),
  };
  const sources = [
    source("buprenorphine-sl-depot", "tga-artg-buvidal-295045", checkedAt, "tga-artg", "TGA ARTG 295045: BUVIDAL MONTHLY buprenorphine 64 mg/0.18 mL modified release solution for injection", "https://www.tga.gov.au/resources/artg/295045", "Buvidal Monthly buprenorphine ARTG 295045", [
      "Australian ARTG entry",
      "product identity",
      "PI/CMI links available",
    ]),
    source("buprenorphine-sl-depot", "tga-pi-buvidal", checkedAt, "tga-pi", "BUVIDAL Australian Product Information", "https://apps.medicines.org.au/files/capbuvwm.pdf", "Buvidal buprenorphine modified release injection Australian Product Information", [
      "weekly 8-32 mg and monthly 64-160 mg dosing range",
      "subcutaneous administration by healthcare professional",
      "opioid-dependence indication",
      "pregnancy category C caution",
      "hepatic monitoring and severe hepatic impairment caution",
    ]),
    source("buprenorphine-sl-depot", "tga-pi-sublocade", checkedAt, "tga-pi", "SUBLOCADE Australian Product Information", "https://apps.medicines.org.au/pdf.cfm?drug=Sublocade&handle=irpsublc&src=Updated+Products", "Sublocade buprenorphine Australian Product Information", [
      "maintenance treatment of opioid dependence",
      "verify transmucosal buprenorphine tolerance before first injection",
      "recommended 300 mg monthly for first two months then 100 mg monthly maintenance",
      "300 mg monthly maintenance may be considered if tolerated and response inadequate",
      "baseline LFTs and viral hepatitis documentation recommended",
      "healthcare-professional subcutaneous abdominal injection",
    ]),
    source("buprenorphine-sl-depot", "pbs-search-buvidal-sublocade", checkedAt, "pbs", "PBS search: buprenorphine modified release injection", "https://www.pbs.gov.au/pbs/search?term=buvidal", "PBS Buvidal Sublocade buprenorphine modified release injection", [
      "pbs-item",
      "S100 HSD Community Access",
      "buprenorphine modified release injection strengths",
    ], ["PBS search supports access/formulation discovery; check individual item/restriction pages before prescribing."]),
  ];

  const edits = keepEdits([
    statEdit(drug, "Max Dose", "Buvidal 160 mg/month; Sublocade 300 mg/month", "Corrects depot maximum dose summary for Buvidal and Sublocade.", [ids.buvidalPi, ids.sublocadePi]),
    quickEdit(drug, "Route / Formulation", "Sublingual buprenorphine products for induction/transition; depot products are healthcare-professional SC injections: Buvidal weekly/monthly and Sublocade monthly SC injection (the abdomen, thigh, buttock or back of the upper arm).", "Separates SL and depot formulations more accurately.", [ids.buvidalPi, ids.sublocadePi], "tga-pi"),
    quickEdit(drug, "Usual Dose & Max", "SL induction/transition is individualised. Buvidal: weekly 8-32 mg or monthly 64-160 mg. Sublocade: usually 300 mg monthly for 2 months, then 100 mg monthly; 300 mg monthly may continue if tolerated and response is inadequate.", "Corrects depot dosing limits and avoids applying SL max to depots.", [ids.buvidalPi, ids.sublocadePi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Sublocade and Buvidal Monthly need prior buprenorphine treatment (Sublocade: tolerability confirmed with at least one buprenorphine dose); Buvidal Weekly can start treatment directly, at least 6 hours after the last short-acting opioid with mild-moderate withdrawal (24 hours after methadone, reduced to no more than 30 mg/day). Use caution with respiratory insufficiency, hepatic impairment, pregnancy/lactation, CNS depressants, and high-risk injection-site or diversion concerns.", "Adds PI-supported depot initiation and safety cautions.", [ids.buvidalPi, ids.sublocadePi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Before depot: confirm buprenorphine tolerance/withdrawal stability, baseline LFTs, viral hepatitis status where relevant, sedation/respiratory status, injection-site reactions, pregnancy/lactation status, and CNS depressant use.", "Adds depot-specific monitoring from PI.", [ids.sublocadePi, ids.buvidalPi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Buprenorphine partial mu-opioid agonist for opioid-dependence treatment, available as sublingual products and long-acting SC depot injections. Depot products reduce daily dosing burden but require correct induction and follow-up.", "Replaces overpromotional depot wording with source-backed role.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Maximum Dose", "Depot maximums differ by product: Buvidal monthly dosing can be 64-160 mg; Sublocade monthly dosing is usually 300 mg for two months then 100 mg, with 300 mg monthly maintenance in selected tolerated inadequate-response cases.", "Corrects the current 128 mg/month maximum that incorrectly covers Sublocade and undercounts Buvidal.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Sublocade and Buvidal Monthly should follow buprenorphine induction/tolerance confirmation; Buvidal Weekly is registered for initiation, given at least 6 hours after the last short-acting opioid with objective mild-moderate withdrawal (24 hours after methadone). Giving buprenorphine too soon after full agonists can precipitate withdrawal; depot administration makes rapid dose reversal difficult.", "Adds depot-specific irreversibility/transition risk.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Subcutaneous Depot (Buvidal)", "**SC by healthcare professional** weekly 8-32 mg or monthly 64-160 mg, with dose adjusted to clinical response according to product guidance.", "Corrects Buvidal monthly maximum from 128 mg to 160 mg.", [ids.buvidalPi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Subcutaneous Depot (Sublocade)", "**SC injection by healthcare professional** into the abdomen, thigh, buttock or back of the upper arm. Verify transmucosal buprenorphine tolerance before first injection. Usual regimen is 300 mg monthly for the first two months, then 100 mg monthly; 300 mg monthly maintenance may be used if tolerated and response is inadequate.", "Adds Sublocade induction/tolerance requirement and PI dosing sequence.", [ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Parenteral", "Long-acting SC depot injection only; administer by a healthcare professional. Sublocade is injected into the subcutaneous tissue of the abdomen, thigh, buttock or back of the upper arm and must not be injected IV, IM, or intradermally.", "Adds route-safety wording from Sublocade PI.", [ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "S8. PBS search confirms buprenorphine modified-release injection listings under the Section 100 Opioid Dependence Treatment Program (ODTP) (transitioned from legacy S100 HSD Community Access post-July 2023); confirm product-specific item/restriction and jurisdictional OAT requirements before prescribing.", "Updates PBS/access wording with formal PBS applicability marker.", [ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Pregnancy category C. Use during pregnancy or lactation only after specialist benefit-risk review; do not display pregnancy as SAFE or as an absolute contraindication from these sources.", "Corrects unsafe pregnancy label and patient-context severity.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi", {
      factors: ["pregnancy", "lactation"],
      action: "caution",
      severity: "caution",
      note: "Depot buprenorphine PI sources require benefit-risk review in pregnancy/lactation.",
    }),
    rowEdit(drug, "inter", "Pharmacodynamic", "CRITICAL - CNS depressants and other opioids increase sedation and respiratory-depression risk. Buprenorphine may complicate acute pain management; use specialist multimodal analgesia rather than assuming standard opioids simply fail.", "Replaces unsafe acute-pain wording with source-backed caution.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Laboratory", "MANDATORY - Check baseline liver function and document viral hepatitis status where relevant before depot therapy; monitor hepatic events during treatment, especially with hepatic impairment or hepatotoxic co-medications.", "Adds depot PI baseline LFT/hepatitis recommendation.", [ids.sublocadePi, ids.buvidalPi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "monitor",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "Depot PI recommends baseline liver function assessment and monitoring hepatic events.",
    }),
    rowEdit(drug, "pearl", "The Ceiling Effect", "Buprenorphine has a ceiling effect for respiratory depression compared with full agonists, but serious respiratory depression can still occur, especially in non-tolerant patients or with CNS depressants.", "Removes unsafe overdose reassurance.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "pearl", "The Depot Revolution", "Depot buprenorphine can reduce daily dosing burden and diversion opportunity, but it is not instantly reversible; confirm stability/tolerance and plan follow-up before injection.", "Balances practical benefit with depot-specific risk.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Half-life", "Sublingual buprenorphine has a long terminal half-life; depot products release buprenorphine over weeks to months. Do not use a single half-life number to guide depot switching or washout.", "Clarifies depot pharmacokinetic interpretation.", [ids.buvidalPi, ids.sublocadePi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Buvidal ARTG/PI, Sublocade Australian PI, and PBS buprenorphine modified-release injection search checked ${checkedAt} for this entry.`, "Adds source-review trail for depot buprenorphine appraiser.", [ids.buvidalArtg, ids.buvidalPi, ids.sublocadePi, ids.pbs]),
  ]);
  return { sources, proposedEdits: edits };
}

export function disulfiramEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    artg: appraiserSourceId("disulfiram", "tga-artg-70468", checkedAt),
    pi: appraiserSourceId("disulfiram", "tga-pi-antabuse", checkedAt),
    pbs: appraiserSourceId("disulfiram", "pbs-not-listed-checked", checkedAt),
  };
  const sources = [
    source("disulfiram", "tga-artg-70468", checkedAt, "tga-artg", "TGA ARTG 70468: ANTABUSE disulfiram 200 mg tablet bottle", "https://www.tga.gov.au/resources/artg/70468", "Antabuse disulfiram ARTG 70468", [
      "Australian ARTG entry",
      "product identity",
      "PI/CMI links available",
      "Schedule 4",
    ]),
    source("disulfiram", "tga-pi-antabuse", checkedAt, "tga-pi", "ANTABUSE Australian Product Information", "https://www.safetyandquality.gov.au/medicine-finder/antabuse-effervescent-tablet", "Antabuse disulfiram Australian Product Information", [
      "alcohol-deterrent indication in selected motivated patients with counselling/psychiatry support",
      "initial dose 100 mg daily for 7-14 days then up to 300 mg daily if required",
      "maintenance 200 mg daily for 6 weeks to 6 months with review before longer use",
      "contraindications include severe cardiovascular disease, pregnancy, advanced liver/renal disease, psychosis/psychotic states, suicidal risk, serious organic brain damage, intoxication, metronidazole and paraldehyde",
      "avoid alcohol before, during and for 14 days after treatment; reactions may occur up to three weeks",
      "drug-induced liver injury and fatal cases reported; monitor LFTs before and periodically",
      "phenytoin levels may rise; disulfiram-alcohol reaction may be intensified by amitriptyline or chlorpromazine",
      "pregnancy category B2 but should not be used in pregnancy",
      "active metabolite effect can persist 7-14 days after discontinuation",
    ]),
    source("disulfiram", "pbs-not-listed-checked", checkedAt, "pbs", "PBS search checked: disulfiram", "https://www.pbs.gov.au/pbs/search?term=disulfiram", "PBS disulfiram Antabuse", [
      "pbs-not-listed-checked",
    ], ["No PBS item was identified from the public PBS search on the checked date; recheck before access claims."]),
  ];
  const edits = keepEdits([
    statEdit(drug, "Max Dose", "300 mg/day", "Australian PI states initial dose can escalate if required to a maximum of 300 mg daily.", [ids.pi]),
    quickEdit(drug, "Usual Dose & Max", "Initial: 100 mg daily for 7-14 days, then increase if required to max 300 mg/day. Maintenance is usually 200 mg daily for 6 weeks to 6 months; review before longer-term use.", "Corrects dose and maximum from the Australian PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Indication Doses", "Alcohol-deterrent therapy only for selected motivated abstinent patients in an integrated counselling/psychiatry program. Must abstain from alcohol for at least 24 h before starting and for at least 14 days after stopping; reactions may occur up to 3 weeks.", "Aligns indication and washout wording with PI.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", "Contraindicated in pregnancy, severe myocardial/ischaemic heart disease, uncompensated cardiac failure, previous CVA, hypertension, advanced liver or renal disease, psychosis/psychotic states, suicidal risk, serious organic brain damage, intoxication, metronidazole/paraldehyde use, hypersensitivity, or no informed consent.", "Expands formal contraindications from the PI and preserves consent requirement.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Key Interactions", "Alcohol and alcohol-containing products are contraindicated. Avoid metronidazole and paraldehyde. Phenytoin levels can rise; disulfiram-alcohol reaction intensity may be increased by amitriptyline or chlorpromazine. Warfarin/INR interaction should be checked locally.", "Replaces broad CYP claims with PI-supported interactions.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Monitoring", "Confirm informed consent and alcohol abstinence before first dose. Check LFTs before treatment and periodically; monitor for hepatitis, neuropathy, optic neuritis, mood/psychotic symptoms, and hidden alcohol exposure.", "Updates monitoring to PI-backed domains without fixed unsupported 2-weekly frequency.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Aversive alcohol-deterrent medicine for selected motivated abstinent patients receiving counselling/psychiatric support. It does not reduce craving; it creates risk of a severe reaction if alcohol is consumed.", "Rewrites overview to PI indication and practical role.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Maximum Dose", "Maximum 300 mg/day. Maintenance is usually 200 mg/day for 6 weeks to 6 months, with review before longer-term use.", "Corrects maximum dose and duration from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Use only with informed consent, clear abstinence, and strict counselling about hidden alcohol sources. Alcohol reactions can be severe, unpredictable, and rarely fatal.", "Keeps the key safety focus without excessive wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Alcohol Abstinence", "Initial: 100 mg daily for 7-14 days, then increase if required to max 300 mg/day. Maintenance is usually 200 mg daily for 6 weeks to 6 months; review effectiveness before longer-term continuation.", "Corrects dose, max and duration from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Washout", "MANDATORY - Do not start until the patient has abstained from alcohol for at least 24 hours. Avoid alcohol during treatment and for at least 14 days after stopping; reactions can occur up to 3 weeks after stopping.", "Adds PI warning that reactions may persist beyond 14 days.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "form", "Oral Routes", "Effervescent tablets containing disulfiram 200 mg.", "Corrects formulation wording from the PI.", [ids.pi], "regulatory", "tga-pi"),
    rowEdit(drug, "form", "Prescribing & PBS", "S4 prescription medicine. PBS search did not identify a disulfiram item on the checked date; recheck PBS before making subsidy/access claims.", "Replaces unsupported Authority Required PBS claim.", [ids.artg, ids.pbs], "regulatory", "pbs"),
    rowEdit(drug, "ind", "Primary", "Alcohol-deterrent aid in the overall management of selected chronic alcohol-dependent patients who are motivated to abstain and engaged in counselling/psychiatric support.", "Aligns indication wording with PI without using severity-style prefixing in an indication row.", [ids.pi], "regulatory", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", "CRITICAL - Contraindicated in pregnancy, severe myocardial disease or ischaemic heart disease, uncompensated cardiac failure, previous CVA, hypertension, advanced liver or renal disease, severe personality disorder, suicidal risk, psychosis/psychotic states, serious organic brain damage, intoxication, metronidazole/paraldehyde use, hypersensitivity, or lack of informed consent.", "Updates formal contraindications from PI.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy", "hepatic", "renal"],
      action: "contraindication",
      severity: "danger",
      match: { hepatic: ["severe"], egfr: { lt: 30 } },
      note: "PI contraindicates pregnancy and advanced liver/renal disease; severe hepatic/renal patient matches should prompt avoidance.",
    }),
    rowEdit(drug, "contra", "Pregnancy", "CONTRAINDICATED - Pregnancy category B2, but the PI states Antabuse should not be used in pregnancy.", "Corrects pregnancy row from caution-only to PI contraindication language.", [ids.pi], "clinical", "tga-pi", {
      factors: ["pregnancy"],
      action: "contraindication",
      severity: "danger",
      note: "Antabuse PI says it should not be used in pregnancy.",
    }),
    rowEdit(drug, "inter", "Pharmacokinetic", "HIGH - Alcohol and alcohol-containing preparations are contraindicated. Avoid metronidazole and paraldehyde. Monitor phenytoin levels if used together; disulfiram-alcohol reaction intensity may be increased by amitriptyline or chlorpromazine.", "Uses PI-supported interaction wording and removes unsupported CYP-only framing.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "mon", "Laboratory", "MANDATORY - Check LFTs before treatment and periodically thereafter; fatal drug-induced liver injury has been reported. Also monitor blood count/biochemistry where prolonged therapy is used.", "Replaces unsupported fixed 2-weekly schedule with PI monitoring requirement.", [ids.pi], "clinical", "tga-pi", {
      factors: ["hepatic"],
      action: "monitor",
      severity: "caution",
      match: { hepatic: ["mild", "moderate", "severe"] },
      note: "PI requires baseline and periodic liver monitoring; advanced liver disease is contraindicated.",
    }),
    rowEdit(drug, "pearl", "The Fear Factor", "Disulfiram does not reduce craving. It works best when the patient is motivated, abstinent, fully informed, and supported by supervised administration or a structured treatment program.", "Keeps practical point while removing coercive language.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Half-life", "The active metabolite effect on aldehyde dehydrogenase can persist for 7-14 days after stopping; alcohol reactions may occur for up to 3 weeks.", "Aligns duration explanation with PI pharmacology.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - ANTABUSE ARTG 70468, Antabuse Australian PI, and PBS disulfiram search checked ${checkedAt} for this entry.`, "Adds source-review trail for disulfiram appraiser.", [ids.artg, ids.pi, ids.pbs]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotineGumEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = { pi: appraiserSourceId("nicotine-gum", "tga-pi-nicorette", checkedAt) };
  const sources = [
    source("nicotine-gum", "tga-pi-nicorette", checkedAt, "tga-pi", "NICORETTE Chewing Gum Australian Product Information", "https://apps.medicines.org.au/files/pcpnicgu.pdf", "Nicorette gum Australian Product Information nicotine", [
      "tobacco dependence indication",
      "2 mg and 4 mg gum strengths",
      "maximum 20 pieces/day for 2 mg and 10 pieces/day for 4 mg",
      "chew-and-park technique",
      "acidic beverages reduce buccal absorption",
      "contraindications and cautions",
      "pregnancy and lactation cautions",
    ]),
  ];
  const pregnancyPatient = nrtPregnancyPatient("NRT in pregnancy/lactation requires individual risk-benefit review; intermittent forms can reduce infant exposure timing compared with continuous dosing.");
  const edits = keepEdits([
    statEdit(drug, "Max Dose", "2 mg: max 20 pieces/day; 4 mg: max 10 pieces/day", "Corrects gum maximum piece counts from the Australian PI.", [ids.pi]),
    quickEdit(drug, "Usual Dose & Max", "Use 2 mg or 4 mg gum when cravings occur. Most smokers use 8-12 pieces/day of 2 mg or 4-6 pieces/day of 4 mg. Max 20 pieces/day of 2 mg or 10 pieces/day of 4 mg.", "Corrects strength-specific maximum dosing and keeps practical use wording.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", nrtAbsoluteText("nicotine gum"), "Replaces unsupported 'none' wording with PI contraindications and high-yield cautions.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Maximum Dose", "Max 20 pieces/day of 2 mg gum or 10 pieces/day of 4 mg gum.", "Corrects strength-specific maximum gum dosing.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Acute Cravings (> 20 cigs/day)", "**Buccal** 4 mg gum when cravings occur. Chew slowly until taste/tingle, then park between cheek and gum; repeat for about 30 minutes. Max 10 pieces/day.", "Corrects 4 mg maximum and preserves PI technique.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Acute Cravings (< 20 cigs/day)", "**Buccal** 2 mg gum when cravings occur. Chew-and-park for about 30 minutes. Max 20 pieces/day.", "Corrects 2 mg maximum and preserves PI technique.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", nrtAbsoluteText("nicotine gum"), "Adds formal PI contraindications and removes unsupported 'always safer' absolute wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Use during pregnancy or lactation only after risk-benefit review. Intermittent NRT may help reduce nicotine exposure timing compared with continuous forms, but smoking cessation support remains first-line.", "Reframes pregnancy/lactation as caution rather than contraindication.", [ids.pi], "clinical", "tga-pi", pregnancyPatient),
    rowEdit(drug, "inter", "Pharmacokinetic", "CAUTION - Acidic drinks such as coffee, juice and soft drinks reduce buccal nicotine absorption; avoid them for 15 minutes before and during gum use. Smoking cessation can also increase levels of some CYP1A2 substrates such as clozapine or olanzapine.", "Keeps the absorption interaction but removes overstated 'zero absorption' wording and adds cessation-related CYP1A2 context.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Nicorette Chewing Gum Australian PI checked ${checkedAt} for indication, dosing limits, contraindications, pregnancy/lactation cautions, technique, acidic-drink interaction, and source-reviewed NRT safety wording.`, "Adds source-review trail for gum appraiser.", [ids.pi]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotineLozengeEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = { pi: appraiserSourceId("nicotine-lozenge", "tga-pi-nicorette", checkedAt) };
  const sources = [
    source("nicotine-lozenge", "tga-pi-nicorette", checkedAt, "tga-pi", "NICORETTE Lozenge Australian Product Information", "https://medsinfo.com.au/api/documents/Nicorette_Lozenge_PI?format=pdf", "Nicorette lozenge Australian Product Information nicotine", [
      "tobacco dependence indication",
      "2 mg and 4 mg lozenge strengths",
      "maximum 15 lozenges/day",
      "dissolve without chewing or swallowing",
      "acidic drinks reduce absorption",
      "contraindications and cautions",
      "combination with 16-hour patch using 2 mg lozenge",
    ]),
  ];
  const pregnancyPatient = nrtPregnancyPatient("NRT in pregnancy/lactation requires individual risk-benefit review; avoid treating pregnancy as an absolute contraindication.");
  const edits = keepEdits([
    statEdit(drug, "Max Dose", "15 lozenges/day", "Corrects PI maximum daily lozenge count.", [ids.pi]),
    quickEdit(drug, "Usual Dose & Max", "**Buccal** 2 mg or 4 mg lozenge when cravings occur. Use 4 mg if first cigarette is within 30 minutes of waking or >20 cigarettes/day. Max 15 lozenges/day.", "Aligns dose selection and maximum with PI wording.", [ids.pi], "tga-pi"),
    quickEdit(drug, "Avoid / Cautions", nrtAbsoluteText("nicotine lozenges"), "Replaces unsupported 'none' wording with PI contraindications and cautions.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Maximum Dose", "Max 15 lozenges/day.", "Corrects lozenge maximum dose.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Acute Cravings (> 20 cigs/day or 1st cig within 30 mins of waking)", "**Buccal** 4 mg lozenge when cravings occur. Allow to dissolve slowly; do not chew or swallow. Max 15 lozenges/day.", "Aligns high-dependence dose and technique with PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "dose", "Acute Cravings (< 20 cigs/day)", "**Buccal** 2 mg lozenge when cravings occur. Allow to dissolve slowly; do not chew or swallow. Max 15 lozenges/day.", "Corrects low-dependence maximum dose.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", nrtAbsoluteText("nicotine lozenges"), "Adds PI contraindications and removes unsupported absolute safety wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Use during pregnancy or lactation only after risk-benefit review. Prefer behavioural support first; if NRT is used, keep exposure as low as clinically effective.", "Reframes pregnancy/lactation as caution rather than contraindication.", [ids.pi], "clinical", "tga-pi", pregnancyPatient),
    rowEdit(drug, "inter", "Pharmacokinetic", "CAUTION - Do not eat or drink while the lozenge is in the mouth. Acidic drinks such as coffee, juice and soft drinks can reduce buccal nicotine absorption; avoid them for about 15 minutes before use.", "Preserves source-backed absorption interaction without overstating it.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Nicorette Lozenge Australian PI checked ${checkedAt} for indication, dose selection, max dose, administration technique, contraindications, cautions, and acidic-drink interaction.`, "Adds source-review trail for lozenge appraiser.", [ids.pi]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotineMouthSprayEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = { pi: appraiserSourceId("nicotine-mouth-spray", "tga-pi-nicorette-quickmist", checkedAt) };
  const sources = [
    source("nicotine-mouth-spray", "tga-pi-nicorette-quickmist", checkedAt, "tga-pi", "NICORETTE QuickMist Australian Product Information", "https://apps.medicines.org.au/files/pcpnicqm.pdf", "Nicorette QuickMist Australian Product Information nicotine mouth spray", [
      "tobacco and nicotine vaping dependence indication",
      "1 mg per spray",
      "maximum 2 sprays per episode and 64 sprays/day",
      "avoid inhaling while spraying",
      "do not eat or drink during administration",
      "children under 12 contraindication",
      "contraindications and cautions",
    ]),
  ];
  const pregnancyPatient = nrtPregnancyPatient("NRT in pregnancy/lactation requires individual risk-benefit review; intermittent forms may be preferable when pharmacotherapy is needed.");
  const edits = keepEdits([
    quickEdit(drug, "Avoid / Cautions", nrtAbsoluteText("nicotine mouth spray"), "Replaces vague 'safe intermittent option' wording with PI contraindications and cautions.", [ids.pi], "tga-pi"),
    rowEdit(drug, "summary", "Overview", "Fast-acting oral nicotine spray for tobacco and nicotine-vaping dependence. It relieves withdrawal/craving when sprayed into the mouth, not inhaled.", "Updates indication to include PI nicotine-vaping dependence and clarifies route.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "summary", "Clinical Focus", "Spray into the open mouth while avoiding the lips; do not inhale while spraying and do not swallow for a few seconds. Avoid eating or drinking during administration.", "Replaces throat-focused wording with PI administration instructions.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Absolute", nrtAbsoluteText("nicotine mouth spray"), "Adds PI contraindications and removes unsupported 'none' wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Use during pregnancy or lactation only after risk-benefit review. If NRT is needed, intermittent products may help reduce continuous nicotine exposure.", "Reframes pregnancy/lactation as caution rather than false safety certainty.", [ids.pi], "clinical", "tga-pi", pregnancyPatient),
    rowEdit(drug, "mon", "Bedside", "MANDATORY - Teach priming and mouth-spray technique: point near the open mouth, press the dispenser, avoid the lips, do not inhale while spraying, and avoid swallowing for a few seconds.", "Aligns monitoring/education with PI administration instructions.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Nicorette QuickMist Australian PI checked ${checkedAt} for tobacco/vaping cessation indication, dosing limits, administration technique, contraindications, and NRT cautions.`, "Adds source-review trail for mouth spray appraiser.", [ids.pi]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotineInhalatorEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = { pi: appraiserSourceId("nicotine-inhalator", "tga-pi-nicorette", checkedAt) };
  const sources = [
    source("nicotine-inhalator", "tga-pi-nicorette", checkedAt, "tga-pi", "NICORETTE Inhalator Australian Product Information", "https://apps.medicines.org.au/files/pcpnicin.pdf", "Nicorette inhalator Australian Product Information nicotine", [
      "15 mg cartridge buccal inhalation formulation",
      "nicotine absorbed in the mouth",
      "children under 12 contraindication",
      "asthma/chronic throat disease caution",
      "renal/hepatic impairment cautions",
      "pregnancy and lactation cautions",
      "CYP1A2 changes after smoking cessation",
    ]),
  ];
  const pregnancyPatient = nrtPregnancyPatient("NRT in pregnancy/lactation requires individual risk-benefit review; timing breastfeeding before intermittent NRT may reduce infant exposure.");
  const edits = keepEdits([
    quickEdit(drug, "Avoid / Cautions", nrtAbsoluteText("nicotine inhalator"), "Replaces unsupported 'none' wording with PI contraindications and cautions.", [ids.pi], "tga-pi"),
    rowEdit(drug, "contra", "Absolute", nrtAbsoluteText("nicotine inhalator"), "Adds PI contraindications and removes unsupported 'none' wording.", [ids.pi], "clinical", "tga-pi"),
    upsertRowEdit(drug, "contra", "Pregnancy / Lactation", "CAUTION - Use during pregnancy or lactation only after risk-benefit review. If breastfeeding and intermittent NRT is needed, feed before dosing where practical to reduce infant exposure.", pregnancyPatient, "Adds missing pregnancy/lactation caution from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Asthma", "CAUTION - Use cautiously in chronic throat disease or asthma; nicotine vapour can irritate the throat and airways.", "Aligns asthma warning with PI wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "inter", "Pharmacokinetic", "CAUTION - Acidic drinks can reduce oral nicotine absorption. Smoking cessation can increase levels of CYP1A2 substrates such as theophylline, clozapine, olanzapine, imipramine, clomipramine, fluvoxamine, ropinirole, and caffeine.", "Adds clinically important smoking-cessation CYP1A2 interaction signal from PI.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "evid", "Mechanism", "Air drawn through the cartridge vapourises nicotine, which is absorbed in the mouth. It is a buccal product, not a lung-delivery vape or asthma inhaler.", "Aligns mechanism wording with PI and avoids overstatement.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Nicorette Inhalator Australian PI checked ${checkedAt} for formulation, buccal absorption, contraindications, asthma/throat caution, renal/hepatic cautions, pregnancy/lactation, and CYP1A2 smoking-cessation interaction context.`, "Adds source-review trail for inhalator appraiser.", [ids.pi]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotinePatchEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = { pi: appraiserSourceId("nicotine-patch", "tga-pi-nicorette-invisipatch", checkedAt) };
  const sources = [
    source("nicotine-patch", "tga-pi-nicorette-invisipatch", checkedAt, "tga-pi", "NICORETTE 16hr INVISIPATCH Australian Product Information", "https://apps.medicines.org.au/files/pcpinvis.pdf", "Nicorette Invisipatch Australian Product Information nicotine patch", [
      "16-hour nicotine patch strengths",
      "combination therapy with short-acting NRT",
      "maximum short-acting NRT doses in combination",
      "contraindications and cautions",
      "smoking cessation interaction context",
    ]),
  ];
  const pregnancyPatient = nrtPregnancyPatient("NRT in pregnancy/lactation requires individual risk-benefit review; intermittent forms are often preferred when nicotine exposure needs minimising.");
  const edits = keepEdits([
    quickEdit(drug, "Avoid / Cautions", "Contraindicated in non-tobacco users, children under 12 years, or hypersensitivity to nicotine/components. Use medical review for pregnancy/lactation, unstable cardiovascular disease, diabetes, GI disease, severe renal/hepatic impairment, uncontrolled hyperthyroidism, phaeochromocytoma, seizure history, or significant skin disease at application sites.", "Replaces unsupported broad safety wording with PI-style contraindications and cautions.", [ids.pi], "tga-pi"),
    rowEdit(drug, "contra", "Absolute", "CONTRAINDICATED - Do not use nicotine patches in non-tobacco users, children under 12 years, or patients with hypersensitivity to nicotine or patch components. Use medical review for pregnancy/lactation, unstable cardiovascular disease, diabetes, GI disease, severe renal/hepatic impairment, uncontrolled hyperthyroidism, phaeochromocytoma, seizure history, or significant skin disease at patch sites.", "Adds PI-style contraindications and removes unsupported 'virtually zero absolute contraindications' wording.", [ids.pi], "clinical", "tga-pi"),
    rowEdit(drug, "contra", "Pregnancy", "CAUTION - Use during pregnancy or lactation only after risk-benefit review. If NRT is needed, intermittent products may be preferred over continuous patch exposure; specialist review is appropriate for ongoing patch use.", "Reframes pregnancy/lactation as caution rather than false absolute safety.", [ids.pi], "clinical", "tga-pi", pregnancyPatient),
    rowEdit(drug, "dose", "Smoking Cessation (> 15 cigs/day)", "**Topical** Apply one 25 mg/16 h or 21 mg/24 h patch daily according to product used, then step down. Combine with short-acting 2 mg gum/lozenge or inhalator/mouth spray for breakthrough cravings when appropriate; avoid pairing the 16 h patch with 4 mg gum/lozenge.", "Keeps patch role while adding PI combination-therapy limit.", [ids.pi], "clinical", "tga-pi"),
    sourceReviewEdit(drug, `Source Check - Nicorette 16hr Invisipatch Australian PI checked ${checkedAt} for patch dosing, combination NRT limits, contraindications, cautions, and source-reviewed patch counselling.`, "Adds source-review trail for patch appraiser.", [ids.pi]),
  ]);
  return { sources, proposedEdits: edits };
}

export function nicotineSublingualTabletEvidence(drug: DrugRecord, checkedAt: string): TrialEvidence {
  const ids = {
    cmi: appraiserSourceId("nicotine-sublingual-tablet", "tga-cmi-healthdirect-nicorette-microtab", checkedAt),
  };
  const sources = [
    source(
      "nicotine-sublingual-tablet",
      "tga-cmi-healthdirect-nicorette-microtab",
      checkedAt,
      "tga-cmi",
      "healthdirect medicine record: NICORETTE MICROTAB nicotine 2 mg sublingual tablet",
      "https://www.healthdirect.gov.au/medicines/brand/amt%2C13101000168102/nicorette-microtab",
      "Nicorette Microtab nicotine 2mg sublingual tablet Australian medicine information",
      [
        "Australian ARTG-derived product identity",
        "nicotine 2 mg sublingual tablet formulation",
        "tobacco dependence indication",
        "Not Scheduled status",
        "pregnancy benefit-risk advice",
      ],
      [
        "healthdirect medicine information is used as the exact current public Australian medicine-information source because a current public Australian PI PDF was not located in the public index.",
        "Use exact PI/CMI if it becomes publicly available before making new dose-limit, contraindication, renal/hepatic, or interaction rewrites.",
      ],
    ),
  ];
  const edits = keepEdits([
    sourceReviewEdit(
      drug,
      `Source Check - healthdirect NICORETTE MICROTAB Australian medicine record checked ${checkedAt} for ARTG-derived identity, formulation, indication, schedule/access, pregnancy-advice context, and source-row status. Exact public Australian PI remains a source gap for deeper clinical rewrites.`,
      "Adds durable source-review trail for nicotine sublingual tablet without inferring unsupported PI-level clinical changes.",
      [ids.cmi],
    ),
  ]);
  return { sources, proposedEdits: edits };
}

export const ADDICTION_APPRAISERS = {
  acamprosate: acamprosateEvidence,
  "buprenorphine-naloxone": buprenorphineNaloxoneEvidence,
  "buprenorphine-sl-depot": buprenorphineDepotEvidence,
  "bupropion-sr": bupropionEvidence,
  disulfiram: disulfiramEvidence,
  methadone: methadoneEvidence,
  naltrexone: naltrexoneEvidence,
  "nicotine-gum": nicotineGumEvidence,
  "nicotine-inhalator": nicotineInhalatorEvidence,
  "nicotine-lozenge": nicotineLozengeEvidence,
  "nicotine-mouth-spray": nicotineMouthSprayEvidence,
  "nicotine-patch": nicotinePatchEvidence,
  "nicotine-sublingual-tablet": nicotineSublingualTabletEvidence,
  varenicline: vareniclineEvidence,
} satisfies Record<string, (drug: DrugRecord, checkedAt: string) => TrialEvidence>;
