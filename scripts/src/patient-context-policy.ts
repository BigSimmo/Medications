export const PATIENT_FACTORS = [
  "renal",
  "pregnancy",
  "lactation",
  "hepatic",
  "elderly",
  "paediatric",
  "qtc",
  "allergy-pcn",
  "allergy-sulfa",
  "allergy-nsaid",
  "allergy-ceph",
  "allergy-macrolide",
  "allergy-fluoro",
] as const;

export const PATIENT_ACTIONS = ["contraindication", "dose-adjust", "monitor", "caution", "info"] as const;
export const PATIENT_SEVERITIES = ["danger", "caution", "info"] as const;
export const PATIENT_FALLBACK_SECTIONS = ["contra", "risk", "mon", "spec"] as const;

export type PatientFactor = (typeof PATIENT_FACTORS)[number];
export type PatientAction = (typeof PATIENT_ACTIONS)[number];
export type PatientSeverity = (typeof PATIENT_SEVERITIES)[number];

export interface PatientMatchRule {
  egfr?: { lt?: number; lte?: number; gt?: number; gte?: number; min?: number; max?: number };
  crcl?: { lt?: number; lte?: number; gt?: number; gte?: number; min?: number; max?: number };
  scr?: { lt?: number; lte?: number; gt?: number; gte?: number; min?: number; max?: number };
  age?: { lt?: number; lte?: number; gt?: number; gte?: number; min?: number; max?: number };
  qtc?: { lt?: number; lte?: number; gt?: number; gte?: number; min?: number; max?: number };
  hepatic?: Array<"mild" | "moderate" | "severe">;
}

export interface PatientMetadata {
  factors: PatientFactor[];
  action: PatientAction;
  severity: PatientSeverity;
  match?: PatientMatchRule;
  note?: string;
}

export interface DrugRowLike {
  key: string;
  val: string;
  patient?: unknown;
}

export interface InferredPatientMetadata extends PatientMetadata {
  source: "deterministic-text";
}

const factorSet = new Set<string>(PATIENT_FACTORS);
const actionSet = new Set<string>(PATIENT_ACTIONS);
const severitySet = new Set<string>(PATIENT_SEVERITIES);
const fallbackSectionSet = new Set<string>(PATIENT_FALLBACK_SECTIONS);

const KW_PREG = ["pregnancy", "pregnant", "category b", "category c", "category d", "category x", "teratogen", "fetal", "foetal", "embryotoxic"];
const KW_LACT = ["lactation", "breastfeed", "breast-feed", "breast milk", "neonatal"];
const RE_HEPATIC_PATIENT = /\b(?:hepatic|liver)\s+(?:impairment|failure|disease|dysfunction)|\bsevere\s+hepatic\b|\bchild-pugh\b|\bcirrhosis\b|\bhepatotoxic\b/i;
const RE_ELDERLY = /elderly|geriatric|frail|older\s+adult/i;
const RE_PAEDS = /\bpaediatric\b|\bpediatric\b|\bchildren\b|\bneonates?\b|\bneonatal\b|\binfants?\b/i;
const RE_PCN = /penicillin|amoxicillin|ampicillin|[βb][- ]?lactam|cephalosporin\s+cross/i;
const RE_SULFA = /sulfa|sulfonamide|cotrimoxazole|co-trimoxazole|tmp[- ]?smx/i;
const RE_NSAID_ALLERGY = /(?:nsaid|aspirin|ibuprofen|naproxen|cox[- ]?[12]|cyclo-?oxygenase|anti-?inflammatory).{0,42}(?:allerg|hypersensitiv|intoleran|anaphyl|urticaria|bronchospasm)|(?:allerg|hypersensitiv|intoleran|anaphyl|urticaria|bronchospasm).{0,42}(?:nsaid|aspirin|ibuprofen|naproxen|cox[- ]?[12]|cyclo-?oxygenase|anti-?inflammatory)/i;
const RE_CEPH = /cephalosporin|cefazolin|cephalexin|ceftriaxone|cefoxitin|cefuroxime|cephalothin/i;
const RE_MACRO = /macrolide|azithromycin|erythromycin|clarithromycin|roxithromycin/i;
const RE_FLUORO = /fluoroquinolone|ciprofloxacin|levofloxacin|moxifloxacin|norfloxacin/i;
const RE_QT = /\bqtc?\b|torsades?|torsade de pointes|qt\s*prolong/i;
const RE_NO_RENAL_ACTION = /\b(no|not)\s+(renal\s+)?dose\s+adjust|safe\s+in\s+renal|no\s+adjustment/i;
const RE_NEGATED_HEPATIC = /\bnot\s+(?:liver|hepatic)\s+(?:failure|disease|impairment)|\bis\s+not\s+liver\s+failure/i;
const RE_SAFE_INFO_ROW = /^\s*(safe|none|minimal|low)\b|relative\s+(?:hepatic|renal|pregnancy|lactation|paediatric)\s+safety/i;

export function isPatientMetadata(value: unknown): value is PatientMetadata {
  if (!value || typeof value !== "object") return false;
  const meta = value as PatientMetadata;
  return (
    Array.isArray(meta.factors) &&
    meta.factors.length > 0 &&
    meta.factors.every((factor) => factorSet.has(factor)) &&
    actionSet.has(meta.action) &&
    severitySet.has(meta.severity)
  );
}

export function validatePatientMetadata(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return ["patient metadata must be an object"];
  const meta = value as PatientMetadata;
  if (!Array.isArray(meta.factors) || meta.factors.length === 0) errors.push("factors must be a non-empty array");
  else {
    for (const factor of meta.factors) {
      if (!factorSet.has(factor)) errors.push(`unsupported factor "${factor}"`);
    }
  }
  if (!actionSet.has(meta.action)) errors.push(`unsupported action "${String(meta.action)}"`);
  if (!severitySet.has(meta.severity)) errors.push(`unsupported severity "${String(meta.severity)}"`);
  return errors;
}

function hasEgfrAction(text: string): boolean {
  if (RE_NO_RENAL_ACTION.test(text)) return false;
  return /(?:egfr|crcl?)\s*[<≤>≥]\s*\d+/i.test(text) || /severe\s+renal|kidney\s+failure|dialysis|moderate\s+renal|\brenal\s+impairment\b/i.test(text);
}

function renalMatch(text: string): PatientMatchRule | undefined {
  const lt = text.match(/(?:egfr|crcl?)\s*[<≤]\s*(\d+)/i);
  if (lt) return { egfr: { lt: Number(lt[1]) } };
  const gt = text.match(/(?:egfr|crcl?)\s*[>≥]\s*(\d+)/i);
  if (gt) return { egfr: { gt: Number(gt[1]) } };
  if (/severe\s+renal|kidney\s+failure|dialysis/i.test(text)) return { egfr: { lt: 15 } };
  if (/moderate\s+renal/i.test(text)) return { egfr: { lt: 30 } };
  if (/\brenal\s+impairment\b/i.test(text)) return { egfr: { lt: 60 } };
  return undefined;
}

export function inferPatientMetadata(sectionType: string, row: DrugRowLike): InferredPatientMetadata | null {
  if (!fallbackSectionSet.has(sectionType)) return null;
  const text = `${row.key || ""} ${row.val || ""}`.toLowerCase();
  const factors = new Set<PatientFactor>();
  let match: PatientMatchRule | undefined;

  if (hasEgfrAction(text)) {
    factors.add("renal");
    match = { ...(match ?? {}), ...(renalMatch(text) ?? {}) };
  }
  if (KW_PREG.some((keyword) => text.includes(keyword))) factors.add("pregnancy");
  if (KW_LACT.some((keyword) => text.includes(keyword))) factors.add("lactation");
  if (!RE_NEGATED_HEPATIC.test(text) && RE_HEPATIC_PATIENT.test(text)) factors.add("hepatic");
  if (RE_ELDERLY.test(text)) {
    factors.add("elderly");
    match = { ...(match ?? {}), age: { gte: 65 } };
  }
  if (RE_PAEDS.test(text)) {
    factors.add("paediatric");
    match = { ...(match ?? {}), age: { lt: 18 } };
  }
  if (RE_QT.test(text)) {
    factors.add("qtc");
    match = { ...(match ?? {}), qtc: { gte: 450 } };
  }
  if (RE_PCN.test(text)) factors.add("allergy-pcn");
  if (RE_SULFA.test(text)) factors.add("allergy-sulfa");
  if (RE_NSAID_ALLERGY.test(text)) factors.add("allergy-nsaid");
  if (RE_CEPH.test(text)) factors.add("allergy-ceph");
  if (RE_MACRO.test(text)) factors.add("allergy-macrolide");
  if (RE_FLUORO.test(text)) factors.add("allergy-fluoro");

  if (factors.size === 0) return null;
  const safeInfo = RE_SAFE_INFO_ROW.test(`${row.val || ""} ${row.key || ""}`.trim());
  const severity: PatientSeverity = safeInfo
    ? "info"
    : sectionType === "contra" || [...factors].some((factor) => factor.startsWith("allergy-"))
    ? "danger"
    : "caution";
  const action: PatientAction = safeInfo
    ? "info"
    : sectionType === "contra"
    ? "contraindication"
    : factors.has("renal") || factors.has("hepatic") || factors.has("elderly") || factors.has("paediatric")
      ? "dose-adjust"
      : sectionType === "mon"
        ? "monitor"
        : "caution";

  return {
    factors: [...factors],
    action,
    severity,
    ...(match ? { match } : {}),
    note: "Inferred from existing decision-section wording; review before clinical use.",
    source: "deterministic-text",
  };
}
