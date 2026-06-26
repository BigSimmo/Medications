"use strict";

// ═══════════════════════════════════════════════════════════════════════════
// PURE UTILITY FUNCTIONS
// Mechanical helpers live in drug-guide-core.js, which must be loaded first in
// the browser shell and in Node-side utility tests. They remain re-exported
// through globalThis.drugGuideUtils at the bottom of this file.
// ═══════════════════════════════════════════════════════════════════════════

const drugGuideCore = globalThis.drugGuideCore;
if (!drugGuideCore) {
  throw new Error("drug-guide-core.js must be loaded before drug-guide.js");
}
const drugGuideProvenance = globalThis.DrugGuideProvenance;
if (!drugGuideProvenance) {
  throw new Error("drug-guide-provenance.js must be loaded before drug-guide.js");
}
const {
  escHtml,
  slugify,
  decodeHashFragment,
  sanitizeCssColor,
  renderAppState,
} = drugGuideCore;
const {
  getDrugProvenance,
} = drugGuideProvenance;

const parseMarkdown = (s) => s ? s.replace(/\*\*(.*?)\*\*/g, "<b>$1</b>").replace(/!!(.*?)!!/g, "<strong class='text-rose-600'>$1</strong>") : "";

const numRegexStr = "(?:\\d+(?:\\.\\d+)?)(?:\\s*[–-]\\s*(?:\\d+(?:\\.\\d+)?))?";
const unitRegexStr = "(?:mg|mcg|g|mmol\\/L|mcg\\/kg\\/hr|mg\\/kg|mg\\/mL|IU|units)";
const timeUnitRegexStr = "(?:h|hr|hrs|hours|m|min|mins|minutes|wks|week|weeks|d|day|days|sec|secs|seconds|mo|mos|month|months)";
const freqRegexStr = "(?:\\/(?:day|24h|24\\s*hrs|kg|dose|wk|wks|week|month|mth|min|hr|h))?";

const maxRegex = new RegExp(`\\b(Max(?:imum)?\\s*(?:\\*\\*)?\\s*)(${numRegexStr}\\s*${unitRegexStr}${freqRegexStr})`, 'gi');
const doseRegex = new RegExp(`\\b(${numRegexStr}\\s*${unitRegexStr}${freqRegexStr})\\b`, 'gi');
const timeRegex = new RegExp(`\\b(${numRegexStr}\\s*${timeUnitRegexStr})\\b`, 'gi');
const routeRegex = /\b(IV|IM|PO|SC|SL|PR|NGT|Topical|Inhaled|Sublingual|NEB|ETT|ID|IO|INTRATHECAL|EPIDURAL)\b/gi;
const labRegex = /\b(ECG|QTc?|U&E|LFTs|FBC|BSL|HbA1c|BP|HR|RR|SpO2|TDM|Lipids|Weight|INR|aPTT|eGFR|CrCl|TSH|TFTs|Cr|Albumin|CRP|ESR|Digoxin|Lithium|Vancomycin|Tacrolimus|Cyclosporin|TPMT|G6PD|Platelets|Neutrophils)\b/gi;
// Electrolytes end with a non-word '+' character so \b won't work after them;
// use a lookbehind/lookahead pair instead.
const electrolyteRegex = /(?<!\w)(K\+|Na\+|Mg\+)(?!\w)/g;
const freqListRegex = /\b(TDS|QID|BD|OD|PRN|STAT|NOCTE|nocte|monthly|fortnightly|weekly|daily)\b/gi;
const mechRegex = /\b(CYP2D6|CYP3A4|CYP1A2|CYP2C9|CYP2C19|CYP2B6|D2|5HT2A|5HT2C|5HT3|NMDA|GABA-A|P-gp|OATP1B1|OATP1B3|UGT|MAO-A|MAO-B|alpha-1|beta-1|beta-2|H1|H2|M1|M2|NK1)\b/gi;
const popRegex = /\b(Elderly|Frail|Pregnancy|Lactation|Renal|Hepatic|Paediatric|Child|Children|Neonates?|Adolescents?|Obese|Obesity|Dialysis|Transplant|Immunocompromised|Immunosuppressed)\b/gi;

const dashRegex = /\s+(—|-|–)\s+/;
const INLINE_BADGE_TOTAL_LIMIT = 6;
const INLINE_BADGE_CLASS_LIMITS = {
  "dose-max": 2,
  "dose-amt": 2,
  "time-badge": 1,
  "route-badge": 2,
  "lab-badge": 2,
  "mech-badge": 1,
  "pop-badge": 2,
  "dose-freq": 1,
};
const INLINE_BADGE_CLASSES = Object.keys(INLINE_BADGE_CLASS_LIMITS);
const INLINE_BADGE_CONSERVATIVE_CLASSES = ["dose-max", "dose-amt", "lab-badge", "pop-badge"];
const INLINE_BADGE_NONE_SECTIONS = new Set(["src"]);
const INLINE_BADGE_CONSERVATIVE_SECTIONS = new Set(["summary", "ind", "pearl", "sel", "comp", "evid"]);
const INLINE_BADGE_CLASS_PATTERN = [
  "dose-amt",
  "dose-max",
  "time-badge",
  "route-badge",
  "lab-badge",
  "mech-badge",
  "pop-badge",
  "dose-freq",
  "risk-pill",
  "ind-tag",
].join("|");
const INLINE_BADGE_SPAN_PATTERN = `<span\\s+class="[^"]*(?:${INLINE_BADGE_CLASS_PATTERN})[^"]*"[^>]*>[^<]*<\\/span>`;
const parentheticalBadgeRegex = new RegExp(`\\(([^()]*${INLINE_BADGE_SPAN_PATTERN}[^()]*)\\)`, "g");
const badgeTrailingFullStopRegex = new RegExp(`(${INLINE_BADGE_SPAN_PATTERN})\\s*\\.`, "g");

const cleanBadgeWrapperPunctuation = (html) => String(html || "")
  .replace(parentheticalBadgeRegex, "$1")
  .replace(badgeTrailingFullStopRegex, "$1");

const SEVERITY_STYLE_BUCKETS = [
  {
    bucket: "danger",
    css: "rc",
    words: ["CRITICAL", "ABSOLUTE", "CONTRAINDICATED", "AVOID", "DO NOT USE"],
    style: {bg:"var(--rc-bg)",fg:"var(--rc-fg)",b:"var(--rc-b)"},
  },
  {
    bucket: "population",
    css: "rp",
    words: ["POPULATION", "PREGNANCY", "LACTATION", "ELDERLY", "FRAIL", "RENAL", "HEPATIC"],
    style: {bg:"var(--rp-bg)",fg:"var(--rp-fg)",b:"var(--rp-b)"},
  },
  {
    bucket: "high",
    css: "rh",
    words: ["HIGH", "MANDATORY", "SEVERE", "WARNING"],
    style: {bg:"var(--rh-bg)",fg:"var(--rh-fg)",b:"var(--rh-b)"},
  },
  {
    bucket: "caution",
    css: "rm",
    words: ["CAUTION", "MONITOR", "MODERATE"],
    style: {bg:"var(--rm-bg)",fg:"var(--rm-fg)",b:"var(--rm-b)"},
  },
  {
    bucket: "low",
    css: "rl",
    words: ["LOW", "MINIMAL", "RARE"],
    style: {bg:"var(--rl-bg)",fg:"var(--rl-fg)",b:"var(--rl-b)"},
  },
  {
    bucket: "neutralPositive",
    css: "rn",
    words: ["SAFE", "NONE", "BENEFICIAL"],
    style: {bg:"var(--rn-bg)",fg:"var(--rn-fg)",b:"var(--rn-b)"},
  },
];
const DEFAULT_RISK_STYLE = {bg:"var(--rd-bg)",fg:"var(--rd-fg)",b:"var(--rd-b)"};

const normalizeSeverityLabel = (value) => String(value || "").toUpperCase().trim().replace(/\s+/g, " ");

const classifySeverityLabel = (value) => {
  const label = normalizeSeverityLabel(value);
  if (!label) return null;
  for (const bucket of SEVERITY_STYLE_BUCKETS) {
    if (bucket.words.includes(label)) {
      return { bucket: bucket.bucket, css: bucket.css, word: label, style: bucket.style };
    }
  }
  return { bucket: "unknown", css: "rd", word: label, style: DEFAULT_RISK_STYLE };
};

// Tokenization safely wraps strings, protecting against recursive replace bugs.
const formatDoseWithClasses = (text, allowedClasses = INLINE_BADGE_CLASSES, totalLimit = INLINE_BADGE_TOTAL_LIMIT) => {
  if (!text) return "";
  let out = escHtml(text);
  let tokens = [];
  const badgeCounts = new Map();
  let badgeTotal = 0;
  const allowed = new Set(allowedClasses);

  const safeWrap = (rgx, cls, isMax = false) => {
    if (!allowed.has(cls)) return;
    out = out.replace(rgx, function() {
      const args = Array.from(arguments);

      // Eliminate trailing "groups" object safely to target string and offset.
      if (typeof args[args.length - 1] === 'object' && args[args.length - 1] !== null) {
          args.pop();
      }

      const str = args.pop();
      const offset = args.pop();
      const m = args[0];

      if (typeof str !== 'string') return m; // Ultimate fallback to prevent undefined substring errors

      const b = str.substring(0, offset);
      if (b.lastIndexOf('<') > b.lastIndexOf('>')) return m;
      if (m.includes('\x01') || m.includes('\x02')) return m;

      const prefix = isMax ? args[1] : "";
      const content = isMax ? args[2] : (args[1] || m);
      const classCount = badgeCounts.get(cls) || 0;
      const classLimit = INLINE_BADGE_CLASS_LIMITS[cls] || totalLimit;
      if (classCount >= classLimit || badgeTotal >= totalLimit) return m;

      const token = `\x01${tokens.length}\x02`;
      tokens.push(`${prefix}<span class="${cls}">${content}</span>`);
      badgeCounts.set(cls, classCount + 1);
      badgeTotal++;
      return token;
    });
  };

  safeWrap(maxRegex, 'dose-max', true);
  safeWrap(routeRegex, 'route-badge');
  safeWrap(labRegex, 'lab-badge');
  safeWrap(electrolyteRegex, 'lab-badge');
  safeWrap(popRegex, 'pop-badge');
  safeWrap(doseRegex, 'dose-amt');
  safeWrap(timeRegex, 'time-badge');
  safeWrap(mechRegex, 'mech-badge');
  safeWrap(freqListRegex, 'dose-freq');

  // Restoration step uses a callback to guarantee immunity from regex literal injection (e.g., "$")
  tokens.forEach((replacement, i) => {
    out = out.replace(`\x01${i}\x02`, () => replacement);
  });

  return cleanBadgeWrapperPunctuation(parseMarkdown(out));
};

const formatDose = (text) => formatDoseWithClasses(text, INLINE_BADGE_CLASSES);

const formatClinicalText = (text, sectionType = "default", totalLimit = INLINE_BADGE_TOTAL_LIMIT) => {
  if (INLINE_BADGE_NONE_SECTIONS.has(sectionType)) {
    return parseMarkdown(escHtml(text || ""));
  }
  if (INLINE_BADGE_CONSERVATIVE_SECTIONS.has(sectionType)) {
    return formatDoseWithClasses(text, INLINE_BADGE_CONSERVATIVE_CLASSES, totalLimit);
  }
  return formatDoseWithClasses(text, INLINE_BADGE_CLASSES, totalLimit);
};

const setBodyOverflow = (locked) => {
  if (!document?.body) return;
  if (locked) {
    document.body.setAttribute('style', 'overflow:hidden');
  } else {
    document.body.removeAttribute('style');
  }
};

const setHidden = (node, hidden) => {
  if (node) node.hidden = hidden;
};

const setStyleText = (node, styleText) => {
  if (!node) return;
  if (!styleText) {
    node.removeAttribute('style');
    return;
  }
  node.setAttribute('style', styleText);
};

const applyDataStyleText = (root) => {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('[data-css-vars]').forEach((node) => {
    setStyleText(node, node.getAttribute('data-css-vars') || '');
    node.removeAttribute('data-css-vars');
  });
};

const renderAppStateInto = (root, props = {}) => {
  if (!root) return;
  root.innerHTML = renderAppState(props);
  applyDataStyleText(root);
};

const getRiskStyle = (t) => {
  if (!t) return null;
  const classification = classifySeverityLabel(t);
  if (!classification || classification.bucket === "unknown") return null;
  return classification.style;
};

const renderRisk = (text, sectionType = "default") => {
  if (!text) return "";
  const safeText = String(text);
  const match = safeText.match(dashRegex);
  if(!match) return `<span>${formatClinicalText(safeText, sectionType)}</span>`;

  const level = safeText.substring(0, match.index);
  const detail = safeText.substring(match.index + match[0].length);
  const classification = classifySeverityLabel(level);
  const s = classification && classification.bucket !== "unknown" ? classification.style : null;

  if(s) {
      return `<span class="risk-pill" data-risk-level="${classification.css}">${escHtml(level)}</span> <span class="risk-detail">${formatClinicalText(detail, sectionType, INLINE_BADGE_TOTAL_LIMIT - 1)}</span>`;
  }
  return `<span>${formatClinicalText(safeText, sectionType)}</span>`;
};

const checkEgfrRelevance = (text, egfr) => {
  const rm = text.match(/egfr\s+(\d+)\s*[–-]\s*(\d+)/i);
  if (rm && egfr >= +rm[1] && egfr <= +rm[2]) return true;
  const lt = text.match(/(?:egfr|crcl?)\s*[<≤]\s*(\d+)/i);
  if (lt && egfr < +lt[1]) return true;
  const gt = text.match(/(?:egfr|crcl?)\s*[>≥]\s*(\d+)/i);
  if (gt && egfr > +gt[1]) return true;
  if (/severe\s+renal|kidney\s+failure|dialysis/i.test(text) && egfr < 15) return true;
  if (/moderate\s+renal/i.test(text) && egfr < 30) return true;
  if (/\brenal\s+impairment\b/i.test(text) && egfr < 60) return true;
  return false;
};

// ── Patient context keyword lists ────────────────────────────────────────────
// Structured row.patient metadata is the preferred source. These conservative
// fallbacks keep older rows useful without highlighting source/prose sections.
const PC_KW_PREG    = ['pregnancy','pregnant','category b','category c','category d','category x','teratogen','fetal','foetal','embryotoxic'];
const PC_KW_LACT    = ['lactation','breastfeed','breast-feed','breast milk','neonatal'];
const PC_RE_HEPATIC_PATIENT = /\b(?:hepatic|liver)\s+(?:impairment|failure|disease|dysfunction)|\bsevere\s+hepatic\b|\bchild-pugh\b|\bcirrhosis\b|\bhepatotoxic\b/i;
const PC_RE_ELDERLY = /elderly|geriatric|frail|older\s+adult/i;
const PC_RE_PAEDS   = /\bpaediatric\b|\bpediatric\b|\bchildren\b|\bneonates?\b|\bneonatal\b|\binfants?\b/i;
const PC_RE_PCN     = /penicillin|amoxicillin|ampicillin|[βb][- ]?lactam|cephalosporin\s+cross/i;
const PC_RE_SULFA   = /sulfa|sulfonamide|cotrimoxazole|co-trimoxazole|tmp[- ]?smx/i;
const PC_RE_NSAID   = /(?:nsaid|aspirin|ibuprofen|naproxen|cox[- ]?[12]|cyclo-?oxygenase|anti-?inflammatory).{0,42}(?:allerg|hypersensitiv|intoleran|anaphyl|urticaria|bronchospasm)|(?:allerg|hypersensitiv|intoleran|anaphyl|urticaria|bronchospasm).{0,42}(?:nsaid|aspirin|ibuprofen|naproxen|cox[- ]?[12]|cyclo-?oxygenase|anti-?inflammatory)/i;
const PC_RE_CEPH    = /cephalosporin|cefazolin|cephalexin|ceftriaxone|cefoxitin|cefuroxime|cephalothin/i;
const PC_RE_MACRO   = /macrolide|azithromycin|erythromycin|clarithromycin|roxithromycin/i;
const PC_RE_FLUORO  = /fluoroquinolone|ciprofloxacin|levofloxacin|moxifloxacin|norfloxacin/i;
const PC_RE_QT      = /\bqtc?\b|torsades?|torsade de pointes|qt\s*prolong/i;
const PC_RE_NO_RENAL_ACTION = /\b(no|not)\s+(renal\s+)?dose\s+adjust|safe\s+in\s+renal|no\s+adjustment/i;
const PC_RE_NEGATED_HEPATIC = /\bnot\s+(?:liver|hepatic)\s+(?:failure|disease|impairment)|\bis\s+not\s+liver\s+failure/i;

const PC_DECISION_FALLBACK_TYPES = new Set(['contra', 'risk', 'mon', 'spec']);
const PC_ALLOWED_FACTORS = new Set([
  'renal',
  'pregnancy',
  'lactation',
  'hepatic',
  'elderly',
  'paediatric',
  'qtc',
  'allergy-pcn',
  'allergy-sulfa',
  'allergy-nsaid',
  'allergy-ceph',
  'allergy-macrolide',
  'allergy-fluoro',
]);
const PC_ALLOWED_ACTIONS = new Set(['contraindication', 'dose-adjust', 'monitor', 'caution', 'info']);
const PC_ALLOWED_SEVERITIES = new Set(['danger', 'caution', 'info']);
const PC_FACTOR_CLASS = {
  renal: 'egfr',
  pregnancy: 'preg',
  lactation: 'preg',
  hepatic: 'hep',
  elderly: 'age',
  paediatric: 'age',
  qtc: 'qtc',
  'allergy-pcn': 'allergy',
  'allergy-sulfa': 'allergy',
  'allergy-nsaid': 'allergy',
  'allergy-ceph': 'allergy',
  'allergy-macrolide': 'allergy',
  'allergy-fluoro': 'allergy',
};
const PC_FACTOR_LABEL = {
  renal: 'Renal',
  pregnancy: 'Pregnant',
  lactation: 'Lactating',
  hepatic: 'Hepatic',
  elderly: 'Elderly',
  paediatric: 'Paediatric',
  qtc: 'QTc',
  'allergy-pcn': 'PCN allergy',
  'allergy-sulfa': 'Sulfa allergy',
  'allergy-nsaid': 'NSAID allergy',
  'allergy-ceph': 'Cephalosporin allergy',
  'allergy-macrolide': 'Macrolide allergy',
  'allergy-fluoro': 'Fluoroquinolone allergy',
};
const PC_ACTION_LABEL = {
  contraindication: 'Contraindication',
  'dose-adjust': 'Dose adjustment',
  monitor: 'Monitoring',
  caution: 'Caution',
  info: 'Relevant',
};

const calcCrCl = (scr_umol, weight_kg, age_yr, sex) => {
  if (!scr_umol || !weight_kg || !age_yr || !sex) return null;
  const scr_mg = scr_umol / 88.42;
  let crcl = ((140 - age_yr) * weight_kg) / (72 * scr_mg);
  if (sex === 'f') crcl *= 0.85;
  return Math.round(crcl);
};

const pcNumber = (value) => {
  if (value === '' || value == null) return null;
  const n = parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
};

const normalizePatientContext = (ctx = {}) => {
  const age = pcNumber(ctx.age);
  const weight = pcNumber(ctx.weight);
  const scr = pcNumber(ctx.scr);
  const manualEgfr = pcNumber(ctx.egfr);
  const qtc = pcNumber(ctx.qtc);
  const sex = ctx.sex === 'm' || ctx.sex === 'f' ? ctx.sex : '';
  const crcl = manualEgfr == null && scr != null && weight != null && age != null && sex
    ? calcCrCl(scr, weight, age, sex)
    : null;
  const renalMetric = manualEgfr != null ? manualEgfr : crcl;
  const pregnancy = ctx.pregnancy === 'pregnant' || ctx.pregnancy === 'lactating' ? ctx.pregnancy : 'none';
  const hepatic = ['mild', 'moderate', 'severe'].includes(ctx.hepatic) ? ctx.hepatic : 'normal';
  const allergies = Array.isArray(ctx.allergies) ? ctx.allergies.filter(Boolean) : [];
  const active = !!(
    weight != null ||
    manualEgfr != null ||
    scr != null ||
    qtc != null ||
    sex ||
    pregnancy !== 'none' ||
    hepatic !== 'normal' ||
    age != null ||
    allergies.length > 0
  );
  return { age, weight, scr, manualEgfr, qtc, sex, crcl, renalMetric, pregnancy, hepatic, allergies, active };
};

const thresholdMatches = (value, rule) => {
  if (value == null || Number.isNaN(value)) return false;
  if (!rule || typeof rule !== 'object') return true;
  if (typeof rule.lt === 'number' && !(value < rule.lt)) return false;
  if (typeof rule.lte === 'number' && !(value <= rule.lte)) return false;
  if (typeof rule.gt === 'number' && !(value > rule.gt)) return false;
  if (typeof rule.gte === 'number' && !(value >= rule.gte)) return false;
  if (typeof rule.min === 'number' && !(value >= rule.min)) return false;
  if (typeof rule.max === 'number' && !(value <= rule.max)) return false;
  return true;
};

const patientFactorMatches = (factor, match, ctxInfo) => {
  switch (factor) {
    case 'renal': {
      if (match?.scr) return thresholdMatches(ctxInfo.scr, match.scr);
      if (ctxInfo.renalMetric == null) return false;
      const renalRule = match?.egfr || match?.crcl;
      return thresholdMatches(ctxInfo.renalMetric, renalRule);
    }
    case 'pregnancy':
      return ctxInfo.pregnancy === 'pregnant';
    case 'lactation':
      return ctxInfo.pregnancy === 'lactating';
    case 'hepatic':
      if (ctxInfo.hepatic === 'normal') return false;
      return Array.isArray(match?.hepatic) && match.hepatic.length > 0
        ? match.hepatic.includes(ctxInfo.hepatic)
        : true;
    case 'elderly':
      return thresholdMatches(ctxInfo.age, match?.age || { gte: 65 });
    case 'paediatric':
      return thresholdMatches(ctxInfo.age, match?.age || { lt: 18 });
    case 'qtc':
      return thresholdMatches(ctxInfo.qtc, match?.qtc || { gte: 450 });
    case 'allergy-pcn':
      return ctxInfo.allergies.includes('pcn');
    case 'allergy-sulfa':
      return ctxInfo.allergies.includes('sulfa');
    case 'allergy-nsaid':
      return ctxInfo.allergies.includes('nsaid');
    case 'allergy-ceph':
      return ctxInfo.allergies.includes('ceph');
    case 'allergy-macrolide':
      return ctxInfo.allergies.includes('macro');
    case 'allergy-fluoro':
      return ctxInfo.allergies.includes('fluoro');
    default:
      return false;
  }
};

const patientFactorDisplay = (factor, ctxInfo) => {
  if (factor === 'renal' && ctxInfo?.renalMetric != null) return `eGFR ${Math.round(ctxInfo.renalMetric)}`;
  if (factor === 'qtc' && ctxInfo?.qtc != null) return `QTc ${Math.round(ctxInfo.qtc)} ms`;
  if (factor === 'elderly' && ctxInfo?.age != null) return `Elderly (age ${Math.round(ctxInfo.age)})`;
  if (factor === 'paediatric' && ctxInfo?.age != null) return `Paediatric (age ${Math.round(ctxInfo.age)})`;
  if (factor === 'hepatic' && ctxInfo?.hepatic) {
    return { mild: 'Child-Pugh A', moderate: 'Child-Pugh B', severe: 'Child-Pugh C' }[ctxInfo.hepatic] || PC_FACTOR_LABEL[factor];
  }
  return PC_FACTOR_LABEL[factor] || factor;
};

const PATIENT_FALLBACK_NOTE = 'Inferred text match. Verify against the full row before using.';

const makePatientAlert = ({ factor, row, sec, secIndex, rowIndex, severity, action, source, ctxInfo, note }) => {
  const factorLabel = patientFactorDisplay(factor, ctxInfo);
  const actionLabel = PC_ACTION_LABEL[action] || 'Relevant';
  const label = factor === 'renal' ? factorLabel : factorLabel;
  const whyText = source === 'fallback' ? PATIENT_FALLBACK_NOTE : (note || 'Matched structured patient metadata on this row.');
  const rowReference = `${sec.title || SEC_NAV_LABELS[sec.type] || sec.type} / ${row.key}`;
  return {
    severity,
    factor,
    label,
    action,
    source,
    text: `${label} — ${actionLabel}: ${row.key}`,
    sectionType: sec.type,
    sectionTitle: sec.title,
    secIndex,
    rowIndex,
    whyText,
    rowReference,
    verificationText: source === 'fallback' ? PATIENT_FALLBACK_NOTE : '',
  };
};

const getMetadataPatientAlerts = (row, sec, secIndex, rowIndex, ctxInfo) => {
  const meta = row && typeof row.patient === 'object' && row.patient ? row.patient : null;
  if (!meta || !Array.isArray(meta.factors)) return [];
  const action = PC_ALLOWED_ACTIONS.has(meta.action) ? meta.action : 'caution';
  const severity = PC_ALLOWED_SEVERITIES.has(meta.severity) ? meta.severity : 'caution';
  return meta.factors
    .filter((factor) => PC_ALLOWED_FACTORS.has(factor) && patientFactorMatches(factor, meta.match, ctxInfo))
    .map((factor) => makePatientAlert({ factor, row, sec, secIndex, rowIndex, severity, action, source: 'metadata', ctxInfo, note: meta.note }));
};

const getFallbackPatientAlerts = (row, sec, secIndex, rowIndex, ctxInfo) => {
  if (!PC_DECISION_FALLBACK_TYPES.has(sec.type)) return [];
  const txt = (String(row.key || '') + ' ' + String(row.val || '')).toLowerCase();
  const baseSeverity = sec.type === 'contra' ? 'danger' : 'caution';
  const alerts = [];
  const add = (factor, severity = baseSeverity, action = sec.type === 'contra' ? 'contraindication' : 'caution') =>
    alerts.push(makePatientAlert({ factor, row, sec, secIndex, rowIndex, severity, action, source: 'fallback', ctxInfo }));

  if (ctxInfo.renalMetric != null && !PC_RE_NO_RENAL_ACTION.test(txt) && checkEgfrRelevance(txt, ctxInfo.renalMetric)) add('renal');
  if (ctxInfo.pregnancy === 'pregnant' && PC_KW_PREG.some(k => txt.includes(k))) add('pregnancy');
  if (ctxInfo.pregnancy === 'lactating' && PC_KW_LACT.some(k => txt.includes(k))) add('lactation');
  if (ctxInfo.hepatic !== 'normal' && !PC_RE_NEGATED_HEPATIC.test(txt) && PC_RE_HEPATIC_PATIENT.test(txt)) add('hepatic');
  if (ctxInfo.allergies.includes('pcn') && PC_RE_PCN.test(txt)) add('allergy-pcn', 'danger', 'contraindication');
  if (ctxInfo.allergies.includes('sulfa') && PC_RE_SULFA.test(txt)) add('allergy-sulfa', 'danger', 'contraindication');
  if (ctxInfo.allergies.includes('nsaid') && PC_RE_NSAID.test(txt)) add('allergy-nsaid', 'danger', 'contraindication');
  if (ctxInfo.allergies.includes('ceph') && PC_RE_CEPH.test(txt)) add('allergy-ceph', 'danger', 'contraindication');
  if (ctxInfo.allergies.includes('macro') && PC_RE_MACRO.test(txt)) add('allergy-macrolide', 'danger', 'contraindication');
  if (ctxInfo.allergies.includes('fluoro') && PC_RE_FLUORO.test(txt)) add('allergy-fluoro', 'danger', 'contraindication');
  if (ctxInfo.age != null && ctxInfo.age >= 65 && PC_RE_ELDERLY.test(txt)) add('elderly');
  if (ctxInfo.age != null && ctxInfo.age < 18 && PC_RE_PAEDS.test(txt)) add('paediatric');
  if (ctxInfo.qtc != null && ctxInfo.qtc >= 450 && PC_RE_QT.test(txt)) add('qtc');
  return alerts;
};

const getPatientAlerts = (drug, ctx) => {
  const ctxInfo = normalizePatientContext(ctx);
  if (!drug || !drug.sections || !ctxInfo.active) return [];
  const alerts = [];
  const seen = new Set();
  const push = (alert) => {
    const key = `${alert.sectionType}:${alert.factor}:${alert.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    alerts.push(alert);
  };
  drug.sections.forEach((sec, secIndex) => {
    (sec.rows || []).forEach((row, rowIndex) => {
      const metaAlerts = getMetadataPatientAlerts(row, sec, secIndex, rowIndex, ctxInfo);
      const rowAlerts = metaAlerts.length > 0
        ? metaAlerts
        : (!row.patient ? getFallbackPatientAlerts(row, sec, secIndex, rowIndex, ctxInfo) : []);
      rowAlerts.forEach(push);
    });
  });
  return alerts;
};

// ═══════════════════════════════════════════════════════════════════════════
// PURE INDICATION HELPERS
// Defined at module scope alongside the other pure utilities so they can be
// exported for testing. The IIFE accesses them via closure.
// ═══════════════════════════════════════════════════════════════════════════
const IND_MAP = { PBS: "ind-pbs", TGA: "ind-tga", OFF: "ind-off" };

// Australian Poisons Standard (SUSMP) schedule explainers — shown in the
// hero schedule pill tooltip when the user taps the badge.  Keep concise
// (≤120 chars) so the popover fits comfortably on a 320px screen.
const SCHEDULE_DESCRIPTIONS = {
  UNSCHEDULED: "Unscheduled medicine — not in S2-S10; may be available on general sale depending on product and jurisdiction.",
  S2: "Pharmacy Medicine — available without prescription, supplied from a pharmacy.",
  S3: "Pharmacist Only Medicine — no prescription needed, but a pharmacist must counsel before supply.",
  S4: "Prescription Only Medicine — requires a valid prescription from an authorised prescriber.",
  S5: "Caution — household/consumer chemical with mandatory cautionary labelling.",
  S6: "Poison — moderately hazardous substance requiring strong cautionary labelling.",
  S7: "Dangerous Poison — special precautions in manufacture, handling, storage or use.",
  S8: "Controlled Drug — strict prescribing, recording, and storage requirements; high abuse potential.",
  S9: "Prohibited Substance — only available for approved research with chief health officer authorisation.",
  S10: "Substance of such danger to health as to warrant prohibition of sale, supply and use.",
};

const indTagsHTML = (tags) => {
  if(!tags || !Array.isArray(tags)) return "";
  // Unknown tags fall back to ind-unknown (neutral grey) — NOT ind-tga — to avoid
  // falsely implying TGA approval status for unrecognised tag values.
  return tags.map(t => `<span class="ind-tag ${IND_MAP[t]||"ind-unknown"}">${escHtml(t)}</span>`).join("");
};

// ═══════════════════════════════════════════════════════════════════════════
// MECHANISM SYNONYM MERGE
// Pure function — exported for unit testing. Mutates mechanismIndex in-place
// by unioning the drug ID sets from each synonym's target keys into the
// synonym key. Safe to call multiple times (idempotent per drug ID).
// ═══════════════════════════════════════════════════════════════════════════
const mergeMechanismSynonyms = (mechanismIndex, synonyms) => {
  Object.entries(synonyms).forEach(([synonym, targets]) => {
    const synonymKey = synonym.toLowerCase().trim().replace(/-/g, ' ');
    const mergedIds = new Set();
    targets.forEach(target => {
      const targetKey = target.toLowerCase().trim().replace(/-/g, ' ');
      const existing = mechanismIndex.get(targetKey);
      if (existing) existing.forEach(id => mergedIds.add(id));
    });
    if (mergedIds.size > 0) {
      if (!mechanismIndex.has(synonymKey)) {
        mechanismIndex.set(synonymKey, mergedIds);
      } else {
        mergedIds.forEach(id => mechanismIndex.get(synonymKey).add(id));
      }
    }
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// MECHANISM SYNONYM MAP
// Maps clinician-friendly lay terms to normalized class/subclass keys that
// exist in the mechanismIndex. Keys must be lowercase with hyphens replaced
// by spaces (matching the index normalisation). Values are arrays of one or
// more target keys whose drug ID sets are unioned into the synonym entry.
// Add new synonyms here — no other code change required.
// ═══════════════════════════════════════════════════════════════════════════
const MECHANISM_SYNONYMS = {
  // ── Diuretics ─────────────────────────────────────────────────────────────
  'water pill':               ['diuretic', 'loop diuretic', 'thiazide diuretic', 'thiazide like diuretic', 'potassium sparing diuretic'],
  'water tablet':             ['diuretic', 'loop diuretic', 'thiazide diuretic', 'thiazide like diuretic', 'potassium sparing diuretic'],
  'fluid pill':               ['diuretic', 'loop diuretic', 'thiazide diuretic', 'thiazide like diuretic', 'potassium sparing diuretic'],
  'fluid tablet':             ['diuretic', 'loop diuretic', 'thiazide diuretic', 'thiazide like diuretic', 'potassium sparing diuretic'],
  'diuretic':                 ['diuretic', 'loop diuretic', 'thiazide diuretic', 'thiazide like diuretic', 'potassium sparing diuretic'],

  // ── Anticoagulants / antiplatelets ────────────────────────────────────────
  'blood thinner':            ['anticoagulant', 'doac', 'vitamin k antagonist', 'lmwh', 'unfractionated heparin', 'direct thrombin inhibitor', 'antiplatelet'],
  'blood thinning tablet':    ['anticoagulant', 'doac', 'vitamin k antagonist', 'lmwh', 'unfractionated heparin', 'direct thrombin inhibitor'],
  'anticlotting':             ['anticoagulant', 'doac', 'vitamin k antagonist', 'lmwh', 'unfractionated heparin', 'direct thrombin inhibitor'],
  'clot prevention':          ['anticoagulant', 'doac', 'vitamin k antagonist', 'lmwh', 'unfractionated heparin', 'direct thrombin inhibitor'],
  'anticoagulant':            ['anticoagulant', 'doac', 'vitamin k antagonist', 'lmwh', 'unfractionated heparin', 'direct thrombin inhibitor'],
  'antiplatelet':             ['antiplatelet', 'antiplatelet / nsaid', 'antiplatelet / vasodilator'],

  // ── Sleeping pills / hypnotics ────────────────────────────────────────────
  'sleeping pill':            ['benzodiazepine', 'sedative', 'cyclopyrrolone / z drug', 'imidazopyridine / z drug', 'short acting hypnotic', 'long acting hypnotic'],
  'sleeping tablet':          ['benzodiazepine', 'sedative', 'cyclopyrrolone / z drug', 'imidazopyridine / z drug', 'short acting hypnotic', 'long acting hypnotic'],
  'sleep aid':                ['benzodiazepine', 'sedative', 'cyclopyrrolone / z drug', 'imidazopyridine / z drug', 'short acting hypnotic', 'long acting hypnotic'],
  'sleep tablet':             ['benzodiazepine', 'sedative', 'cyclopyrrolone / z drug', 'imidazopyridine / z drug', 'short acting hypnotic', 'long acting hypnotic'],
  'hypnotic':                 ['benzodiazepine', 'sedative', 'short acting hypnotic', 'long acting hypnotic', 'cyclopyrrolone / z drug', 'imidazopyridine / z drug'],
  'z drug':                   ['cyclopyrrolone / z drug', 'imidazopyridine / z drug'],
  'z tablet':                 ['cyclopyrrolone / z drug', 'imidazopyridine / z drug'],

  // ── Nerve blockers / local anaesthetics ───────────────────────────────────
  'nerve blocker':            ['local anaesthetic', 'amide anaesthetic'],
  'nerve block':              ['local anaesthetic', 'amide anaesthetic'],
  'numbing agent':            ['local anaesthetic', 'amide anaesthetic'],
  'local anaesthetic':        ['local anaesthetic', 'amide anaesthetic'],
  'local anesthetic':         ['local anaesthetic', 'amide anaesthetic'],

  // ── Mood stabilisers ──────────────────────────────────────────────────────
  'mood stabiliser':          ['mood stabiliser'],
  'mood stabilizer':          ['mood stabiliser'],
  'bipolar medication':       ['mood stabiliser', 'anticonvulsant', 'gaba / glutamate modulator'],
  'bipolar tablet':           ['mood stabiliser', 'anticonvulsant'],

  // ── Antidepressants ───────────────────────────────────────────────────────
  'antidepressant':           ['antidepressant', 'ssri', 'ssri (sigma 1)', 'snri', 'snri (non stimulant)', 'tca', 'ndri', 'nassa', 'rima'],
  'happy pill':               ['antidepressant', 'ssri', 'snri', 'tca', 'ndri', 'nassa'],
  'depression tablet':        ['antidepressant', 'ssri', 'snri', 'tca'],
  'ssri':                     ['ssri', 'ssri (sigma 1)'],
  'snri':                     ['snri', 'snri (non stimulant)', 'balanced snri'],
  'tca':                      ['tca'],
  'maoi':                     ['irreversible maoi', 'rima'],

  // ── Antipsychotics ────────────────────────────────────────────────────────
  'antipsychotic':            ['antipsychotic', 'lai antipsychotic'],
  'depot injection':          ['lai antipsychotic', 'fga depot', 'sga / partial agonist'],
  'psychosis tablet':         ['antipsychotic'],

  // ── Anxiolytics / benzodiazepines ─────────────────────────────────────────
  'anxiety tablet':           ['anxiolytic', 'benzodiazepine', 'ssri', 'snri'],
  'anxiety pill':             ['anxiolytic', 'benzodiazepine', 'ssri', 'snri'],
  'benzo':                    ['benzodiazepine'],
  'benzodiazepine':           ['benzodiazepine'],
  'tranquiliser':             ['benzodiazepine', 'anxiolytic', 'sedative'],
  'tranquilliser':            ['benzodiazepine', 'anxiolytic', 'sedative'],
  'tranquilizer':             ['benzodiazepine', 'anxiolytic', 'sedative'],
  'sedative':                 ['sedative', 'benzodiazepine', 'anxiolytic'],

  // ── Painkillers / analgesia ───────────────────────────────────────────────
  'painkiller':               ['analgesia', 'simple analgesic', 'nsaid', 'strong opioid', 'weak opioid', 'cox 2 inhibitor'],
  'pain killer':              ['analgesia', 'simple analgesic', 'nsaid', 'strong opioid', 'weak opioid'],
  'pain relief':              ['analgesia', 'simple analgesic', 'nsaid', 'strong opioid', 'weak opioid', 'cox 2 inhibitor'],
  'pain tablet':              ['analgesia', 'simple analgesic', 'nsaid', 'strong opioid', 'weak opioid'],
  'pain pill':                ['analgesia', 'simple analgesic', 'nsaid', 'strong opioid', 'weak opioid'],
  'analgesic':                ['analgesia', 'simple analgesic', 'strong opioid', 'weak opioid'],

  // ── Opioids ───────────────────────────────────────────────────────────────
  'opioid':                   ['full opioid agonist', 'strong opioid', 'weak opioid', 'partial opioid agonist', 'opioid + nri'],
  'opiate':                   ['full opioid agonist', 'strong opioid', 'weak opioid', 'partial opioid agonist'],
  'morphine like':            ['full opioid agonist', 'strong opioid'],
  'narcotic':                 ['full opioid agonist', 'strong opioid', 'partial opioid agonist'],
  'strong opioid':            ['full opioid agonist', 'strong opioid'],
  'weak opioid':              ['weak opioid', 'weak opioid + snri'],

  // ── Anti-inflammatories / NSAIDs ──────────────────────────────────────────
  'anti inflammatory':        ['nsaid', 'cox 2 inhibitor', 'nsaid (cox 2 preferential)', 'steroid', 'glucocorticoid'],
  'anti-inflammatory':        ['nsaid', 'cox 2 inhibitor', 'nsaid (cox 2 preferential)', 'steroid', 'glucocorticoid'],
  'nsaid':                    ['nsaid', 'cox 2 inhibitor', 'nsaid (cox 2 preferential)', 'antiplatelet / nsaid'],
  'ibuprofen like':           ['nsaid', 'nsaid (cox 2 preferential)', 'cox 2 inhibitor'],

  // ── Steroids / corticosteroids ────────────────────────────────────────────
  'steroid':                  ['steroid', 'glucocorticoid', 'mineralocorticoid', 'inhaled glucocorticoid', 'topical glucocorticoid', 'topical/inhaled glucocorticoid'],
  'cortisone':                ['glucocorticoid', 'steroid'],
  'corticosteroid':           ['glucocorticoid', 'steroid', 'mineralocorticoid', 'inhaled glucocorticoid'],
  'prednisone like':          ['glucocorticoid', 'steroid'],
  'preventer steroid':        ['inhaled glucocorticoid', 'topical glucocorticoid'],

  // ── Blood pressure ────────────────────────────────────────────────────────
  'blood pressure tablet':    ['antihypertensive', 'ace inhibitor', 'arb', 'beta blocker', 'beta blocker', 'calcium channel blocker', 'thiazide diuretic'],
  'blood pressure pill':      ['antihypertensive', 'ace inhibitor', 'arb', 'beta blocker', 'calcium channel blocker'],
  'antihypertensive':         ['antihypertensive', 'ace inhibitor', 'arb', 'beta blocker', 'calcium channel blocker', 'direct vasodilator'],
  'ace inhibitor':            ['ace inhibitor'],
  'ace i':                    ['ace inhibitor'],
  'arb':                      ['arb'],
  'angiotensin blocker':      ['arb', 'ace inhibitor'],
  'calcium channel blocker':  ['calcium channel blocker', 'dhp calcium channel blocker', 'non dhp ccb'],

  // ── Beta blockers ─────────────────────────────────────────────────────────
  'beta blocker':             ['beta blocker', 'beta blocker', 'class iii / non selective beta blocker'],
  'beta pill':                ['beta blocker', 'beta blocker'],

  // ── Statins / cholesterol ─────────────────────────────────────────────────
  'cholesterol tablet':       ['lipid lowering', 'hmg coa reductase inhibitor', 'fibrate', 'cholesterol absorption inhibitor'],
  'cholesterol pill':         ['lipid lowering', 'hmg coa reductase inhibitor', 'fibrate', 'cholesterol absorption inhibitor'],
  'statin':                   ['hmg coa reductase inhibitor'],
  'lipid tablet':             ['lipid lowering', 'hmg coa reductase inhibitor', 'fibrate'],

  // ── Antibiotics ───────────────────────────────────────────────────────────
  'antibiotic':               ['antibiotic'],
  'bacteria killer':          ['antibiotic'],
  'penicillin':               ['aminopenicillin', 'antistaphylococcal penicillin', 'extended spectrum penicillin', 'long acting penicillin', 'penicillin v', 'penicillin + beta lactamase inhibitor'],
  'cephalosporin':            ['1st gen cephalosporin', '2nd gen cephalosporin', '3rd gen cephalosporin', '4th gen cephalosporin'],
  'fluoroquinolone':          ['fluoroquinolone'],
  'quinolone':                ['fluoroquinolone'],
  'macrolide':                ['macrolide'],
  'tetracycline':             ['tetracycline'],

  // ── Antifungals ───────────────────────────────────────────────────────────
  'antifungal':               ['antifungal', 'polyene', 'imidazole', 'triazole'],
  'fungal tablet':            ['antifungal', 'polyene', 'imidazole', 'triazole'],

  // ── Antivirals ────────────────────────────────────────────────────────────
  'antiviral':                ['antiviral', 'neuraminidase inhibitor', 'guanosine analogue', 'prodrug of aciclovir'],
  'flu tablet':               ['antiviral', 'neuraminidase inhibitor'],
  'herpes tablet':            ['guanosine analogue', 'prodrug of aciclovir'],

  // ── Anticonvulsants / epilepsy ────────────────────────────────────────────
  'anticonvulsant':           ['anticonvulsant', 'hydantoin', 'phenyltriazine', 'sv2a ligand', 'alpha 2 delta ligand', 'gaba / glutamate modulator', 'fatty acid derivative'],
  'antiepileptic':            ['anticonvulsant', 'hydantoin', 'phenyltriazine', 'sv2a ligand', 'alpha 2 delta ligand'],
  'anti epileptic':           ['anticonvulsant', 'hydantoin', 'phenyltriazine', 'sv2a ligand'],
  'seizure tablet':           ['anticonvulsant', 'hydantoin', 'sv2a ligand', 'gaba / glutamate modulator'],
  'epilepsy tablet':          ['anticonvulsant', 'hydantoin', 'sv2a ligand'],

  // ── Nausea / antiemetics ──────────────────────────────────────────────────
  'anti nausea':              ['antiemetic', 'd2 antagonist', '5ht3 antagonist', 'peripheral d2 antagonist'],
  'anti-nausea':              ['antiemetic', 'd2 antagonist', '5ht3 antagonist', 'peripheral d2 antagonist'],
  'nausea tablet':            ['antiemetic', 'd2 antagonist', '5ht3 antagonist'],
  'nausea pill':              ['antiemetic', 'd2 antagonist', '5ht3 antagonist'],
  'antiemetic':               ['antiemetic', 'd2 antagonist', '5ht3 antagonist', 'peripheral d2 antagonist'],
  'vomiting tablet':          ['antiemetic', 'd2 antagonist', '5ht3 antagonist'],

  // ── Diabetes / insulin ────────────────────────────────────────────────────
  'insulin':                  ['basal insulin', 'prandial insulin', 'biphasic insulin', 'ultra long basal insulin'],
  'diabetes tablet':          ['antidiabetic', 'biguanide', 'sglt2 inhibitor', 'glp 1 agonist', 'dpp 4 inhibitor', 'sulfonylurea'],
  'diabetes pill':            ['antidiabetic', 'biguanide', 'sglt2 inhibitor', 'glp 1 agonist', 'dpp 4 inhibitor', 'sulfonylurea'],
  'sugar tablet':             ['antidiabetic', 'biguanide', 'sglt2 inhibitor', 'glp 1 agonist', 'dpp 4 inhibitor', 'sulfonylurea'],
  'metformin like':           ['biguanide'],
  'glp1':                     ['glp 1 agonist'],
  'glp 1':                    ['glp 1 agonist'],
  'sglt2':                    ['sglt2 inhibitor'],
  'dpp4':                     ['dpp 4 inhibitor'],
  'dpp 4':                    ['dpp 4 inhibitor'],

  // ── Stomach / acid ────────────────────────────────────────────────────────
  'stomach tablet':           ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'stomach pill':             ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'antacid':                  ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'acid tablet':              ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'reflux tablet':            ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'heartburn tablet':         ['acid suppression', 'proton pump inhibitor', 'h2 receptor antagonist'],
  'ppi':                      ['proton pump inhibitor'],

  // ── Inhalers / respiratory ────────────────────────────────────────────────
  'inhaler':                  ['respiratory', 'saba', 'laba', 'sama', 'lama', 'inhaled glucocorticoid'],
  'puffer':                   ['respiratory', 'saba', 'laba', 'sama', 'lama', 'inhaled glucocorticoid'],
  'reliever inhaler':         ['saba', 'sama'],
  'preventer inhaler':        ['inhaled glucocorticoid', 'laba', 'lama'],
  'bronchodilator':           ['saba', 'laba', 'sama', 'lama'],
  'asthma inhaler':           ['saba', 'laba', 'inhaled glucocorticoid'],
  'copd inhaler':             ['laba', 'lama', 'sama', 'saba'],

  // ── Thyroid ───────────────────────────────────────────────────────────────
  'thyroid tablet':           ['thyroid', 'thyroid hormone replacement', 'antithyroid agent'],
  'thyroid pill':             ['thyroid', 'thyroid hormone replacement', 'antithyroid agent'],
  'thyroxine like':           ['thyroid hormone replacement'],

  // ── Heart ─────────────────────────────────────────────────────────────────
  'heart tablet':             ['antiarrhythmic', 'antianginal', 'cardiac glycoside', 'antihypertensive'],
  'heart pill':               ['antiarrhythmic', 'antianginal', 'cardiac glycoside'],
  'heart rate pill':          ['beta blocker', 'antiarrhythmic', 'cardiac glycoside'],
  'angina tablet':            ['antianginal', 'nitrate', 'beta blocker', 'calcium channel blocker'],
  'nitrate':                  ['nitrate'],
  'digoxin like':             ['cardiac glycoside'],

  // ── Laxatives / bowels ────────────────────────────────────────────────────
  'laxative':                 ['aperient', 'stimulant laxative', 'bulk forming laxative', 'osmotic laxative', 'stool softener', 'osmotic bowel prep'],
  'constipation tablet':      ['aperient', 'stimulant laxative', 'bulk forming laxative', 'osmotic laxative', 'stool softener'],
  'bowel tablet':             ['aperient', 'stimulant laxative', 'bulk forming laxative', 'osmotic laxative'],
  'stool softener':           ['stool softener', 'bulk forming laxative'],

  // ── Antihistamines / allergy ──────────────────────────────────────────────
  'antihistamine':            ['antihistamine', 'h1 antihistamine (1st gen)', 'h1 antihistamine (2nd gen)', 'phenothiazine antihistamine'],
  'allergy tablet':           ['allergy', 'antihistamine', 'h1 antihistamine (1st gen)', 'h1 antihistamine (2nd gen)'],
  'hay fever tablet':         ['allergy', 'h1 antihistamine (1st gen)', 'h1 antihistamine (2nd gen)'],
  'hay fever pill':           ['allergy', 'h1 antihistamine (1st gen)', 'h1 antihistamine (2nd gen)'],

  // ── Vitamins / minerals ───────────────────────────────────────────────────
  'vitamin':                  ['vitamin', 'water soluble', 'fat soluble', 'water soluble (b1)', 'water soluble (b2)', 'water soluble (b3)', 'water soluble (b6)', 'water soluble (b9)'],
  'mineral':                  ['mineral', 'macromineral', 'trace element'],
  'supplement':               ['vitamin', 'mineral', 'macromineral', 'trace element', 'water soluble', 'fat soluble'],

  // ── Gout ──────────────────────────────────────────────────────────────────
  'gout tablet':              ['gout', 'xanthine oxidase inhibitor', 'uricosuric'],
  'gout pill':                ['gout', 'xanthine oxidase inhibitor', 'uricosuric'],
  'uric acid tablet':         ['gout', 'xanthine oxidase inhibitor', 'uricosuric'],

  // ── Muscle relaxants ──────────────────────────────────────────────────────
  'muscle relaxant':          ['muscle relaxant', 'gaba b agonist', 'ryanodine antagonist'],
  'muscle tablet':            ['muscle relaxant'],
  'spasm tablet':             ['muscle relaxant', 'antispasmodic', 'gaba b agonist'],

  // ── Bone / osteoporosis ───────────────────────────────────────────────────
  'bone tablet':              ['bone metabolism', 'bisphosphonate', 'bisphosphonate iv', 'rankl inhibitor'],
  'osteoporosis tablet':      ['bone metabolism', 'bisphosphonate', 'bisphosphonate iv', 'rankl inhibitor'],
  'bisphosphonate':           ['bisphosphonate', 'bisphosphonate iv'],

  // ── Erectile dysfunction ──────────────────────────────────────────────────
  'erectile dysfunction':     ['pde5 inhibitor'],
  'erectile tablet':          ['pde5 inhibitor'],
  'viagra like':              ['pde5 inhibitor'],

  // ── ADHD ──────────────────────────────────────────────────────────────────
  'adhd tablet':              ['adhd', 'cns stimulant', 'prodrug stimulant', 'snri (non stimulant)', 'alpha 2 agonist'],
  'attention tablet':         ['adhd', 'cns stimulant', 'prodrug stimulant'],
  'stimulant':                ['cns stimulant', 'prodrug stimulant'],

  // ── Addiction / SUD ───────────────────────────────────────────────────────
  'addiction tablet':         ['addiction', 'sud', 'opioid antagonist', 'partial opioid agonist', 'nicotinic partial agonist', 'aldh inhibitor'],
  'nicotine replacement':     ['nicotinic agonist', 'nicotinic partial agonist'],
  'alcohol tablet':           ['aldh inhibitor', 'opioid antagonist', 'gaba a antagonist'],
  'opioid replacement':       ['partial opioid agonist', 'opioid antagonist'],
};

// ═══════════════════════════════════════════════════════════════════════════
// BROWSER APPLICATION IIFE
// Self-initialises when loaded via <script src> in a browser context.
// The `typeof document` guard prevents execution in Node.js / test runners
// so that the pure utility exports above can be imported without side effects.
// Uses the pure utilities above via closure.
// ═══════════════════════════════════════════════════════════════════════════
if (typeof document !== 'undefined') (() => {
  // ═══════════════════════════════════════════════════════════════════════════
  // 1. ENGINE CONSTANTS & FORMATTING PIPELINE
  // ═══════════════════════════════════════════════════════════════════════════
  const C_FGA = "#2563eb", C_SGA = "#059669", C_LAI = "#0d9488", C_MOOD = "#0891b2", C_AD = "#7c3aed", C_SED = "#6366f1", C_ADJ = "#d97706", C_EMERG = "#e11d48", C_MED = "#475569", C_INFECT = "#ea580c", C_ANALGESIA = "#be123c", C_CV = "#0284c7", C_GI = "#b45309", C_ENDO = "#16a34a", C_NUTRI = "#0891b2";
  const ACCENT_TOKEN_BY_VALUE = new Map([
    [C_FGA, 'fga'],
    [C_SGA, 'sga'],
    [C_LAI, 'lai'],
    [C_MOOD, 'mood'],
    [C_AD, 'ad'],
    [C_SED, 'sed'],
    [C_ADJ, 'adj'],
    [C_EMERG, 'emerg'],
    [C_MED, 'med'],
    [C_INFECT, 'infect'],
    [C_ANALGESIA, 'analgesia'],
    [C_CV, 'cv'],
    [C_GI, 'gi'],
    [C_ENDO, 'endo'],
  ]);
  const accentClass = (accent) => `cg-accent-${ACCENT_TOKEN_BY_VALUE.get(String(accent || '').toLowerCase()) || 'default'}`;
  const withAccentClass = (className, accent) => `${className} ${accentClass(accent)}`;

  const SEC_CLS = {summary:"summary", risk:"risk", dose:"dose", form:"form", ind:"ind", contra:"contra", inter:"inter", mon:"mon", pearl:"pearl", evid:"evid", spec:"spec", sel:"sel", comp:"comp", safe:"safe", src:"src"};
  const SEC_NAV_LABELS = {summary:'Start here', dose:'Dose', form:'Formulation', ind:'Indications', evid:'Mechanism', risk:'Risk Profile', contra:'Contraindications', inter:'Interactions', mon:'Monitor', pearl:'Counsel', spec:'Special Populations', sel:'Best Uses', comp:'Pros & Cons', safe:'Safety', src:'Verify'};
  const SEC_NAV_SHORT_LABELS = {summary:'Start', dose:'Dose', form:'Form', ind:'Indications', evid:'Mechanism', risk:'Risk', contra:'Contra', inter:'Interactions', mon:'Monitor', pearl:'Counsel', spec:'Special', sel:'Best Uses', comp:'Pros & Cons', safe:'Safety', src:'Verify'};
  const SEC_ICONS = {
    summary: `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="2" width="10" height="12" rx="1.5"/><line x1="6" y1="6" x2="10" y2="6"/><line x1="6" y1="9" x2="10" y2="9"/><line x1="6" y1="12" x2="8.5" y2="12"/></svg>`,
    dose:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2l4 4-7 7-4-4z"/><line x1="2" y1="14" x2="4.5" y2="11.5"/><line x1="11.5" y1="1" x2="15" y2="4.5"/><line x1="6.5" y1="6" x2="10" y2="9.5"/></svg>`,
    form:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="5" height="8" rx="2.5"/><rect x="9" y="2" width="5" height="8" rx="2.5"/><line x1="4.5" y1="6" x2="11.5" y2="10"/></svg>`,
    ind:     `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2"/><line x1="8" y1="1" x2="8" y2="3.5"/><line x1="8" y1="12.5" x2="8" y2="15"/><line x1="1" y1="8" x2="3.5" y2="8"/><line x1="12.5" y1="8" x2="15" y2="8"/></svg>`,
    evid:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h4v4l2.5 5H3.5L6 6z"/><line x1="3.5" y1="13" x2="12.5" y2="13"/><line x1="5" y1="11" x2="11" y2="11"/></svg>`,
    risk:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2L2 13h12z"/><line x1="8" y1="6.5" x2="8" y2="9.5"/><circle cx="8" cy="11.5" r="0.6" fill="currentColor" stroke="none"/></svg>`,
    contra:  `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><line x1="4" y1="4" x2="12" y2="12"/></svg>`,
    inter:   `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h9l-3-3m3 3-3 3"/><path d="M14 11H5l3 3m-3-3 3-3"/></svg>`,
    mon:     `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2a5 5 0 0 1 5 5v3H3V7a5 5 0 0 1 5-5z"/><line x1="6" y1="13" x2="10" y2="13"/><line x1="8" y1="13" x2="8" y2="15"/></svg>`,
    pearl:   `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2a4 4 0 0 1 2.5 7l-.5 1.5H6L5.5 9A4 4 0 0 1 8 2z"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="6.5" y1="14" x2="9.5" y2="14"/></svg>`,
    sel:     `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="8 2 9.8 6.5 14.5 7 11 10.2 12.1 14.8 8 12.3 3.9 14.8 5 10.2 1.5 7 6.2 6.5"/></svg>`,
    comp:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="5.5" cy="8" r="4"/><circle cx="10.5" cy="8" r="4"/></svg>`,
    spec:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5" r="3"/><path d="M3 14a5 5 0 0 1 10 0"/></svg>`,
    safe:    `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2l5 2v4c0 3.2-2.5 5.5-5 6.5-2.5-1-5-3.3-5-6.5V4z"/><polyline points="5.5 8 7.5 10 10.5 6"/></svg>`,
    src:     `<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2h9l2 2v10H3z"/><line x1="6" y1="7" x2="11" y2="7"/><line x1="6" y1="10" x2="11" y2="10"/><line x1="6" y1="13" x2="9" y2="13"/></svg>`
  };
  const pearlIconSVG = `<svg class="pearl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
  const copyIconSVG = `<svg aria-hidden="true" focusable="false" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const jumpIconSVG = `<svg aria-hidden="true" focusable="false" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M9 7h8v8"/></svg>`;

  const plainClinicalText = (value) => String(value || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/!!(.*?)!!/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const copyClinicalText = (value) => String(value || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/!!(.*?)!!/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const rowPlainText = (row) => {
    const key = plainClinicalText(row?.key || '');
    const val = plainClinicalText(row?.val || '');
    return key && val ? `${key}: ${val}` : key || val;
  };

  const sourceReviewBadgeHtml = (drug) => {
    const provenance = getDrugProvenance(drug);
    if (!provenance) return '';
    const confidence = provenance.confidence || (provenance.state === 'reviewed' ? 'high' : provenance.state === 'caution' ? 'caution' : 'unknown');
    const confidenceLabel = confidence === 'high' ? 'High confidence' : confidence === 'caution' ? 'Caution' : 'Unverified';
    const checkedAtText = provenance.checkedAtText || provenance.reviewDateText || 'Review date not provided';
    const shortDate = checkedAtText.replace(/^Checked\s+/i, '');
    const title = `${provenance.label || provenance.status || 'Source status'} · ${checkedAtText}`;
    return `<div class="nav-source-row" title="${escHtml(title)}"><span class="nav-source-badge nav-source-${escHtml(provenance.state)}">${escHtml(confidenceLabel)}</span><span class="nav-source-date">${escHtml(shortDate)}</span></div>`;
  };

  const sourceConfidenceLabel = (provenance) => {
    const confidence = provenance?.confidence || (provenance?.state === 'reviewed' ? 'high' : provenance?.state === 'caution' ? 'caution' : 'unknown');
    return confidence === 'high' ? 'High confidence' : confidence === 'caution' ? 'Caution' : 'Unverified';
  };

  const sourceStatusText = (drug) => {
    const provenance = getDrugProvenance(drug);
    const label = provenance?.label || provenance?.status || 'Source status requires review';
    const checkedAtText = provenance?.checkedAtText || provenance?.reviewDateText || 'Review date not provided';
    return `${label} · ${checkedAtText} · ${sourceConfidenceLabel(provenance)}`;
  };

  const renderSourceStatusChip = (drug, extraClass = '') => {
    const provenance = getDrugProvenance(drug);
    if (!provenance) return '';
    const checkedAtText = provenance.checkedAtText || provenance.reviewDateText || 'Review date not provided';
    const shortDate = checkedAtText.replace(/^Checked\s+/i, '');
    const strongLabel = provenance.state === 'missing'
      ? 'Needs source review'
      : provenance.state === 'unknown'
        ? 'Verify source'
        : provenance.state === 'caution'
          ? 'Source caveat'
          : 'Source reviewed';
    const title = `${provenance.label || provenance.status || strongLabel} · ${checkedAtText} · ${sourceConfidenceLabel(provenance)}`;
    const className = extraClass ? `source-status-chip ${extraClass}` : 'source-status-chip';
    const iconPath = provenance.state === 'reviewed'
      ? '<path d="M13.4 4.4 6.7 11.1 3 7.4"/>'
      : provenance.state === 'caution'
        ? '<path d="M8 3.2v5.2"/><path d="M8 12.6h.01"/>'
        : '<path d="M6.2 6a2 2 0 1 1 3.2 1.6c-.86.56-1.4 1.06-1.4 2"/><path d="M8 12.6h.01"/>';
    return `<span class="${escHtml(className)} source-status-chip-${escHtml(provenance.state)}" title="${escHtml(title)}" aria-label="${escHtml(title)}">
      <span class="source-status-chip-icon" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPath}</svg></span>
      <span class="source-status-chip-label">${escHtml(strongLabel)}</span>
      <span class="source-status-chip-meta">${escHtml(shortDate)} · ${escHtml(sourceConfidenceLabel(provenance))}</span>
    </span>`;
  };

  const renderCopyButton = (text, label = 'Copy', extraClass = '') => {
    const value = copyClinicalText(text);
    if (!value) return '';
    const safeLabel = escHtml(label);
    return `<button type="button" class="copy-action ${extraClass}" data-copy-text="${escHtml(value)}" data-copy-label="${safeLabel}" aria-label="${safeLabel}" title="${safeLabel}">${copyIconSVG}</button>`;
  };

  const copyFromButton = (copyBtn) => {
    if (!copyBtn) return;
    const text = copyBtn.getAttribute('data-copy-text') || '';
    const finish = (ok) => {
      const original = copyBtn.getAttribute('data-copy-label') || copyBtn.getAttribute('aria-label') || 'Copy';
      copyBtn.classList.toggle('copied', ok);
      copyBtn.setAttribute('aria-label', ok ? 'Copied' : 'Copy failed');
      copyBtn.setAttribute('title', ok ? 'Copied' : 'Copy failed');
      setTimeout(() => {
        copyBtn.setAttribute('aria-label', original);
        copyBtn.setAttribute('title', original);
        copyBtn.classList.remove('copied');
      }, 1400);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => finish(true)).catch(() => finish(false));
    } else {
      finish(false);
    }
  };

  const getFirstSectionIndex = (drug, sectionTypes) => {
    if (!drug?.sections) return -1;
    return drug.sections.findIndex(sec => sectionTypes.includes(sec.type));
  };

  const getFirstSection = (drug, sectionTypes) => {
    const idx = getFirstSectionIndex(drug, sectionTypes);
    return idx >= 0 ? { section: drug.sections[idx], index: idx } : null;
  };

  const getPriorityRow = (section) => {
    if (!section?.rows?.length) return null;
    const warn = section.rows.find(row => /^\s*(CRITICAL|ABSOLUTE|AVOID|CONTRAINDICATED|DO\s+NOT\s+USE|HIGH|MANDATORY|WARNING|CAUTION)\b/i.test(String(row.val || row.key || '')));
    return warn || section.rows[0];
  };

  const buildClinicalSnapshotItems = (drug) => {
    const items = [];
    const usedTargets = new Set();
    const addFromTask = (label, sectionTypes) => {
      const match = getFirstSection(drug, sectionTypes);
      const row = getPriorityRow(match?.section);
      const text = rowPlainText(row);
      if (match && text) {
        const rowIndex = Math.max(0, match.section.rows.indexOf(row));
        const targetKey = `${match.index}:${rowIndex}`;
        if (usedTargets.has(targetKey)) return;
        usedTargets.add(targetKey);
        items.push({
          label,
          sectionTitle: match.section.title,
          sectionType: match.section.type,
          sectionIndex: match.index,
          rowIndex,
          text,
        });
      }
    };
    addFromTask('Can prescribe?', ['contra', 'safe', 'spec', 'ind']);
    addFromTask('Dose', ['dose', 'form']);
    addFromTask('Avoid', ['risk', 'contra', 'inter', 'safe', 'spec']);
    addFromTask('Monitor', ['mon']);
    return items.slice(0, 4);
  };

  const renderClinicalSnapshot = (drug, extraClass = '') => {
    const items = buildClinicalSnapshotItems(drug);
    if (!items.length) return '';
    const className = withAccentClass(extraClass ? `clinical-brief ${extraClass}` : 'clinical-brief', drug.accent);
    const noteText = [
      drug.name,
      ...items.map(item => `${item.label} - ${item.text}`),
      'Review full section content before prescribing.',
    ].join('\n');
    const itemHtml = items.map(item => `
      <button type="button" class="clinical-brief-item" data-sec-type="${escHtml(item.sectionType)}" data-sec-idx="${item.sectionIndex}" data-brief-sec-type="${escHtml(item.sectionType)}" data-brief-sec-idx="${item.sectionIndex}">
        <span class="clinical-brief-label">${escHtml(item.label)}</span>
        <span class="clinical-brief-text">${escHtml(item.text)}</span>
        <span class="clinical-brief-source">${escHtml(item.sectionTitle)}</span>
      </button>`).join('');
    return `<section class="${escHtml(className)}" aria-label="What matters now">
      <div class="clinical-brief-head">
        <div>
          <div class="clinical-brief-title">What matters now</div>
          <div class="clinical-brief-subtitle">Pulled from existing drug sections. Check full source rows before acting or pasting.</div>
        </div>
        ${renderCopyButton(noteText, 'Copy note', 'clinical-copy')}
      </div>
      <div class="clinical-brief-grid">${itemHtml}</div>
    </section>`;
  };

  const findSectionRow = (drug, matcher) => {
    for (const section of drug.sections || []) {
      for (const row of section.rows || []) {
        const key = plainClinicalText(row?.key || row?.rowKey || '');
        const value = plainClinicalText(row?.val || row?.rowVal || '');
        if (matcher(key, value, section)) return { key, value, section };
      }
    }
    return null;
  };

  const statLabelKey = (label = '') => plainClinicalText(label).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  const findStatByLabels = (drug, labels) => {
    const wanted = labels.map(statLabelKey);
    return (drug.stats || []).find(stat => wanted.includes(statLabelKey(stat.label))) || null;
  };

  const compactClinicalStatValue = (value, { stopBefore = [] } = {}) => {
    let text = plainClinicalText(value)
      .replace(/\s*—\s*/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim();
    for (const marker of stopBefore) {
      const index = text.search(marker);
      if (index > 0) text = text.slice(0, index).trim();
    }
    text = text.replace(/\s*\.$/, '');
    return text.length > 82 ? `${text.slice(0, 79).trim()}...` : text;
  };

  const compactUsualDoseValue = (value) => {
    const text = compactClinicalStatValue(value, { stopBefore: [/\bMax\b/i, /\bAlcohol Abstinence\s*\(/i, /\bRenal Impairment\b/i] })
      .replace(/\s*\(Total\s+[^)]+\)/i, '')
      .replace(/\btablets\b/gi, 'tabs')
      .replace(/\s+/g, ' ')
      .trim();
    const dosePattern = /\b\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?\s*(?:micrograms?|microg|mcg|mg|g|units?|iu|mmol|mL|ml|tabs?|tablets?|caps?|capsules?|puffs?|sprays?|drops?)(?:\s*\/\s*(?:kg|day|dose|week|month|24h|h))?(?:\s*\/\s*day)?/gi;
    const matches = Array.from(text.matchAll(dosePattern), match => match[0]
      .replace(/\s*(?:–|to)\s*/i, '-')
      .replace(/\s*\/\s*/g, '/')
      .replace(/\bmicrograms?\b/i, 'mcg')
      .replace(/\btablets?\b/i, 'tabs')
      .replace(/\bcapsules?\b/i, 'caps')
      .replace(/(\d)(mcg|microg|mg|g|units?|iu|mmol|mL|ml|tabs?|caps?|puffs?|sprays?|drops?)/i, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim());
    const medicationUnit = matches.find(match => /\b(?:mcg|microg|mg|g|units?|iu|mmol)\b/i.test(match));
    const dose = medicationUnit || matches[0] || text;
    return dose.length > 32 ? `${dose.slice(0, 29).trim()}...` : dose;
  };

  const deriveUsualDoseStat = (drug) => {
    const quickRow = getQuickRows(drug).find(row => /usual\s+dose|dose\s*&\s*max|key\s+indication\s+doses/i.test(row.label || ''));
    if (quickRow?.value) {
      const value = compactUsualDoseValue(quickRow.value);
      if (value) return { label: 'Usual Dose', value, cls: '', flag: '' };
    }
    const doseRow = findSectionRow(drug, (key, value, section) =>
      /usual|standard|adult|maintenance|dose/i.test(key) &&
      /mg|microg|mcg|tablet|cap|po|bd|tds|daily|weekly|dose/i.test(value) &&
      section?.type !== 'src'
    );
    return doseRow?.value ? { label: 'Usual Dose', value: compactUsualDoseValue(doseRow.value), cls: '', flag: '' } : null;
  };

  const deriveSectionStat = (drug, label, rowKeyPattern, valueOptions = {}) => {
    const existing = findStatByLabels(drug, [label]);
    if (existing) return existing;
    const row = findSectionRow(drug, (key, value, section) =>
      rowKeyPattern.test(key) && value && section?.type !== 'src'
    );
    return row?.value ? { label, value: compactClinicalStatValue(row.value, valueOptions), cls: '', flag: '' } : null;
  };

  const prescribingStatPriority = [
    ['Max Dose'],
    ['Usual Dose'],
    ['Half-life', 'Half Life'],
    ['Onset'],
    ['Renal Adj.', 'Renal Adjustment', 'Renal Risk', 'Renal Safe'],
    ['Route'],
    ['Freq', 'Frequency', 'Timing'],
    ['QTc Risk', 'Bleeding Risk', 'Sedation', 'Hepatic'],
  ];

  const getPrescribingTopStats = (drug) => {
    const selected = [
      findStatByLabels(drug, ['Max Dose', 'Maximum Dose']) ||
        deriveSectionStat(drug, 'Max Dose', /^max(imum)?\s+dose$/i, { stopBefore: [/\(/] }),
      deriveUsualDoseStat(drug),
      findStatByLabels(drug, ['Half-life', 'Half Life']) ||
        deriveSectionStat(drug, 'Half-life', /^half[-\s]?life$/i, { stopBefore: [/\bHepatic\b/i] }),
      findStatByLabels(drug, ['Onset']) ||
        deriveSectionStat(drug, 'Onset', /^onset$/i, { stopBefore: [/\bto achieve\b/i, /\bfor clinical\b/i] }),
    ].filter(Boolean);

    const selectedLabels = new Set(selected.map(stat => statLabelKey(stat.label)));
    for (const labelGroup of prescribingStatPriority.slice(4)) {
      const stat = findStatByLabels(drug, labelGroup);
      if (!stat || selectedLabels.has(statLabelKey(stat.label))) continue;
      selected.push(stat);
      selectedLabels.add(statLabelKey(stat.label));
      if (selected.length >= 4) break;
    }
    for (const stat of drug.stats || []) {
      if (selected.length >= 4) break;
      const key = statLabelKey(stat.label);
      if (selectedLabels.has(key)) continue;
      selected.push(stat);
      selectedLabels.add(key);
    }
    return selected.slice(0, 4);
  };

  const renderTopStats = (drug) => getPrescribingTopStats(drug).map(stat => {
    const isFlagged = ['hi', 'warn', 'flagged'].includes(stat.cls) || ['hi', 'warn'].includes(stat.flag);
    const flagClass = isFlagged ? ' flagged' : '';
    const valueClass = stat.cls && !['flagged'].includes(stat.cls) ? ` ${stat.cls}` : '';
    return `
      <div class="${escHtml(withAccentClass(`stat-item${flagClass}`, drug.accent))}">
        <div class="stat-label">${escHtml(stat.label)}</div>
        <div class="stat-value${valueClass}">${escHtml(stat.value)}</div>
      </div>`;
  }).join('');

  const getQuickRows = (drug) => Array.isArray(drug?.quick)
    ? drug.quick.filter(q => q && (q.label || q.value))
    : [];

  const prescribingCheckPlainText = (drug, alerts = []) => {
    if (!drug) return '';
    const provenance = getDrugProvenance(drug);
    const rows = getQuickRows(drug).map(q => `${plainClinicalText(q.label)}: ${plainClinicalText(q.value)}`.trim()).filter(Boolean);
    const patientRows = alerts.length
      ? alerts.slice(0, 8).map(alert => `${plainClinicalText(alert.label || alert.factor)}: ${plainClinicalText(alert.text.replace(/^.*?—\s*/, ''))} (${plainClinicalText(alert.rowReference || alert.sectionTitle || 'source row')})`)
      : ['No active patient-context matches.'];
    return [
      `${drug.name} - Prescribing check`,
      `Source status: ${plainClinicalText(provenance.label || provenance.status)}; ${plainClinicalText(provenance.checkedAtText || provenance.reviewDateText)}; confidence ${plainClinicalText(provenance.confidence || 'unknown')}`,
      '',
      'Quick prescribing rows:',
      ...(rows.length ? rows : ['No quick prescribing rows available.']),
      '',
      'Patient-context matches:',
      ...patientRows,
      '',
      'Local review aid only. Review full sections before prescribing.',
    ].join('\n');
  };

  const renderQuickPrescribingRows = (drug) => getQuickRows(drug).map(q =>
    `<div class="quick-prescribing-row">
      <div class="quick-prescribing-row-label"><span>${escHtml(q.label)}</span></div>
      <div class="quick-prescribing-row-content">
        <div class="quick-prescribing-row-value">${formatClinicalText(q.value, "quick")}</div>
        ${renderCopyButton(`${q.label}: ${q.value}`, `Copy ${q.label}`, 'cell-copy quick-prescribing-copy')}
      </div>
    </div>`
  ).join("");

  const renderQuickPrescribingLauncher = (drug) => {
    const rows = getQuickRows(drug);
    if (!rows.length) return '';
    const highlights = rows.slice(0, 3).map(q =>
      `<span class="quick-launch-chip">${escHtml(q.label)}</span>`
    ).join('');
    return `<section class="${escHtml(withAccentClass('quick-prescribing-launch', drug.accent))}" aria-label="Quick prescribing card">
      <button type="button" class="quick-prescribing-open" data-action="open-quick-prescribing" aria-haspopup="dialog" aria-expanded="false" aria-controls="quickPrescribingPanel">
        <span class="quick-launch-icon" aria-hidden="true">${jumpIconSVG}</span>
        <span class="quick-launch-main">
          <span class="quick-launch-kicker">Prescribing</span>
          <span class="quick-launch-title">Quick prescribing</span>
        </span>
        ${renderSourceStatusChip(drug, 'quick-launch-source-chip source-status-chip-compact')}
        <span class="quick-launch-meta" aria-hidden="true">${highlights}</span>
      </button>
    </section>`;
  };

  const renderStatsStrip = (drug, statsHTML) => {
    if (!statsHTML) return '';
    return `<div class="${escHtml(withAccentClass('stats-bar drug-stats-strip', drug.accent))}"><div class="stats-inner">${statsHTML}</div></div>`;
  };

  const renderPatientAlertRegion = () => `
    <div id="patientAlertRegion" class="patient-alert-region clinical-patient-alert-region" hidden>
      <div id="patientAlertBanner" class="patient-alert-banner" hidden></div>
    </div>`;

  const renderDecisionPanel = (drug, siblings = []) => {
    return `<aside class="${escHtml(withAccentClass('decision-panel', drug.accent))}" aria-label="Clinical decision summary">
      <div class="decision-important-column" aria-label="Important support actions">
        ${renderQuickPrescribingLauncher(drug)}
      </div>
      ${renderDrugSupportStack(drug, siblings, 'sidebar')}
    </aside>`;
  };

  const APP_GUIDE_CONTENT = [
    {
      icon: 'search',
      action: 'search',
      title: 'Find a medicine',
      text: 'Search by medicine, class, mechanism, or indication.',
      actionLabel: 'Open search',
    },
    {
      icon: 'review',
      action: 'sections',
      title: 'Review the page',
      text: 'Jump to dosing, safety, monitoring, interactions, and sources.',
      actionLabel: 'View sections',
    },
    {
      icon: 'context',
      action: 'context',
      title: 'Use context carefully',
      text: 'Highlights are temporary. Do not enter identifiers.',
      actionLabel: 'Patient context',
    },
    {
      icon: 'favourite',
      action: 'favourites',
      title: 'Save and compare',
      text: 'Favourite frequent medicines. Compare up to three.',
      actionLabel: 'Open favourites',
    },
    {
      icon: 'copy',
      action: 'copy',
      title: 'Copy safely',
      text: 'Copied text is a draft. Review before pasting.',
      actionLabel: 'Copy guidance',
    },
  ];

  const GUIDE_STATUS = [
    { icon: 'shield', title: 'Local reference', text: 'Data remains on this device.' },
    { icon: 'clock', title: 'Temporary context', text: 'Highlights are not saved.' },
    { icon: 'check', title: 'Review before pasting', text: 'Copied text is a draft.' },
  ];

  const guideIconSvg = (icon) => {
    const attrs = 'aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"';
    const paths = {
      search: '<circle cx="10.8" cy="10.8" r="6.4"/><path d="m16 16 4 4"/>',
      review: '<path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V5a1.5 1.5 0 0 1 1-1.5Z"/><path d="M14 3.5V8h4"/><path d="M9 12h6M9 16h5"/>',
      context: '<path d="M12 12.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/><path d="M5.2 20.2a6.8 6.8 0 0 1 13.6 0"/>',
      favourite: '<path d="m12 3.7 2.35 4.75 5.25.77-3.8 3.7.9 5.22L12 15.67l-4.7 2.47.9-5.22-3.8-3.7 5.25-.77L12 3.7Z"/>',
      copy: '<rect x="8" y="8" width="11" height="13" rx="2"/><path d="M5 16V5.8C5 4.8 5.8 4 6.8 4H15"/>',
      shield: '<path d="M12 3.2 19 6v5.2c0 4.2-2.8 7.8-7 9.6-4.2-1.8-7-5.4-7-9.6V6l7-2.8Z"/><path d="m8.8 12.1 2.1 2.1 4.5-4.7"/>',
      clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8V12l3 2"/>',
      check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.4 12.2 2.4 2.4 4.8-5"/>',
    };
    return `<svg ${attrs}>${paths[icon] || paths.check}</svg>`;
  };

  const renderUserGuideLauncher = (drug) => `
    <section class="${escHtml(withAccentClass('user-guide-launch-panel', drug?.accent || '#4338ca'))}" aria-label="User guide">
      <button type="button" class="user-guide-open" data-action="open-user-guide" aria-haspopup="dialog" aria-expanded="false" aria-controls="userGuidePanel">
        <span class="user-guide-launch-title">User guide</span>
      </button>
    </section>`;

  const normalizeName = (value) => String(value || "").trim().toLowerCase();

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. STATE & CORE LOGIC
  // ═══════════════════════════════════════════════════════════════════════════
  let currentDrug = null;
  let sidebarCache = [];
  let searchDebounce = null;
  let paletteFocusTimer = null;
  let paletteSeedTimer = null;
  let headerObserver = null;
  let headerScrollRaf = null;
  let stickyHeaderCompact = false;
  let scrollTopControl = null;
  let mobileFabClearanceRoot = null;
  let mobileFabClearanceTarget = null;
  let sectionObserver = null;
  let sectionNavScrollCleanup = null;
  let sectionNavScrollTimer = null;
  let sectionNavSettleTimer = null;
  let sectionNavUpdate = null;
  let sectionNavActivate = null;
  let sectionNavNavigate = null;
  let sectionNavCancelPending = null;
  let sectionNavPendingTargetId = null;
  let collapseAllUpdate = null;
  let isInitialized = false;
  let focusedPaletteIndex = -1;
  let activeChip = 'All';
  let activeClassFilter = null;
  let activeTaskFilter = 'all';
  const drugMap = new Map();
  const drugFullCache = new Map();
  const DRUG_CACHE_MAX = 50;
  const DOM = {};
  let indicationIndex = new Map();
  // Matches the ≤360px CSS stacked-view breakpoint; used by syncStackedToggleUI
  // and syncForceStack to auto-apply .cv-stacked without duplicating CSS rules.
  const narrowMQ = window.matchMedia('(max-width: 360px)');

  const PALETTE_TASK_FILTERS = [
    { id: 'all', label: 'All', sectionTypes: null },
    { id: 'safety', label: 'Safety', sectionTypes: ['contra', 'risk', 'safe', 'spec'] },
    { id: 'dosing', label: 'Dosing', sectionTypes: ['dose', 'form'] },
    { id: 'monitoring', label: 'Monitoring', sectionTypes: ['mon'] },
    { id: 'interactions', label: 'Interactions', sectionTypes: ['inter'] },
    { id: 'sources', label: 'Sources', sectionTypes: ['src'] },
  ];
  let mechanismIndex = new Map(); // normalized class/subclass phrase → Set of drug IDs

  const STICKY_HEADER_ENTER_SCROLL = 10;
  const STICKY_HEADER_EXIT_SCROLL = 2;

  const IND_STOP_WORDS = new Set([
    'for','and','or','the','a','an','in','of','to','by','as','is','are','was',
    'be','at','on','with','due','from','no','not','use','used','its','this',
    'that','may','when','via','per','up','mg','iv','po','sc','im',
  ]);

  const setStickyHeaderScrolled = (scrolled) => {
    stickyHeaderCompact = !!scrolled;
    const header = document.getElementById('stickyHeader');
    if (header && header.classList.contains('scrolled') !== stickyHeaderCompact) {
      header.classList.toggle('scrolled', stickyHeaderCompact);
    }
    const nav = document.getElementById('sectionNav');
    if (nav && nav.classList.contains('scrolled') !== stickyHeaderCompact) {
      nav.classList.toggle('scrolled', stickyHeaderCompact);
    }
  };

  const getScrollTopControl = () => {
    if (scrollTopControl?.isConnected) return scrollTopControl;
    scrollTopControl = document.getElementById('scrollTopBtn');
    return scrollTopControl;
  };

  const syncStickyHeaderScrolled = () => {
    headerScrollRaf = null;
    const scrollTop = DOM.main ? DOM.main.scrollTop : 0;
    const shouldCompact = stickyHeaderCompact
      ? scrollTop > STICKY_HEADER_EXIT_SCROLL
      : scrollTop > STICKY_HEADER_ENTER_SCROLL;
    setStickyHeaderScrolled(shouldCompact);
    getScrollTopControl()?.classList.toggle('visible', scrollTop > 400);
    syncMobileFabClearance();
  };

  const scheduleStickyHeaderSync = () => {
    if (headerScrollRaf !== null) return;
    headerScrollRaf = requestAnimationFrame(syncStickyHeaderScrolled);
  };

  let _prevFocused = null;
  let favouritesPrevFocused = null;
  let quickPrescribingPrevFocused = null;
  let userGuidePrevFocused = null;

  const legacyIdAliases = new Map();

  const STORAGE = { favs: 'cg_favs', recents: 'cg_recent' };

  const readStoredList = (key) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(parsed)) throw new Error('Expected an array');
      return parsed.filter(id => typeof id === 'string');
    } catch (error) {
      localStorage.removeItem(key);
      console.warn(`Clinical Drug Guide reset invalid ${key} storage`, error);
      return [];
    }
  };

  const writeStoredList = (key, ids) => {
    localStorage.setItem(key, JSON.stringify(Array.from(new Set(ids))));
  };

  const resolveDrugId = (id) => {
    if (!id) return "";
    if (drugMap.has(id)) return id;
    return legacyIdAliases.get(id) || id;
  };

  const getDrugById = (id) => drugMap.get(resolveDrugId(id));

  const getStoredDrugIds = (key) => {
    const rawIds = readStoredList(key);
    const ids = Array.from(new Set(rawIds.map(resolveDrugId).filter(id => drugMap.has(id))));
    if (ids.length !== rawIds.length || ids.some((id, i) => id !== rawIds[i])) writeStoredList(key, ids);
    return ids;
  };

  const getFavs = () => getStoredDrugIds(STORAGE.favs);
  const toggleFav = (id) => {
    const canonicalId = resolveDrugId(id);
    const favs = getFavs();
    const idx = favs.indexOf(canonicalId);
    if (idx >= 0) favs.splice(idx, 1); else favs.unshift(canonicalId);
    writeStoredList(STORAGE.favs, favs);
    return favs.includes(canonicalId);
  };

  const getRecents = () => getStoredDrugIds(STORAGE.recents);
  const addRecent = (id) => {
    const canonicalId = resolveDrugId(id);
    if (!drugMap.has(canonicalId)) return;
    const r = getRecents().filter(x => x !== canonicalId);
    r.unshift(canonicalId);
    writeStoredList(STORAGE.recents, r.slice(0, 5));
  };

  const normalizeDatabase = (database) => {
    const nameCounts = database.reduce((acc, d) => {
      const key = normalizeName(d.name);
      acc.set(key, (acc.get(key) || 0) + 1);
      return acc;
    }, new Map());
    return database.map(d => ({
      ...d,
      id: d.slug,
      variantLabel: (nameCounts.get(normalizeName(d.name)) || 0) > 1 ? (d.tag || d.subclass || d.category) : ""
    }));
  };

  const getFocusableElements = (root) => {
    if (!root) return [];
    return Array.from(root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter(el => !el.disabled && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden');
  };

  const focusDialogTarget = (dialog, target) => {
    const applyFocus = () => {
      if (!dialog || dialog.getAttribute('aria-hidden') === 'true') return;
      const next = target || getFocusableElements(dialog)[0];
      if (next && !dialog.contains(document.activeElement)) next.focus?.({ preventScroll: true });
    };
    applyFocus();
    requestAnimationFrame(applyFocus);
    setTimeout(applyFocus, 30);
  };

  const focusTrapTarget = (target) => {
    target?.focus?.({ preventScroll: true });
    setTimeout(() => target?.focus?.({ preventScroll: true }), 0);
  };

  const getDrugFromHash = () => {
    const rawHash = decodeHashFragment(location.hash);
    if (!rawHash || rawHash.startsWith('compare=')) return null;
    return getDrugById(rawHash);
  };

  const getCompareSlugsFromHash = () => {
    const rawHash = decodeHashFragment(location.hash);
    if (!rawHash.startsWith('compare=')) return null;
    return rawHash.slice('compare='.length).split(',').map(s => s.trim()).filter(Boolean);
  };

  const syncCompareHash = (mode = 'push') => {
    const slugs = compareList.map(id => {
      const d = getDrugById(id);
      return d ? (d.slug || d.id) : id;
    });
    const nextHash = `#compare=${slugs.join(',')}`;
    if (location.hash === nextHash) return;
    const method = mode === 'replace' ? 'replaceState' : 'pushState';
    history[method]({ compare: slugs }, '', nextHash);
  };

  const restoreDrugHash = () => {
    const nextHash = currentDrug ? `#${currentDrug.id}` : (location.pathname + location.search);
    history.replaceState(currentDrug ? { drugId: currentDrug.id } : {}, '', nextHash);
  };

  const syncHashForDrug = (drug, mode = 'push') => {
    if (mode === 'none') return;
    const nextHash = `#${drug.id}`;
    if (location.hash === nextHash) return;
    const method = mode === 'replace' ? 'replaceState' : 'pushState';
    history[method]({ drugId: drug.id }, '', nextHash);
  };

  const makeNavItemHtml = (d, isCurrent) =>
    `<button type="button" class="${escHtml(withAccentClass(`nav-item${isCurrent ? ' active' : ''}`, d.accent))}" data-id="${escHtml(d.id)}"${isCurrent ? ' aria-current="true"' : ''}><div class="nav-dot"></div><div class="nav-name-wrap"><div class="nav-name">${escHtml(d.name)}${d.variantLabel ? ` <span class="nav-variant">(${escHtml(d.variantLabel)})</span>` : ''}</div><div class="nav-sub">${escHtml(d.subclass)}</div>${sourceReviewBadgeHtml(d)}</div><div class="nav-tag">${escHtml(d.tag)}</div></button>`;

  // snippetHtml must already be HTML-safe (escaped + optional <mark> tags injected).
  const makeIndicationNavItemHtml = (d, isCurrent, snippetHtml) =>
    `<button type="button" class="${escHtml(withAccentClass(`nav-item${isCurrent ? ' active' : ''}`, d.accent))}" data-id="${escHtml(d.id)}"${isCurrent ? ' aria-current="true"' : ''}><div class="nav-dot"></div><div class="nav-name-wrap"><div class="nav-name">${escHtml(d.name)}${d.variantLabel ? ` <span class="nav-variant">(${escHtml(d.variantLabel)})</span>` : ''}</div><div class="nav-sub">${escHtml(d.subclass)}</div>${sourceReviewBadgeHtml(d)}${snippetHtml ? `<div class="nav-ind-snippet">${snippetHtml}</div>` : ''}</div><div class="nav-tag">${escHtml(d.tag)}</div></button>`;

  const renderRecents = () => {
    const ids = getRecents().filter(id => drugMap.has(id) && (!currentDrug || currentDrug.id !== id));
    const el = document.getElementById('recentGroup');
    if (!el) return;
    if (!ids.length) {
      el.querySelector('.recent-items').innerHTML = '';
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.querySelector('.recent-items').innerHTML = ids.map(id => {
      const d = drugMap.get(id);
      return makeNavItemHtml(d, currentDrug && currentDrug.id === id);
    }).join('');
  };

  const renderFavs = () => {
    const ids = getFavs().filter(id => drugMap.has(id));
    const el = document.getElementById('favsGroup');
    if (!el) return;
    if (!ids.length) {
      el.querySelector('.favs-items').innerHTML = '';
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.querySelector('.favs-items').innerHTML = ids.map(id => {
      const d = drugMap.get(id);
      return makeNavItemHtml(d, currentDrug && currentDrug.id === id);
    }).join('');
  };

  const getFavouriteDrugs = () => getFavs()
    .map(id => drugMap.get(id))
    .filter(Boolean);

  const renderFavouritesButton = () => {
    if (!DOM.favouritesBtn) return;
    const count = getFavouriteDrugs().length;
    const countText = String(count);
    DOM.favouritesBtn.classList.toggle('has-favourites', count > 0);
    DOM.favouritesBtn.setAttribute('aria-label', count === 1 ? 'Show 1 favourite medication' : `Show ${count} favourite medications`);
    if (DOM.favouritesBtnCount) {
      DOM.favouritesBtnCount.textContent = countText;
      DOM.favouritesBtnCount.setAttribute('aria-label', count === 1 ? '1 favourite medication' : `${countText} favourite medications`);
    }
  };

  const favouriteSearchText = (drug) =>
    `${drug.name} ${drug.class} ${drug.subclass} ${drug.category} ${drug.tag} ${drug.variantLabel || ''}`.toLowerCase();

  const makeFavouriteItemHtml = (drug) =>
    `<div class="${escHtml(withAccentClass(`favourite-item${currentDrug && currentDrug.id === drug.id ? ' active' : ''}`, drug.accent))}" role="listitem">
      <button type="button" class="favourite-open" data-id="${escHtml(drug.id)}" aria-label="Open ${escHtml(drug.name)}">
        <span class="favourite-dot" aria-hidden="true"></span>
        <span class="favourite-main">
          <span class="favourite-name">${escHtml(drug.name)}${drug.variantLabel ? ` <span class="favourite-variant">(${escHtml(drug.variantLabel)})</span>` : ''}</span>
          <span class="favourite-meta">${escHtml(drug.subclass || drug.class || drug.category || '')}</span>
        </span>
        <span class="favourite-tag">${escHtml(drug.tag || drug.category || '')}</span>
      </button>
      <button type="button" class="favourite-remove" data-id="${escHtml(drug.id)}" aria-label="Remove ${escHtml(drug.name)} from favourites" title="Remove from favourites">
        <svg aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
      </button>
    </div>`;

  const renderFavouritesPanel = () => {
    if (!DOM.favouritesList || !DOM.favouritesEmpty) return;
    const all = getFavouriteDrugs();
    const term = (DOM.favouritesSearch?.value || '').trim().toLowerCase();
    const filtered = term ? all.filter(drug => favouriteSearchText(drug).includes(term)) : all;
    const hasSaved = all.length > 0;
    const hasVisible = filtered.length > 0;

    DOM.favouritesList.innerHTML = hasVisible ? filtered.map(makeFavouriteItemHtml).join('') : '';
    DOM.favouritesList.hidden = !hasVisible;
    DOM.favouritesEmpty.hidden = hasVisible;
    DOM.favouritesEmpty.classList.toggle('is-filter-empty', hasSaved && !hasVisible);

    const title = DOM.favouritesEmpty.querySelector('.favourites-empty-title');
    const copy = DOM.favouritesEmpty.querySelector('.favourites-empty-copy');
    if (title && copy) {
      if (!hasSaved) {
        title.textContent = 'No favourites yet';
        copy.textContent = 'Use the star on a medication page to keep frequently used medicines within reach on this device.';
      } else {
        title.textContent = 'No favourites match';
        copy.textContent = 'Clear or change the filter to see saved medicines.';
      }
    }

    if (DOM.favouritesSummary) {
      if (!hasSaved) DOM.favouritesSummary.textContent = 'No favourites saved';
      else if (term) DOM.favouritesSummary.textContent = `${filtered.length} of ${all.length} shown`;
      else DOM.favouritesSummary.textContent = all.length === 1 ? '1 favourite saved' : `${all.length} favourites saved`;
    }
  };

  const syncFavouriteSurfaces = () => {
    const favs = getFavs();
    renderFavouritesButton();
    renderFavs();
    if (DOM.favouritesPanel?.classList.contains('open')) renderFavouritesPanel();
    document.querySelectorAll('.fav-btn[data-id]').forEach(btn => {
      const isFav = favs.includes(resolveDrugId(btn.getAttribute('data-id')));
      btn.classList.toggle('active', isFav);
      btn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
      btn.setAttribute('aria-label', isFav ? 'Remove from favourites' : 'Add to favourites');
      btn.setAttribute('title', isFav ? 'Remove from favourites' : 'Add to favourites');
      const starSvg = btn.querySelector('svg');
      if (starSvg) starSvg.setAttribute('fill', isFav ? 'currentColor' : 'none');
    });
  };

  const closeFavouritesPanel = ({ restoreFocus = true } = {}) => {
    if (!DOM.favouritesPanel) return;
    DOM.favouritesPanel.classList.remove('open');
    DOM.favouritesPanel.setAttribute('aria-hidden', 'true');
    DOM.favouritesPanel.setAttribute('inert', '');
    DOM.favouritesBtn?.setAttribute('aria-expanded', 'false');
    setBodyOverflow(false);
    if (DOM.favouritesSearch) DOM.favouritesSearch.value = '';
    if (restoreFocus) {
      const fallback = DOM.favouritesBtn;
      const target = favouritesPrevFocused && favouritesPrevFocused !== document.body ? favouritesPrevFocused : fallback;
      try { target?.focus(); } catch (_) { fallback?.focus(); }
    }
    favouritesPrevFocused = null;
  };

  const openFavouritesPanel = () => {
    if (!DOM.favouritesPanel) return;
    closeMobileFabAll({ restoreFocus: false });
    favouritesPrevFocused = document.activeElement;
    if (DOM.palette?.classList.contains('open')) closePalette();
    if (DOM.userGuidePanel?.classList.contains('open')) closeUserGuidePanel({ restoreFocus: false });
    DOM.favouritesPanel.classList.add('open');
    DOM.favouritesPanel.setAttribute('aria-hidden', 'false');
    DOM.favouritesPanel.removeAttribute('inert');
    DOM.favouritesBtn?.setAttribute('aria-expanded', 'true');
    if (DOM.favouritesSearch) DOM.favouritesSearch.value = '';
    renderFavouritesPanel();
    setBodyOverflow(true);
    const initialFavouritesFocus = DOM.favouritesSearch && getFavouriteDrugs().length
      ? DOM.favouritesSearch
      : (document.getElementById('favouritesPanelClose') || DOM.favouritesPanelClose);
    focusDialogTarget(DOM.favouritesPanel, initialFavouritesFocus);
  };

  const getFavouritesFocusables = () => getFocusableElements(DOM.favouritesPanel);

  const closeQuickPrescribingPanel = ({ restoreFocus = true } = {}) => {
    if (!DOM.quickPrescribingPanel) return;
    DOM.quickPrescribingPanel.classList.remove('open');
    DOM.quickPrescribingPanel.setAttribute('aria-hidden', 'true');
    DOM.quickPrescribingPanel.setAttribute('inert', '');
    setBodyOverflow(false);
    const opener = document.querySelector('[data-action="open-quick-prescribing"]');
    opener?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      const target = quickPrescribingPrevFocused && quickPrescribingPrevFocused !== document.body
        ? quickPrescribingPrevFocused
        : opener;
      try { target?.focus(); } catch (_) { opener?.focus(); }
    }
    quickPrescribingPrevFocused = null;
  };

  const renderQuickPrescribingPanel = (drug) => {
    if (!DOM.quickPrescribingHeader || !DOM.quickPrescribingBody) return false;
    const rows = getQuickRows(drug);
    if (!drug || !rows.length) return false;
    const copyText = prescribingCheckPlainText(drug, getCurrentPatientAlerts());
    setStyleText(DOM.quickPrescribingPanel, `--accent:${drug.accent || '#4338ca'}`);
    DOM.quickPrescribingHeader.innerHTML = `
      <div class="quick-prescribing-head-main">
        <div class="quick-prescribing-kicker">Rapid reference</div>
        <div class="quick-prescribing-title">${escHtml(drug.name)}</div>
        <div class="quick-prescribing-subtitle">${escHtml(drug.category)} · ${escHtml(drug.class)}${drug.subclass ? ` / ${escHtml(drug.subclass)}` : ''}</div>
      </div>
      <div class="quick-prescribing-head-actions">
        <span class="quick-prescribing-badge">Quick prescribing</span>
        ${renderSourceStatusChip(drug, 'quick-prescribing-source-chip')}
        ${renderCopyButton(copyText, 'Copy prescribing check', 'quick-prescribing-copy-card')}
        <button id="quickPrescribingClose" class="quick-prescribing-close" type="button" aria-label="Close quick prescribing card">×</button>
      </div>`;
    DOM.quickPrescribingBody.innerHTML = `
      <div class="quick-prescribing-grid">${renderQuickPrescribingRows(drug)}</div>
      <div class="quick-prescribing-safety">Local rapid reference only. Not a recommendation. Review the full medication sections before prescribing. Review before pasting into the medical record.</div>`;
    DOM.quickPrescribingHeader.querySelector('#quickPrescribingClose')?.addEventListener('click', () => closeQuickPrescribingPanel());
    return true;
  };

  const openQuickPrescribingPanel = () => {
    if (!DOM.quickPrescribingPanel || !currentDrug) return;
    if (!renderQuickPrescribingPanel(currentDrug)) return;
    closeMobileFabAll({ restoreFocus: false });
    quickPrescribingPrevFocused = document.activeElement;
    if (DOM.palette?.classList.contains('open')) closePalette();
    if (DOM.favouritesPanel?.classList.contains('open')) closeFavouritesPanel({ restoreFocus: false });
    if (DOM.userGuidePanel?.classList.contains('open')) closeUserGuidePanel({ restoreFocus: false });
    if (compareViewOpen) closeCompareView();
    DOM.quickPrescribingPanel.classList.add('open');
    DOM.quickPrescribingPanel.setAttribute('aria-hidden', 'false');
    DOM.quickPrescribingPanel.removeAttribute('inert');
    setBodyOverflow(true);
    document.querySelector('[data-action="open-quick-prescribing"]')?.setAttribute('aria-expanded', 'true');
    focusDialogTarget(DOM.quickPrescribingPanel, getFocusableElements(DOM.quickPrescribingPanel)[0]);
  };

  const getQuickPrescribingFocusables = () => getFocusableElements(DOM.quickPrescribingPanel);

  const renderUserGuidePanel = () => {
    if (!DOM.userGuideHeader || !DOM.userGuideBody) return false;
    DOM.userGuideHeader.innerHTML = `
      <div class="user-guide-head-main">
        <div class="user-guide-kicker">App guide</div>
        <div class="user-guide-title">Clinical Drug Guide</div>
        <div class="user-guide-subtitle">Search, review, compare, and copy safely during ward work.</div>
      </div>
      <button id="userGuideClose" class="user-guide-close" type="button" aria-label="Close user guide">×</button>`;

    const guideStatus = GUIDE_STATUS.map(item => `
      <div class="user-guide-status-item">
        <span class="user-guide-status-icon">${guideIconSvg(item.icon)}</span>
        <span class="user-guide-status-copy">
          <span class="user-guide-status-title">${escHtml(item.title)}</span>
          <span class="user-guide-status-text">${escHtml(item.text)}</span>
        </span>
      </div>`).join('');

    const guideRows = APP_GUIDE_CONTENT.map(item => `
      <article class="user-guide-item" data-guide-card="${escHtml(item.action)}">
        <span class="user-guide-item-icon">${guideIconSvg(item.icon)}</span>
        <span class="user-guide-item-index" aria-hidden="true">${APP_GUIDE_CONTENT.indexOf(item) + 1}</span>
        <span class="user-guide-item-main">
          <span class="user-guide-item-title">${escHtml(item.title)}</span>
          <span class="user-guide-item-text">${escHtml(item.text)}</span>
        </span>
        <button type="button" class="user-guide-item-action" data-guide-action="${escHtml(item.action)}" aria-label="${escHtml(item.actionLabel)}">
          <span>${escHtml(item.actionLabel)}</span>
          <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </article>`).join('');

    DOM.userGuideBody.innerHTML = `
      <div class="user-guide-status-strip" aria-label="Guide safety notes">
        ${guideStatus}
      </div>
      <div class="user-guide-layout site-guide-layout">
        ${guideRows}
      </div>
      <div class="user-guide-note">
        <span class="user-guide-note-icon" aria-hidden="true">${guideIconSvg('shield')}</span>
        <span>
          <strong>For local clinical use only</strong>
          Do not enter patient identifiers. Patient context is temporary and not saved. Always review copied text before clinical use.
        </span>
      </div>`;
    DOM.userGuideHeader.querySelector('#userGuideClose')?.addEventListener('click', () => closeUserGuidePanel());
    DOM.userGuideBody.querySelectorAll('[data-guide-action]').forEach(button => {
      button.addEventListener('click', () => handleUserGuideAction(button.getAttribute('data-guide-action') || ''));
    });
    return true;
  };

  const runAfterUserGuideClose = (callback) => {
    closeUserGuidePanel({ restoreFocus: false });
    setTimeout(callback, 80);
  };

  const scrollGuideTargetIntoView = (selector) => {
    const targets = Array.from(document.querySelectorAll(selector));
    const target = targets.find((el) => {
      const box = el.getBoundingClientRect();
      const computedStyle = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && computedStyle.display !== 'none' && computedStyle.visibility !== 'hidden';
    }) || targets[0];
    if (target && DOM.main) {
      target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      if (target instanceof HTMLElement) target.focus?.({ preventScroll: true });
    }
  };

  const handleUserGuideAction = (action) => {
    if (!action) return;
    if (action === 'search') {
      runAfterUserGuideClose(() => openPalette());
      return;
    }
    if (action === 'context') {
      runAfterUserGuideClose(() => document.getElementById('patientBtn')?.click());
      return;
    }
    if (action === 'favourites') {
      runAfterUserGuideClose(() => DOM.favouritesBtn?.click());
      return;
    }
    if (action === 'sections') {
      runAfterUserGuideClose(() => scrollGuideTargetIntoView('#sectionNav'));
      return;
    }
    if (action === 'copy') {
      runAfterUserGuideClose(() => scrollGuideTargetIntoView('.clinical-brief, .quick-prescribing-launch, .section'));
    }
  };

  const closeUserGuidePanel = ({ restoreFocus = true } = {}) => {
    if (!DOM.userGuidePanel) return;
    DOM.userGuidePanel.classList.remove('open');
    DOM.userGuidePanel.setAttribute('aria-hidden', 'true');
    DOM.userGuidePanel.setAttribute('inert', '');
    setBodyOverflow(false);
    const opener = document.querySelector('[data-action="open-user-guide"]');
    opener?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      const target = userGuidePrevFocused && userGuidePrevFocused !== document.body ? userGuidePrevFocused : opener;
      try { target?.focus(); } catch (_) { opener?.focus(); }
    }
    userGuidePrevFocused = null;
  };

  const openUserGuidePanel = () => {
    if (!DOM.userGuidePanel) return;
    if (!renderUserGuidePanel()) return;
    closeMobileFabAll({ restoreFocus: false });
    userGuidePrevFocused = document.activeElement;
    if (DOM.palette?.classList.contains('open')) closePalette();
    if (DOM.favouritesPanel?.classList.contains('open')) closeFavouritesPanel({ restoreFocus: false });
    if (DOM.quickPrescribingPanel?.classList.contains('open')) closeQuickPrescribingPanel({ restoreFocus: false });
    if (compareViewOpen) closeCompareView();
    DOM.userGuidePanel.classList.add('open');
    DOM.userGuidePanel.setAttribute('aria-hidden', 'false');
    DOM.userGuidePanel.removeAttribute('inert');
    setBodyOverflow(true);
    document.querySelector('[data-action="open-user-guide"]')?.setAttribute('aria-expanded', 'true');
    focusDialogTarget(DOM.userGuidePanel, getFocusableElements(DOM.userGuidePanel)[0]);
  };

  const getUserGuideFocusables = () => getFocusableElements(DOM.userGuidePanel);

  // Filter the recents and favs pinned sections to match a live search term.
  const filterPinnedGroups = (searchTerm) => {
    const term = searchTerm.trim().toLowerCase();
    ['recentGroup', 'favsGroup'].forEach(groupId => {
      const group = document.getElementById(groupId);
      if (!group || group.hidden) return;
      let anyVisible = false;
      group.querySelectorAll('.nav-item').forEach(btn => {
        const id = btn.getAttribute('data-id');
        const d = drugMap.get(id);
        const matchText = d ? `${d.name} ${d.class} ${d.subclass} ${d.category} ${d.tag}`.toLowerCase() : (btn.textContent || '').toLowerCase();
        const visible = term === '' || matchText.includes(term);
        setHidden(btn, !visible);
        if (visible) anyVisible = true;
      });
      // Hide the whole pinned group heading when nothing inside matches
      const header = group.querySelector('.cat-label');
      if (header) setHidden(header, !anyVisible);
    });
  };

  const openPalette = () => {
    closeMobileFabAll({ restoreFocus: false });
    if (paletteFocusTimer) clearTimeout(paletteFocusTimer);
    if (paletteSeedTimer) clearTimeout(paletteSeedTimer);
    _prevFocused = document.activeElement;
    if (DOM.userGuidePanel?.classList.contains('open')) closeUserGuidePanel({ restoreFocus: false });
    DOM.palette.classList.add('open');
    DOM.palette.setAttribute('aria-hidden', 'false');
    DOM.palette.removeAttribute('inert');
    DOM.paletteBtn.setAttribute('aria-expanded', 'true');
    DOM.paletteInput.value = '';
    if (DOM.paletteClear) DOM.paletteClear.hidden = true;
    renderRecents();
    renderFavs();
    buildClassChips();
    buildTaskChips();
    handleSearch('');
    focusedPaletteIndex = -1;
    DOM.paletteInput.focus({ preventScroll: true });
    paletteFocusTimer = setTimeout(() => {
      paletteFocusTimer = null;
      if (DOM.palette.classList.contains('open')) DOM.paletteInput.focus();
    }, 30);
    setBodyOverflow(true);
  };

  const resetClassFilter = () => {
    activeClassFilter = null;
    if (DOM.paletteClassChips) {
      setHidden(DOM.paletteClassChips, true);
      DOM.paletteClassChips.innerHTML = '';
    }
  };

  const closePalette = () => {
    if (paletteFocusTimer) {
      clearTimeout(paletteFocusTimer);
      paletteFocusTimer = null;
    }
    if (paletteSeedTimer) {
      clearTimeout(paletteSeedTimer);
      paletteSeedTimer = null;
    }
    DOM.palette.classList.remove('open');
    DOM.palette.setAttribute('aria-hidden', 'true');
    DOM.palette.setAttribute('inert', '');
    DOM.paletteBtn.setAttribute('aria-expanded', 'false');
    setBodyOverflow(false);
    resetClassFilter();
    if (_prevFocused && _prevFocused !== document.body) {
      try { _prevFocused.focus(); } catch(e) { DOM.paletteBtn.focus(); }
    } else {
      DOM.paletteBtn.focus();
    }
    _prevFocused = null;
  };

  const getPaletteItems = () => {
    return Array.from(DOM.paletteList.querySelectorAll('.nav-item')).filter(el => el.offsetParent !== null);
  };

  const getPaletteFocusables = () => {
    const chips = DOM.paletteChips ? Array.from(DOM.paletteChips.querySelectorAll('.palette-chip')) : [];
    const taskChips = DOM.paletteTaskChips ? Array.from(DOM.paletteTaskChips.querySelectorAll('.palette-task-chip')) : [];
    const classChips = DOM.paletteClassChips ? Array.from(DOM.paletteClassChips.querySelectorAll('.palette-class-chip')) : [];
    return [DOM.paletteInput, ...chips, ...taskChips, ...classChips, ...getPaletteItems()]
      .filter(el => el && el.offsetParent !== null && !el.disabled);
  };

  const setFocusedItem = (index) => {
    const items = getPaletteItems();
    items.forEach(el => el.classList.remove('focused'));
    if (index < 0) index = items.length - 1;
    if (index >= items.length) index = 0;
    focusedPaletteIndex = index;
    if (items[focusedPaletteIndex]) {
      items[focusedPaletteIndex].classList.add('focused');
      items[focusedPaletteIndex].scrollIntoView({ block: 'nearest' });
      items[focusedPaletteIndex].focus({ preventScroll: true });
    }
  };

  const getSiblings = (drug, map) => {
    const all = [...map.values()].filter(d => d.id !== drug.id);
    const bySubclass = drug.subclass ? all.filter(d => d.subclass === drug.subclass) : [];
    const pool = bySubclass.length >= 2 ? bySubclass : all.filter(d => d.class === drug.class && d.id !== drug.id);
    return pool.slice(0, 6);
  };

  const renderSectionNav = (sections, accent) => {
    if (!sections || sections.length <= 3) return '';
    const accentStyle = accent ? `--accent:${escHtml(accent)};--accent-wash:${escHtml(accent)}12` : '';
    const accentAttr = accentStyle ? ` data-css-vars="${accentStyle}"` : '';
    const chips = sections.map((sec, i) => {
      const label = SEC_NAV_LABELS[sec.type] || sec.title;
      const short = SEC_NAV_SHORT_LABELS[sec.type] || label;
      const icon = SEC_ICONS[sec.type] || '';
      return `<a class="sec-nav-chip" data-sec-type="${escHtml(sec.type)}" href="#sec-${escHtml(sec.type)}-${i}" data-sec-id="sec-${escHtml(sec.type)}-${i}" aria-label="Jump to ${escHtml(label)}">${icon}<span class="chip-label-full">${escHtml(label)}</span><span class="chip-label-short">${escHtml(short)}</span></a>`;
    }).join('');
    const collapseBtn = `<button type="button" class="sec-collapse-all-btn" id="collapseAllBtn" aria-label="Collapse all expanded sections" tabindex="-1"><svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="18 15 12 9 6 15"/></svg><span>Collapse all</span></button>`;
    return `<nav id="sectionNav" class="section-nav-wrap" aria-label="Page sections"${accentAttr}><div class="sec-nav-strip">${chips}${collapseBtn}</div></nav>`;
  };

  const renderMobileClinicalDock = (sections, accent) => {
    if (!sections || sections.length <= 3) return '';
    const pageOrderKey = (type, index) => {
      if (type === 'summary') return 'summary';
      if (type === 'dose') return 'dosing';
      if (type === 'mon') return 'monitor';
      if (['risk', 'contra', 'safe'].includes(type)) return 'safety';
      return `${type}-${index}`;
    };
    const allSectionButtons = sections.map((sec, i) => {
      const label = SEC_NAV_LABELS[sec.type] || sec.title;
      const short = SEC_NAV_SHORT_LABELS[sec.type] || label;
      const icon = SEC_ICONS[sec.type] || '';
      const id = `sec-${sec.type}-${i}`;
      const number = String(i + 1).padStart(2, '0');
      return `<button type="button" class="mobile-dock-item mobile-fab-section" data-dock-key="${escHtml(pageOrderKey(sec.type, i))}" data-sec-id="${escHtml(id)}" data-dock-types="${escHtml(sec.type)}" aria-label="Jump to ${escHtml(label)}"><span class="mobile-fab-order-num" aria-hidden="true">${number}</span>${icon}<span class="mobile-fab-item-label">${escHtml(short)}</span></button>`;
    }).join('');
    const actionItems = [
      { action: 'patient', label: 'Patient context', hint: 'Apply relevant rows', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M8 8.2a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/><path d="M3.2 14c.55-2.3 2.35-3.55 4.8-3.55S12.25 11.7 12.8 14"/></svg>' },
      { action: 'search', label: 'Search medications', hint: 'Find another drug', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"><circle cx="7" cy="7" r="4.8"/><line x1="10.7" y1="10.7" x2="14" y2="14"/></svg>' },
      { action: 'compare', label: 'Compare', hint: 'Open comparison', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h4v10H3z"/><path d="M9 3h4v10H9z"/></svg>' },
      { action: 'favourites', label: 'Favourites', hint: 'Saved medicines', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="m8 1.7 1.85 3.75 4.15.6-3 2.93.7 4.13L8 11.16 4.3 13.1 5 8.98 2 6.05l4.15-.6L8 1.7Z"/></svg>' },
      { action: 'guide', label: 'User guide', hint: 'How to use this tool', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 2.4h6.4a2 2 0 0 1 2 2V14H5.2a2 2 0 0 1-2-2V2.4Z"/><path d="M5.2 5.2h4.4M5.2 7.6h4.4"/></svg>' },
      { action: 'top', label: 'Back to top', hint: 'Return to drug header', icon: '<svg class="sec-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"><path d="M8 13V3"/><path d="M4.5 6.5 8 3l3.5 3.5"/></svg>' },
    ];
    const actionButtons = actionItems.map(item =>
      `<button type="button" class="mobile-fab-action" data-fab-action="${escHtml(item.action)}" aria-label="${escHtml(item.label)}">${item.icon}<span class="mobile-fab-action-copy"><span class="mobile-fab-action-label">${escHtml(item.label)}</span><span class="mobile-fab-action-hint">${escHtml(item.hint)}</span></span></button>`
    ).join('');
    const menuContent = `
      <div class="mobile-fab-menu-section mobile-fab-all-sections">
        <div class="mobile-fab-section-label">Page order</div>
        <div class="mobile-fab-section-list">${allSectionButtons}</div>
      </div>
      <div class="mobile-fab-menu-section">
        <div class="mobile-fab-section-label">Workflows</div>
        <div class="mobile-fab-action-grid">${actionButtons}</div>
      </div>`;
    const accentStyle = accent ? `--accent:${escHtml(accent)};--accent-wash:${escHtml(accent)}12` : '';
    const accentAttr = accentStyle ? ` data-css-vars="${accentStyle}"` : '';
    return `<nav id="mobileClinicalDock" class="mobile-clinical-dock mobile-fab-root" aria-label="Medication shortcuts"${accentAttr}>
      <div id="mobileFabBackdrop" class="mobile-fab-backdrop" hidden></div>
      <div id="mobileFabMenu" class="mobile-dock-inner mobile-fab-panel" role="region" aria-label="Medication shortcut menu" aria-hidden="true" inert>
        ${menuContent}
      </div>
      <div id="mobileFabSheetBackdrop" class="mobile-fab-sheet-backdrop" hidden></div>
      <section id="mobileFabSheet" class="mobile-fab-sheet" role="dialog" aria-modal="true" aria-label="Medication shortcuts" aria-hidden="true" inert>
        <button type="button" id="mobileFabSheetHandle" class="mobile-fab-sheet-handle" aria-label="Close medication shortcuts"><span aria-hidden="true"></span></button>
        <div class="mobile-fab-sheet-scroll">${menuContent}</div>
      </section>
      <button type="button" id="mobileFabButton" class="mobile-fab-button" aria-label="Open medication shortcuts" aria-expanded="false" aria-controls="mobileFabMenu mobileFabSheet">
        <span class="mobile-fab-ring" aria-hidden="true"></span>
        <span class="mobile-fab-icon" aria-hidden="true">${SEC_ICONS.summary || ''}</span>
        <span class="mobile-fab-active-label">Summary</span>
      </button>
    </nav>`;
  };

  let mobileFabSuppressClickUntil = 0;

  const getMobileFabParts = () => {
    const root = document.getElementById('mobileClinicalDock');
    return {
      root,
      button: document.getElementById('mobileFabButton'),
      menu: document.getElementById('mobileFabMenu'),
      backdrop: document.getElementById('mobileFabBackdrop'),
      sheet: document.getElementById('mobileFabSheet'),
      sheetBackdrop: document.getElementById('mobileFabSheetBackdrop'),
      sheetHandle: document.getElementById('mobileFabSheetHandle'),
    };
  };

  const resetMainScrollForDrugView = (behavior = 'auto') => {
    if (!DOM.main) return;
    DOM.main.scrollTo({ top: 0, left: 0, behavior });
    DOM.main.scrollTop = 0;
    DOM.main.scrollLeft = 0;
  };

  const getMobileFabClearanceRoot = () => {
    if (mobileFabClearanceRoot?.isConnected) return mobileFabClearanceRoot;
    mobileFabClearanceRoot = document.getElementById('mobileClinicalDock');
    return mobileFabClearanceRoot;
  };

  const getMobileFabClearanceTarget = () => {
    if (mobileFabClearanceTarget?.isConnected) return mobileFabClearanceTarget;
    mobileFabClearanceTarget = document.querySelector('.clinical-brief-bottom') ||
      document.querySelector('.quick-prescribing-launch') ||
      document.querySelector('.stats-inner');
    return mobileFabClearanceTarget;
  };

  const syncMobileFabClearance = () => {
    const root = getMobileFabClearanceRoot();
    const scrollBtn = getScrollTopControl();
    if (!root || !DOM.main) return;
    const mainTop = DOM.main.getBoundingClientRect().top;
    const earlyCard = getMobileFabClearanceTarget();
    const earlyCardBottom = earlyCard?.getBoundingClientRect().bottom || 0;
    const inEarlyCardZone = earlyCardBottom > mainTop + 24;
    root.classList.toggle('mobile-fab-clear-top', inEarlyCardZone);
    scrollBtn?.classList.toggle('scroll-clear-top', inEarlyCardZone);
  };

  const setFabSurfaceState = (surface, isOpen) => {
    if (!surface) return;
    surface.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    surface.hidden = !isOpen;
    if (isOpen) surface.removeAttribute('inert');
    else surface.setAttribute('inert', '');
  };

  const mobileFabIsOpen = () => {
    const { root } = getMobileFabParts();
    return !!(root && (root.classList.contains('menu-open') || root.classList.contains('sheet-open')));
  };

  const closeMobileFabMenu = ({ restoreFocus = false } = {}) => {
    const { root, button, menu, backdrop } = getMobileFabParts();
    if (!root) return;
    root.classList.remove('menu-open');
    setFabSurfaceState(menu, false);
    if (backdrop) backdrop.hidden = true;
    if (button) button.setAttribute('aria-expanded', root.classList.contains('sheet-open') ? 'true' : 'false');
    if (restoreFocus) button?.focus();
  };

  const closeMobileFabSheet = ({ restoreFocus = false } = {}) => {
    const { root, button, sheet, sheetBackdrop } = getMobileFabParts();
    if (!root) return;
    root.classList.remove('sheet-open');
    setFabSurfaceState(sheet, false);
    if (sheetBackdrop) sheetBackdrop.hidden = true;
    if (button) button.setAttribute('aria-expanded', root.classList.contains('menu-open') ? 'true' : 'false');
    if (restoreFocus) button?.focus();
  };

  const closeMobileFabAll = ({ restoreFocus = false } = {}) => {
    closeMobileFabMenu({ restoreFocus: false });
    closeMobileFabSheet({ restoreFocus });
  };

  const openMobileFabMenu = ({ focusFirst = false } = {}) => {
    const { root, button, menu, backdrop } = getMobileFabParts();
    if (!root || !button || !menu) return;
    closeMobileFabSheet({ restoreFocus: false });
    root.classList.add('menu-open');
    setFabSurfaceState(menu, true);
    if (backdrop) backdrop.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    if (focusFirst) menu.querySelector('button:not([disabled])')?.focus();
  };

  const openMobileFabSheet = ({ focusFirst = false } = {}) => {
    const { root, button, sheet, sheetBackdrop } = getMobileFabParts();
    if (!root || !button || !sheet) return;
    closeMobileFabMenu({ restoreFocus: false });
    root.classList.add('sheet-open');
    setFabSurfaceState(sheet, true);
    if (sheetBackdrop) sheetBackdrop.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    if (focusFirst) sheet.querySelector('button:not([disabled])')?.focus();
  };

  const toggleMobileFabMenu = () => {
    if (getMobileFabParts().root?.classList.contains('menu-open')) closeMobileFabMenu({ restoreFocus: true });
    else openMobileFabMenu();
  };

  const syncMobileFabActiveState = (activeType = '', activeLabel = '') => {
    const { root, button } = getMobileFabParts();
    if (!root || !button) return;
    const label = button.querySelector('.mobile-fab-active-label');
    const icon = button.querySelector('.mobile-fab-icon');
    if (label && activeLabel) label.textContent = activeLabel;
    if (icon && activeType && SEC_ICONS[activeType]) icon.innerHTML = SEC_ICONS[activeType];
    root.dataset.activeSection = activeType || '';
  };

  const handleMobileFabAction = (action) => {
    if (!action) return;
    const opensPanel = ['search', 'patient', 'favourites', 'guide'].includes(action);
    closeMobileFabAll({ restoreFocus: !opensPanel });
    if (action === 'search') {
      openPalette();
    } else if (action === 'patient') {
      document.getElementById('patientBtn')?.click();
    } else if (action === 'favourites') {
      DOM.favouritesBtn?.click();
    } else if (action === 'compare') {
      if (compareList.length >= 2) {
        openCompareView();
      } else {
        document.getElementById('compareToggleBtn')?.click();
      }
    } else if (action === 'guide') {
      openUserGuidePanel();
    } else if (action === 'top' && DOM.main) {
      DOM.main.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };

  const setupMobileFabGestures = (mobileDock) => {
    const { button, sheetHandle, backdrop, sheetBackdrop } = getMobileFabParts();
    if (!mobileDock || !button) return;

    backdrop?.addEventListener('click', () => closeMobileFabMenu({ restoreFocus: true }));
    sheetBackdrop?.addEventListener('click', () => closeMobileFabSheet({ restoreFocus: true }));

    let fabPointer = null;
    button.addEventListener('pointerdown', (e) => {
      fabPointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), opened: false };
      button.setPointerCapture?.(e.pointerId);
    }, { passive: true });
    button.addEventListener('pointermove', (e) => {
      if (!fabPointer || fabPointer.id !== e.pointerId || fabPointer.opened) return;
      const dy = e.clientY - fabPointer.y;
      const dt = Math.max(1, performance.now() - fabPointer.t);
      const velocity = dy / dt;
      if (dy <= -32 || velocity <= -0.55) {
        e.preventDefault();
        fabPointer.opened = true;
        mobileFabSuppressClickUntil = Date.now() + 450;
        openMobileFabSheet();
      }
    }, { passive: false });
    const clearFabPointer = () => { fabPointer = null; };
    button.addEventListener('pointerup', clearFabPointer, { passive: true });
    button.addEventListener('pointercancel', clearFabPointer, { passive: true });

    let sheetPointer = null;
    sheetHandle?.addEventListener('pointerdown', (e) => {
      sheetPointer = { id: e.pointerId, y: e.clientY, t: performance.now(), closed: false };
      sheetHandle.setPointerCapture?.(e.pointerId);
    }, { passive: true });
    sheetHandle?.addEventListener('pointermove', (e) => {
      if (!sheetPointer || sheetPointer.id !== e.pointerId || sheetPointer.closed) return;
      const dy = e.clientY - sheetPointer.y;
      const dt = Math.max(1, performance.now() - sheetPointer.t);
      const velocity = dy / dt;
      if (dy >= 36 || velocity >= 0.55) {
        e.preventDefault();
        sheetPointer.closed = true;
        mobileFabSuppressClickUntil = Date.now() + 450;
        closeMobileFabSheet({ restoreFocus: true });
      }
    }, { passive: false });
    const clearSheetPointer = () => { sheetPointer = null; };
    sheetHandle?.addEventListener('pointerup', clearSheetPointer, { passive: true });
    sheetHandle?.addEventListener('pointercancel', clearSheetPointer, { passive: true });
  };

  const setupSectionNav = () => {
    if (sectionObserver) { sectionObserver.disconnect(); sectionObserver = null; }
    if (sectionNavScrollCleanup) { sectionNavScrollCleanup(); sectionNavScrollCleanup = null; }
    if (sectionNavScrollTimer !== null) { clearTimeout(sectionNavScrollTimer); sectionNavScrollTimer = null; }
    if (sectionNavSettleTimer !== null) { clearTimeout(sectionNavSettleTimer); sectionNavSettleTimer = null; }
    sectionNavUpdate = null;
    sectionNavActivate = null;
    sectionNavNavigate = null;
    sectionNavCancelPending = null;
    sectionNavPendingTargetId = null;
    collapseAllUpdate = null;
    const navEl = document.getElementById('sectionNav');
    if (!navEl) return;
    const chips = Array.from(navEl.querySelectorAll('.sec-nav-chip'));
    if (!chips.length) return;
    const mobileDock = document.getElementById('mobileClinicalDock');
    const dockItems = mobileDock ? Array.from(mobileDock.querySelectorAll('.mobile-dock-item[data-sec-id]')) : [];
    setupMobileFabGestures(mobileDock);

    const pairs = chips.map(chip => ({ chip, el: document.getElementById(chip.dataset.secId) })).filter(p => p.el);

    // Keep the nav strip positioned below the sticky hero without chasing
    // scroll-time transitions. Hidden mobile rails only need scroll padding.
    const stickyHeader = document.getElementById('stickyHeader');
    let lastNavTop = null;
    let lastScrollPaddingTop = null;
    const updateNavTop = () => {
      const heroH = stickyHeader ? Math.round(stickyHeader.getBoundingClientRect().height) : 0;
      const navVisible = getComputedStyle(navEl).display !== 'none';
      const navH = navVisible ? Math.round(navEl.getBoundingClientRect().height) : 0;
      const navTop = navVisible ? `${heroH}px` : '';
      if (lastNavTop !== navTop) {
        if (navTop) navEl.style.top = navTop;
        else navEl.style.removeProperty('top');
        lastNavTop = navTop;
      }
      if (DOM.main) {
        const scrollPaddingTop = `${heroH + navH + 8}px`;
        if (lastScrollPaddingTop !== scrollPaddingTop) {
          DOM.main.style.scrollPaddingTop = scrollPaddingTop;
          lastScrollPaddingTop = scrollPaddingTop;
        }
      }
    };
    updateNavTop();
    const navTopObserver = new ResizeObserver(updateNavTop);
    navTopObserver.observe(navEl);
    window.addEventListener('resize', updateNavTop, { passive: true });

    // Scroll-position-based highlight — works even when sections are collapsed,
    // because it checks the section header's position rather than intersection area.
    let activeSecId = null;
    let navActivationLockUntil = 0;
    let navActivationLockTimer = null;
    const keepChipInView = (chip) => {
      const strip = navEl.querySelector('.sec-nav-strip');
      if (!strip || !chip) return;
      const edgeBuffer = Math.min(32, Math.max(12, strip.clientWidth * 0.08));
      const chipLeft = chip.offsetLeft;
      const chipRight = chipLeft + chip.offsetWidth;
      const stripLeft = strip.scrollLeft;
      const stripRight = stripLeft + strip.clientWidth;
      if (chipLeft < stripLeft + edgeBuffer) {
        strip.scrollTo({ left: Math.max(0, chipLeft - edgeBuffer), behavior: 'auto' });
      } else if (chipRight > stripRight - edgeBuffer) {
        strip.scrollTo({ left: chipRight - strip.clientWidth + edgeBuffer, behavior: 'auto' });
      }
    };
    const setActiveChip = (chip) => {
      if (!chip) return;
      activeSecId = chip.dataset.secId || null;
      const activeType = chip.dataset.secType || '';
      chips.forEach(c => c.removeAttribute('aria-current'));
      chip.setAttribute('aria-current', 'true');
      dockItems.forEach(item => {
        const types = (item.dataset.dockTypes || '').split(',').filter(Boolean);
        const matches = item.dataset.secId === activeSecId || types.includes(activeType);
        if (matches) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
      });
      const activeLabel = chip.querySelector('.chip-label-short')?.textContent?.trim() ||
        chip.querySelector('.chip-label-full')?.textContent?.trim() ||
        chip.textContent?.trim() ||
        '';
      syncMobileFabActiveState(activeType, activeLabel);
      keepChipInView(chip);
    };
    const lockActiveChip = (chip, ms = 900) => {
      setActiveChip(chip);
      navActivationLockUntil = performance.now() + ms;
      if (navActivationLockTimer !== null) clearTimeout(navActivationLockTimer);
      navActivationLockTimer = setTimeout(() => {
        navActivationLockTimer = null;
        navActivationLockUntil = 0;
        updateActiveChip();
      }, ms);
    };
    const updateActiveChip = () => {
      if (sectionNavPendingTargetId) {
        const pendingChip = chips.find(c => c.dataset.secId === sectionNavPendingTargetId);
        if (pendingChip && activeSecId !== sectionNavPendingTargetId) setActiveChip(pendingChip);
        return;
      }
      if (performance.now() < navActivationLockUntil) return;
      // Use the nav's actual bottom position (accounts for both sticky hero
      // height and the nav height itself, regardless of compact/expanded state).
      const cutoff = navEl.getBoundingClientRect().bottom + 16;
      let activePair = null;
      for (const pair of pairs) {
        const rect = pair.el.getBoundingClientRect();
        if (rect.top <= cutoff) {
          activePair = pair;
        }
      }
      const newId = activePair ? activePair.chip.dataset.secId : null;
      if (!newId) {
        if (!activeSecId) setActiveChip(chips[0]);
        return;
      }
      if (newId === activeSecId) return;
      setActiveChip(activePair.chip);
    };

    sectionNavUpdate = updateActiveChip;
    sectionNavActivate = (secId, ms = 900) => {
      const chip = chips.find(c => c.dataset.secId === secId);
      if (chip) lockActiveChip(chip, ms);
    };
    DOM.main.addEventListener('scroll', updateActiveChip, { passive: true });
    sectionNavScrollCleanup = () => {
      DOM.main.removeEventListener('scroll', updateActiveChip);
      navTopObserver.disconnect();
      window.removeEventListener('resize', updateNavTop);
      sectionNavActivate = null;
      sectionNavNavigate = null;
      sectionNavCancelPending = null;
      sectionNavPendingTargetId = null;
      if (sectionNavScrollTimer !== null) {
        clearTimeout(sectionNavScrollTimer);
        sectionNavScrollTimer = null;
      }
      if (sectionNavSettleTimer !== null) {
        clearTimeout(sectionNavSettleTimer);
        sectionNavSettleTimer = null;
      }
      if (navActivationLockTimer !== null) {
        clearTimeout(navActivationLockTimer);
        navActivationLockTimer = null;
      }
    };
    updateActiveChip();

    const collapseAllBtn = document.getElementById('collapseAllBtn');
    const updateCollapseAll = () => {
      if (!collapseAllBtn || !DOM.content) return;
      const pendingSection = sectionNavPendingTargetId ? document.getElementById(sectionNavPendingTargetId) : null;
      const pendingExpanded = !!(pendingSection && !pendingSection.classList.contains('summary'));
      const hasExpanded = pendingExpanded || Array.from(DOM.content.querySelectorAll('.section:not(.summary)')).some(s => !s.hasAttribute('data-collapsed'));
      collapseAllBtn.classList.toggle('visible', hasExpanded);
      collapseAllBtn.tabIndex = hasExpanded ? 0 : -1;
    };
    collapseAllUpdate = updateCollapseAll;
    updateCollapseAll();
    collapseAllBtn?.addEventListener('click', () => {
      if (!DOM.content) return;
      if (sectionNavCancelPending) sectionNavCancelPending();
      DOM.content.querySelectorAll('.section:not(.summary)').forEach(s => {
        if (!s.hasAttribute('data-collapsed')) {
          s.setAttribute('data-collapsed', '');
          const head = s.querySelector('.section-head');
          if (head) head.setAttribute('aria-expanded', 'false');
        }
      });
      updateCollapseAll();
      if (sectionNavUpdate) sectionNavUpdate();
    });

    const clearPendingNavigation = ({ releaseLock = false } = {}) => {
      if (sectionNavScrollTimer !== null) {
        clearTimeout(sectionNavScrollTimer);
        sectionNavScrollTimer = null;
      }
      if (sectionNavSettleTimer !== null) {
        clearTimeout(sectionNavSettleTimer);
        sectionNavSettleTimer = null;
      }
      sectionNavPendingTargetId = null;
      if (releaseLock) {
        navActivationLockUntil = 0;
        if (navActivationLockTimer !== null) {
          clearTimeout(navActivationLockTimer);
          navActivationLockTimer = null;
        }
      }
      updateCollapseAll();
    };

    const getExpandMs = () =>
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sec-expand-ms')) || 260;

    const scrollTargetBelowStickyNav = (targetEl) => {
      const currentNav = document.getElementById('sectionNav');
      const mainRect = DOM.main.getBoundingClientRect();
      const elRect = targetEl.getBoundingClientRect();
      const stickyBottom = currentNav ? currentNav.getBoundingClientRect().bottom : mainRect.top;
      const stickyH = stickyBottom - mainRect.top;
      const top = elRect.top - mainRect.top + DOM.main.scrollTop - stickyH - 8;
      DOM.main.scrollTo({ top, behavior: 'smooth' });
    };

    const releasePendingNavigation = (targetId) => {
      if (sectionNavPendingTargetId !== targetId) return;
      const targetChip = chips.find(c => c.dataset.secId === targetId);
      sectionNavPendingTargetId = null;
      if (navActivationLockTimer !== null) {
        clearTimeout(navActivationLockTimer);
        navActivationLockTimer = null;
      }
      if (targetChip) setActiveChip(targetChip);
      navActivationLockUntil = performance.now() + 1800;
      navActivationLockTimer = setTimeout(() => {
        navActivationLockTimer = null;
        navActivationLockUntil = 0;
        updateActiveChip();
      }, 1800);
      sectionNavSettleTimer = null;
      updateCollapseAll();
    };

    sectionNavCancelPending = () => clearPendingNavigation({ releaseLock: true });
    sectionNavNavigate = (targetId, { flash = true } = {}) => {
      const targetEl = document.getElementById(targetId);
      if (!targetEl || !DOM.main) return;
      const section = targetEl.classList.contains('section') ? targetEl : targetEl.closest('.section');
      if (!section) return;

      clearPendingNavigation();
      sectionNavPendingTargetId = targetId;
      const chip = chips.find(c => c.dataset.secId === targetId);
      const wasCollapsed = section.hasAttribute('data-collapsed');
      const expandMs = getExpandMs();
      if (chip) lockActiveChip(chip, (wasCollapsed ? expandMs : 0) + 1800);

      if (wasCollapsed) {
        section.removeAttribute('data-collapsed');
        const head = section.querySelector('.section-head');
        if (head) head.setAttribute('aria-expanded', 'true');
      }
      updateCollapseAll();

      const doScroll = () => {
        sectionNavScrollTimer = null;
        const freshTarget = document.getElementById(targetId);
        if (!freshTarget || !DOM.main) return;
        scrollTargetBelowStickyNav(freshTarget);
        if (flash) {
          freshTarget.classList.add('sec-flash');
          setTimeout(() => freshTarget.classList.remove('sec-flash'), 900);
        }
        sectionNavSettleTimer = setTimeout(() => releasePendingNavigation(targetId), 2600);
      };

      sectionNavScrollTimer = setTimeout(doScroll, wasCollapsed ? expandMs + 60 : 0);
    };

    navEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.sec-nav-chip');
      if (!chip) return;
      e.preventDefault();
      const targetId = chip.dataset.secId;
      if (targetId && sectionNavNavigate) sectionNavNavigate(targetId);
    }, { passive: false });

    mobileDock?.addEventListener('click', (e) => {
      const allowedDuringGestureGuard = e.target.closest('#mobileFabSheetHandle, #mobileFabBackdrop, #mobileFabSheetBackdrop');
      if (Date.now() < mobileFabSuppressClickUntil && !allowedDuringGestureGuard) {
        e.preventDefault();
        return;
      }
      const fabButton = e.target.closest('#mobileFabButton');
      if (fabButton) {
        e.preventDefault();
        toggleMobileFabMenu();
        return;
      }
      const action = e.target.closest('[data-fab-action]');
      if (action) {
        e.preventDefault();
        handleMobileFabAction(action.getAttribute('data-fab-action'));
        return;
      }
      if (e.target.closest('#mobileFabSheetHandle')) {
        e.preventDefault();
        closeMobileFabSheet({ restoreFocus: true });
        return;
      }
      const item = e.target.closest('.mobile-dock-item');
      if (!item) return;
      if (item.dataset.dockSearch === 'true') {
        closeMobileFabAll({ restoreFocus: false });
        openPalette();
        return;
      }
      const targetId = item.dataset.secId;
      if (targetId && sectionNavNavigate) {
        closeMobileFabAll({ restoreFocus: true });
        sectionNavNavigate(targetId);
      }
    }, { passive: false });
  };

  const syncClinicalBriefJumpTargets = () => {
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    document.querySelectorAll('.clinical-brief-sidebar .clinical-brief-item, .clinical-brief-bottom .clinical-brief-item').forEach((item) => {
      const inSidebar = Boolean(item.closest('.clinical-brief-sidebar'));
      const shouldExpose = desktop ? inSidebar : !inSidebar;
      const secType = item.getAttribute('data-brief-sec-type');
      const secIdx = item.getAttribute('data-brief-sec-idx');
      if (shouldExpose && secType != null && secIdx != null) {
        item.setAttribute('data-sec-type', secType);
        item.setAttribute('data-sec-idx', secIdx);
      } else {
        item.removeAttribute('data-sec-type');
        item.removeAttribute('data-sec-idx');
      }
    });
  };

  const syncPatientAlertPlacement = () => {
    const region = document.getElementById('patientAlertRegion');
    if (!region) return;
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    const mainColumn = document.querySelector('.clinical-main-column');
    const sections = document.querySelector('.clinical-main-column .sections');
    const decisionColumn = document.querySelector('.decision-important-column');
    if (desktop && mainColumn && sections && region.parentElement !== mainColumn) {
      region.classList.add('clinical-patient-alert-region');
      region.classList.remove('decision-patient-alert-region');
      mainColumn.insertBefore(region, sections);
    } else if (!desktop && decisionColumn && region.parentElement !== decisionColumn) {
      region.classList.add('decision-patient-alert-region');
      region.classList.remove('clinical-patient-alert-region');
      decisionColumn.appendChild(region);
    }
  };

  const jumpToClinicalSection = (secType, secIdx) => {
    const targetId = `sec-${secType}-${secIdx}`;
    if (sectionNavNavigate) {
      sectionNavNavigate(targetId);
      return;
    }
    const targetEl = document.getElementById(targetId);
    if (!targetEl || !DOM.main) return;
    const section = targetEl.classList.contains('section') ? targetEl : targetEl.closest('.section');
    const wasCollapsed = !!(section && section.hasAttribute('data-collapsed'));
    const expandMs = wasCollapsed
      ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sec-expand-ms')) || 260)
      : 0;
    if (wasCollapsed) {
      section.removeAttribute('data-collapsed');
      const secHead = section.querySelector('.section-head');
      if (secHead) secHead.setAttribute('aria-expanded', 'true');
      if (collapseAllUpdate) collapseAllUpdate();
    }
    setTimeout(() => {
      const navEl = document.getElementById('sectionNav');
      const mainRect = DOM.main.getBoundingClientRect();
      const stickyBottom = navEl ? navEl.getBoundingClientRect().bottom : mainRect.top;
      const offset = (stickyBottom - mainRect.top) + 8;
      const top = targetEl.getBoundingClientRect().top + DOM.main.scrollTop - offset;
      DOM.main.scrollTo({ top, behavior: 'smooth' });
      targetEl.classList.add('sec-flash');
      setTimeout(() => targetEl.classList.remove('sec-flash'), 900);
    }, expandMs ? expandMs + 60 : 0);
  };

  const setupHorizontalDragScroll = (root = document) => {
    root.querySelectorAll('.sec-nav-strip, .stats-inner, .siblings-cards, .cv-mode-bar, .compare-bar-drugs').forEach(rail => {
      if (rail.dataset.dragScrollReady === 'true') return;
      rail.dataset.dragScrollReady = 'true';
      let startX = 0;
      let startLeft = 0;
      let dragged = false;
      let pointerId = null;
      rail.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || rail.scrollWidth <= rail.clientWidth + 2) return;
        pointerId = e.pointerId;
        startX = e.clientX;
        startLeft = rail.scrollLeft;
        dragged = false;
        rail.classList.add('is-drag-ready');
      });
      rail.addEventListener('pointermove', (e) => {
        if (pointerId !== e.pointerId) return;
        const delta = e.clientX - startX;
        if (Math.abs(delta) < 5) return;
        dragged = true;
        rail.classList.add('is-dragging');
        rail.scrollLeft = startLeft - delta;
      });
      const finish = (e) => {
        if (pointerId !== e.pointerId) return;
        pointerId = null;
        rail.classList.remove('is-drag-ready', 'is-dragging');
        if (dragged) {
          rail.dataset.dragSuppressClick = 'true';
          setTimeout(() => { delete rail.dataset.dragSuppressClick; }, 0);
        }
      };
      rail.addEventListener('pointerup', finish);
      rail.addEventListener('pointercancel', finish);
      rail.addEventListener('click', (e) => {
        if (rail.dataset.dragSuppressClick === 'true') {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    });
  };

  const renderSiblingsPanel = (siblings, drug) => {
    const cardsHTML = siblings.map(s => {
      const subtitle = escHtml(plainClinicalText(s.summary) || s.subclass || s.class || '');
      return `<button type="button" class="${escHtml(withAccentClass('sibling-card', s.accent))}" data-id="${escHtml(s.id)}" aria-label="View ${escHtml(s.name)}">
        <div class="sibling-card-bar"></div>
        <div class="sibling-card-body">
          <div class="sibling-card-name" title="${escHtml(s.name)}">${escHtml(s.name)}</div>
          <div class="sibling-card-tag">${escHtml(s.tag)}</div>
          <div class="sibling-card-sub">${subtitle}</div>
        </div>
      </button>`;
    }).join('');
    const classLabel = siblings[0].subclass && (siblings.filter(s => s.subclass === drug.subclass).length >= 2) ? drug.subclass : drug.class;
    return `<div class="${escHtml(withAccentClass('siblings-panel', drug.accent))}">
      <div class="siblings-panel-header">
        <svg class="siblings-panel-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
        <span class="siblings-panel-title">Also in this class</span>
        <button type="button" class="siblings-panel-class siblings-panel-class-btn" data-filter-class="${escHtml(classLabel)}" title="Filter palette by this class" aria-label="Show all ${escHtml(classLabel)} drugs">${escHtml(classLabel)}</button>
      </div>
      <div class="siblings-cards">${cardsHTML}</div>
    </div>`;
  };

  const renderDrugSupportStack = (drug, siblings = [], placement = 'bottom') => {
    const siblingPanel = placement === 'sidebar' ? '' : (siblings.length ? renderSiblingsPanel(siblings, drug) : '');
    const brief = renderClinicalSnapshot(drug, placement === 'sidebar' ? 'clinical-brief-sidebar' : 'clinical-brief-bottom');
    if (!siblingPanel && !brief) return '';
    const label = placement === 'sidebar' ? 'Related medicines and key clinical summary' : 'Bottom related medicines and key clinical summary';
    const legacyBottomClass = placement === 'bottom' ? ' drug-priority-strip drug-priority-strip-bottom' : '';
    return `<div class="drug-support-stack drug-support-stack-${escHtml(placement)}${legacyBottomClass}" aria-label="${escHtml(label)}">
      ${brief}
      ${siblingPanel}
    </div>`;
  };

  const showDrug = async (drug, opts = {}) => {
    const drugId = drug.id || drug.slug;
    if (!opts?.force && currentDrug && currentDrug.id === drugId) return;
    const historyMode = opts.history || 'push';

    currentDrug = { ...drug, id: drugId };
    syncHashForDrug(currentDrug, historyMode);
    addRecent(drugId);
    document.title = `${drug.name} — Clinical Drug Guide`;

    // Update app bar chip immediately with lightweight data
    if (DOM.currentDrugChip) {
      DOM.currentDrugChip.innerHTML = `${escHtml(drug.name)} <span class="chip-class">· ${escHtml(drug.class)}</span>`;
      setStyleText(DOM.currentDrugChip, `color:${drug.accent}`);
      DOM.currentDrugChip.classList.add('has-drug');
    }

    // Fetch full drug data if not already in session cache
    if (!drug.sections) {
      let cached = drugFullCache.get(drugId);
      if (!cached) {
        renderAppStateInto(DOM.content, {
          tone: "loading",
          title: drug.name,
          message: "Loading medication details...",
          accent: drug.accent,
        });
        if (opts.scroll !== false) resetMainScrollForDrugView();
        try {
          cached = await fetchDrug(drugId);
        } catch(e) {
          if (currentDrug.id === drugId) {
            renderAppStateInto(DOM.content, {
              tone: "error",
              title: "Medication details unavailable",
              message: `${drug.name} could not be loaded. Try selecting it again.`,
              actionLabel: "Try again",
              actionId: "retryDrugLoad",
              accent: drug.accent,
            });
            DOM.content.querySelector("#retryDrugLoad")?.addEventListener("click", () => {
              showDrug(drug, { ...opts, force: true });
            }, { once: true });
          }
          return;
        }
      }
      if (currentDrug.id !== drugId) return;
      drug = { ...cached, id: cached.slug || drugId };
      currentDrug = drug;
    }

    const statsHTML = renderTopStats(drug);

    const favs = getFavs();
    const isFav = favs.includes(drug.id);

    const sectionsHTML = drug.sections.map((sec, secIndex) => {
      const rowsHTML = sec.rows.map((row, rowIndex) => {
        const isCrit = /^\s*(CRITICAL|ABSOLUTE|AVOID|CONTRAINDICATED|DO\s+NOT\s+USE)\b/i.test(String(row.val));
        const warnCls = (["risk","contra","inter","mon","spec","safe","dose"].includes(sec.type) && isCrit) ? ' warn-row' : '';
        let valHTML;
        if (["risk", "contra", "inter", "mon", "spec", "safe", "dose"].includes(sec.type)) {
          valHTML = renderRisk(row.val, sec.type);
        } else if (sec.type === "ind") {
          const tagHtml = (row.tags && row.tags.length) ? indTagsHTML(row.tags) : '';
          valHTML = `${tagHtml} <span class="ind-detail">${formatClinicalText(row.val, sec.type)}</span>`;
        } else {
          valHTML = formatClinicalText(row.val, sec.type);
        }
        return `<div class="sec-cell${warnCls}" data-sec-idx="${secIndex}" data-row-idx="${rowIndex}"><div class="sec-cell-label"><span>${escHtml(row.key)}</span></div><div class="sec-cell-value">${sec.type === "pearl" ? pearlIconSVG : ''}${valHTML}</div>${renderCopyButton(rowPlainText(row), `Copy ${row.key}`, 'cell-copy')}</div>`;
      }).join("");

      const secClass = SEC_CLS[sec.type] || 'default';
      const typeLabel = SEC_NAV_LABELS[sec.type] || sec.type;
      const summaryBadge = sec.type === "summary" ? '<span class="summary-start-badge">Start Here</span>' : '';
      const isOpen = sec.type === 'summary';
      return `<div class="section ${secClass}"${isOpen ? '' : ' data-collapsed'} id="sec-${escHtml(sec.type)}-${secIndex}"><button type="button" class="section-head" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="section-body-${secIndex}"><span class="sec-type-label">${SEC_ICONS[sec.type] || ''}${escHtml(typeLabel)}</span><div class="section-title">${escHtml(sec.title)}</div>${summaryBadge}<svg class="section-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg></button><div class="section-body" id="section-body-${secIndex}"><div class="section-body-inner"><div class="sec-grid">${rowsHTML}</div></div></div></div>`;
    }).join("");

    if (headerObserver) headerObserver.disconnect();

    const siblings = getSiblings(drug, drugMap);

    mobileFabClearanceRoot = null;
    mobileFabClearanceTarget = null;
    DOM.content.innerHTML = `
      <div class="drug-page">
        <div id="scroll-sentinel" aria-hidden="true"></div>
        <div class="${escHtml(withAccentClass('sticky-header', drug.accent))}" id="stickyHeader">
          <div class="${escHtml(withAccentClass('hero', drug.accent))}">
            <div class="hero-inner">
              <div class="hero-left">
                <div class="hero-eyebrow">${escHtml(drug.category)}</div>
                <div class="hero-name">${escHtml(drug.name)}</div>
                <div class="hero-class"><b>${escHtml(drug.class)}</b> · ${escHtml(drug.subclass)}</div>
              </div>
              <div class="hero-right">
                ${drug.tag ? `<span class="hero-badge" aria-label="Tag: ${escHtml(drug.tag)}" title="${escHtml(drug.tag)}">${escHtml(drug.tag)}</span>` : ''}
                ${drug.schedule ? `<span class="hero-schedule" aria-label="Schedule ${escHtml(drug.schedule)}" title="${escHtml(SCHEDULE_DESCRIPTIONS[drug.schedule] || drug.schedule)}"><span class="hero-schedule-text">${escHtml(drug.schedule)}</span></span>` : ''}
                <button class="hero-compare-btn${isInCompare(drug.id) ? ' active' : ''}" id="compareToggleBtn" data-id="${escHtml(drug.id)}" aria-label="${isInCompare(drug.id) ? 'Remove from comparison' : 'Add to comparison'}" title="${isInCompare(drug.id) ? 'Remove from comparison (C)' : 'Compare with another drug (C)'}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="6.5" height="14" rx="1.7"/><rect x="14" y="5" width="6.5" height="14" rx="1.7"/><path d="M10 9h4M14 15h-4"/></svg></button>
                <button id="favBtn" class="fav-btn${isFav ? ' active' : ''}" aria-label="${isFav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${isFav ? 'true' : 'false'}" data-id="${escHtml(drug.id)}" title="${isFav ? 'Remove from favourites' : 'Add to favourites'}"><svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></button>
              </div>
            </div>
          </div>
        </div>
        ${renderSectionNav(drug.sections, drug.accent)}
        ${renderStatsStrip(drug, statsHTML)}
        ${renderMobileClinicalDock(drug.sections, drug.accent)}
        <div class="${escHtml(withAccentClass('clinical-workspace', drug.accent))}">
          ${renderDecisionPanel(drug, siblings)}
          <div class="clinical-main-column">
            ${renderPatientAlertRegion()}
            <div class="${escHtml(withAccentClass('sections', drug.accent))}">
              ${sectionsHTML}
            </div>
          </div>
          ${renderDrugSupportStack(drug, siblings, 'bottom')}
        </div>
      </div>`;
    applyDataStyleText(DOM.content);
    syncClinicalBriefJumpTargets();
    syncPatientAlertPlacement();

    const footer = document.querySelector('.clinical-footer');
    footer?.querySelector('.user-guide-launch-panel')?.remove();
    const guideHost = footer || DOM.content.querySelector('.drug-page');
    if (guideHost) {
      const guidePanel = document.createElement('div');
      guidePanel.innerHTML = renderUserGuideLauncher(drug);
      guideHost.appendChild(guidePanel.firstElementChild);
    }

    if (opts.scroll !== false || opts.resetScroll) resetMainScrollForDrugView();
    getScrollTopControl()?.classList.toggle('visible', DOM.main.scrollTop > 400);
    syncMobileFabClearance();

    applyPatientContext();
    updateCompareToggleBtn();
    updateCompareBar();

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const sentinel = document.getElementById('scroll-sentinel');
        if (sentinel && headerObserver) headerObserver.observe(sentinel);
        syncStickyHeaderScrolled();
        syncMobileFabClearance();
        setupSectionNav();
        setupHorizontalDragScroll(DOM.content);
      });
    });

    // Update active item in palette
    sidebarCache.forEach(g => {
      g.items.forEach(item => {
        if (item.el) {
          const isActive = item.drug.id === drug.id;
          item.el.classList.toggle('active', isActive);
          if (isActive) item.el.setAttribute('aria-current', 'true');
          else item.el.removeAttribute('aria-current');
        }
      });
    });
  };

  const tokenizeIndication = (text) => {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2 && !IND_STOP_WORDS.has(t));
  };

  // Returns HTML-safe snippet with each matched token wrapped in <mark>.
  // Uses a single combined regex pass so injected <mark> tags are never
  // re-processed by subsequent token replacements.
  const highlightSnippet = (snippet, tokens) => {
    if (!snippet) return '';
    const safe = escHtml(plainClinicalText(snippet));
    if (!tokens || !tokens.length) return safe;
    const pattern = tokens
      .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark class="ind-hl">$1</mark>');
  };

  const findBestIndication = (d, tokens) => {
    if (!d.indications || !d.indications.length) return '';
    for (const ind of d.indications) {
      const indLower = plainClinicalText(ind).toLowerCase();
      for (const token of tokens) {
        if (indLower.includes(token)) {
          return ind.length > 80 ? ind.slice(0, 79) + '\u2026' : ind;
        }
      }
    }
    const first = d.indications[0];
    return first.length > 80 ? first.slice(0, 79) + '\u2026' : first;
  };

  const scoreIndication = (d, tokens, searchTerm) => {
    if (!d.indications || !d.indications.length) return 0;
    let score = 0;
    const allText = d.indications.map(plainClinicalText).join(' ').toLowerCase();
    // Phrase-level bonus: the literal search term appears somewhere in the indications.
    if (searchTerm && allText.includes(searchTerm)) score += 10;
    // Token coverage: each token found anywhere in all indications adds 1.
    for (const token of tokens) {
      if (allText.includes(token)) score += 1;
    }
    // Specificity bonus: extra score for each indication that matches 2+ tokens,
    // so drugs with a single tightly-matching indication beat drugs that merely
    // have many indications with scattered single-token hits.
    for (const ind of d.indications) {
      const indLower = plainClinicalText(ind).toLowerCase();
      const matchCount = tokens.filter(t => indLower.includes(t)).length;
      if (matchCount > 1) score += matchCount;
    }
    return score;
  };

  const getActiveTaskFilter = () =>
    PALETTE_TASK_FILTERS.find(filter => filter.id === activeTaskFilter) || PALETTE_TASK_FILTERS[0];

  const drugMatchesTaskFilter = (drug, taskId = activeTaskFilter) => {
    const filter = PALETTE_TASK_FILTERS.find(item => item.id === taskId) || PALETTE_TASK_FILTERS[0];
    if (!filter.sectionTypes) return true;
    const sectionTypes = new Set((drug?.sections || []).map(sec => sec?.type).filter(Boolean));
    return filter.sectionTypes.some(type => sectionTypes.has(type));
  };

  const drugMatchesPaletteScope = (drug, category = drug?.category) => {
    const matchesChip = activeChip === 'All' || String(category || drug?.category || '').startsWith(activeChip);
    const matchesClass = !activeClassFilter || drug?.class === activeClassFilter || drug?.subclass === activeClassFilter;
    return matchesChip && matchesClass;
  };

  const getTaskFilterCount = (taskId) => {
    let count = 0;
    drugMap.forEach((drug) => {
      if (drugMatchesPaletteScope(drug) && drugMatchesTaskFilter(drug, taskId)) count += 1;
    });
    return count;
  };

  const syncTaskChips = () => {
    if (!DOM.paletteTaskChips) return;
    DOM.paletteTaskChips.querySelectorAll('.palette-task-chip').forEach((button) => {
      const isActive = button.getAttribute('data-task-filter') === activeTaskFilter;
      button.classList.toggle('active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  };

  const buildTaskChips = () => {
    if (!DOM.paletteTaskChips) return;
    DOM.paletteTaskChips.innerHTML = PALETTE_TASK_FILTERS.map((filter) => {
      const count = getTaskFilterCount(filter.id);
      return `<button type="button" class="palette-task-chip${filter.id === activeTaskFilter ? ' active' : ''}" data-task-filter="${escHtml(filter.id)}" aria-pressed="${filter.id === activeTaskFilter ? 'true' : 'false'}">
        <span>${escHtml(filter.label)}</span>
        <span class="chip-count">${count}</span>
      </button>`;
    }).join('');
  };

  const handleSearch = (val) => {
    const searchTerm = val.trim().toLowerCase();
    let hasVisible = false;
    const nameMatchIds = new Set();
    // indMatchMap and mechCount are declared here so the footer block can access them
    // for an accurate total without re-querying the DOM.
    let indMatchMap = new Map();
    let mechCount = 0;

    sidebarCache.forEach(g => {
      let gVisible = false;
      g.items.forEach(i => {
        const matchesScope = drugMatchesPaletteScope(i.drug, g.category);
        const matchesTask = drugMatchesTaskFilter(i.drug);
        const match = matchesScope && matchesTask && (searchTerm === '' || i.search.includes(searchTerm));
        if (i.visible !== match) {
          if (i.el) setHidden(i.el, !match);
          i.visible = match;
        }
        if (i.el) {
          const nameEl = i.el.querySelector('.nav-name');
          if (nameEl) {
            const variantHtml = i.drug.variantLabel ? ` <span class="nav-variant">(${escHtml(i.drug.variantLabel)})</span>` : '';
            nameEl.innerHTML = (searchTerm && match)
              ? highlightSnippet(i.drug.name, [searchTerm]) + variantHtml
              : escHtml(i.drug.name) + variantHtml;
          }
        }
        if (match) {
          gVisible = true; hasVisible = true;
          if (searchTerm) nameMatchIds.add(i.id);
        }
      });
      if (g.visible !== gVisible) {
        setHidden(g.el, !gVisible);
        g.visible = gVisible;
      }
    });

    // Indication index search
    const indGroupEl = document.getElementById('indicationGroup');
    if (indGroupEl && searchTerm.length >= 2 && indicationIndex.size > 0) {
      const tokens = tokenizeIndication(searchTerm);
      tokens.forEach(token => {
        indicationIndex.forEach((drugIds, key) => {
          if (key.includes(token) || token.includes(key)) {
            drugIds.forEach(id => {
              if (!nameMatchIds.has(id) && !indMatchMap.has(id)) {
                const d = drugMap.get(id);
                if (d) {
                  if (drugMatchesPaletteScope(d) && drugMatchesTaskFilter(d)) {
                    indMatchMap.set(id, findBestIndication(d, tokens));
                  }
                }
              }
            });
          }
        });
      });

      if (indMatchMap.size > 0) {
        const sortedIndEntries = [...indMatchMap].sort(([idA], [idB]) => {
          const dA = drugMap.get(idA);
          const dB = drugMap.get(idB);
          const diff = (scoreIndication(dB, tokens, searchTerm)) - (scoreIndication(dA, tokens, searchTerm));
          if (diff !== 0) return diff;
          return (dA?.name || '').localeCompare(dB?.name || '');
        });
        const itemsEl = indGroupEl.querySelector('.indication-items');
        if (itemsEl) {
          const visibleEntries = sortedIndEntries.slice(0, IND_RESULTS_LIMIT);
          const hiddenEntries = sortedIndEntries.slice(IND_RESULTS_LIMIT);
          const renderEntry = ([id, snippet]) => {
            const d = drugMap.get(id);
            return d ? makeIndicationNavItemHtml(d, currentDrug && currentDrug.id === id, highlightSnippet(snippet, tokens)) : '';
          };
          let html = visibleEntries.map(renderEntry).join('');
          if (hiddenEntries.length > 0) {
            const hiddenHtml = hiddenEntries.map(renderEntry).join('');
            html += `<div class="ind-more-wrap"><div class="ind-hidden-items" hidden>${hiddenHtml}</div><button type="button" class="ind-show-more-btn">Show ${hiddenEntries.length} more\u2026</button></div>`;
          }
          itemsEl.innerHTML = html;
          const showMoreBtn = itemsEl.querySelector('.ind-show-more-btn');
          if (showMoreBtn) {
            showMoreBtn.addEventListener('click', () => {
              const hiddenEl = showMoreBtn.closest('.ind-more-wrap').querySelector('.ind-hidden-items');
              if (!hiddenEl) return;
              const expanded = !hiddenEl.hidden;
              setHidden(hiddenEl, expanded);
              showMoreBtn.textContent = expanded
                ? `Show ${hiddenEntries.length} more\u2026`
                : 'Show fewer';
            });
          }
        }
        setHidden(indGroupEl, false);
        hasVisible = true;
      } else {
        setHidden(indGroupEl, true);
      }
    } else if (indGroupEl) {
      setHidden(indGroupEl, true);
    }

    // Mechanism index search — shows drugs matched by class/subclass keyword
    // while respecting the active category/class/task constraints.
    const mechGroupEl = document.getElementById('mechanismGroup');
    if (mechGroupEl && searchTerm.length >= 2 && mechanismIndex.size > 0) {
      const mechMatchMap = new Map();
      // Normalise hyphens in the search term to match how the index keys are stored
      const mechSearchTerm = searchTerm.replace(/-/g, ' ');
      mechanismIndex.forEach((drugIds, mechKey) => {
        // Match if the stored mechanism phrase contains the search term or vice-versa
        if (mechKey.includes(mechSearchTerm) || mechSearchTerm.includes(mechKey)) {
          drugIds.forEach(id => {
            // Exclude drugs already shown in name/category or indication groups
            if (!nameMatchIds.has(id) && !indMatchMap.has(id) && !mechMatchMap.has(id)) {
              const d = drugMap.get(id);
              if (!d) return;
              if (drugMatchesPaletteScope(d) && drugMatchesTaskFilter(d)) {
                // Use the matching mechanism phrase as the context snippet
                mechMatchMap.set(id, d.class + (d.subclass && d.subclass !== d.class ? ' · ' + d.subclass : ''));
              }
            }
          });
        }
      });

      mechCount = mechMatchMap.size;
      if (mechMatchMap.size > 0) {
        const itemsEl = mechGroupEl.querySelector('.mechanism-items');
        if (itemsEl) {
          const mechEntries = [...mechMatchMap];
          const visibleMechEntries = mechEntries.slice(0, IND_RESULTS_LIMIT);
          const hiddenMechEntries = mechEntries.slice(IND_RESULTS_LIMIT);
          const renderMechEntry = ([id, mechLabel]) => {
            const d = drugMap.get(id);
            return d ? makeIndicationNavItemHtml(d, currentDrug && currentDrug.id === id, highlightSnippet(mechLabel, [mechSearchTerm])) : '';
          };
          let mechHtml = visibleMechEntries.map(renderMechEntry).join('');
          if (hiddenMechEntries.length > 0) {
            const hiddenMechHtml = hiddenMechEntries.map(renderMechEntry).join('');
            mechHtml += `<div class="ind-more-wrap"><div class="ind-hidden-items" hidden>${hiddenMechHtml}</div><button type="button" class="ind-show-more-btn">Show ${hiddenMechEntries.length} more\u2026</button></div>`;
          }
          itemsEl.innerHTML = mechHtml;
          const showMoreBtn = itemsEl.querySelector('.ind-show-more-btn');
          if (showMoreBtn) {
            showMoreBtn.addEventListener('click', () => {
              const hiddenEl = showMoreBtn.closest('.ind-more-wrap').querySelector('.ind-hidden-items');
              if (!hiddenEl) return;
              const expanded = !hiddenEl.hidden;
              setHidden(hiddenEl, expanded);
              showMoreBtn.textContent = expanded
                ? `Show ${hiddenMechEntries.length} more\u2026`
                : 'Show fewer';
            });
          }
        }
        setHidden(mechGroupEl, false);
        hasVisible = true;
      } else {
        setHidden(mechGroupEl, true);
      }
    } else if (mechGroupEl) {
      setHidden(mechGroupEl, true);
    }

    DOM.emptyState.classList.toggle('visible', !hasVisible);
    filterPinnedGroups(val);

    // Update footer count dynamically to show filtered vs total
    const footerCountEl = document.getElementById('paletteFooterCount');
    if (footerCountEl) {
      const nameCount = sidebarCache.reduce((n, g) => n + g.items.filter(i => i.visible).length, 0);
      const total = drugMap.size;
      const activeTask = getActiveTaskFilter();
      const isUnfiltered = searchTerm === '' && activeChip === 'All' && !activeClassFilter && activeTask.id === 'all';
      footerCountEl.textContent = isUnfiltered
        ? `${total} medications`
        : `${nameCount + indMatchMap.size + mechCount} of ${total} medications${activeTask.id === 'all' ? '' : ` · ${activeTask.label}`}`;
    }

    focusedPaletteIndex = -1;
  };

  const buildClassChips = () => {
    if (!DOM.paletteClassChips) return;
    // Only show class chips when a specific category is active.
    // Showing them for 'All' produces 50+ chips and clutters the search bar.
    if (activeChip === 'All') {
      setHidden(DOM.paletteClassChips, true);
      DOM.paletteClassChips.innerHTML = '';
      return;
    }
    // Collect unique classes and their drug counts visible under the current category filter
    const classCount = new Map();
    sidebarCache.forEach(g => {
      const matchesCategory = activeChip === 'All' || g.category.startsWith(activeChip);
      if (!matchesCategory) return;
      g.items.forEach(i => {
        const cls = i.drug.subclass || i.drug.class;
        if (cls) classCount.set(cls, (classCount.get(cls) || 0) + 1);
      });
    });

    if (classCount.size <= 1) {
      setHidden(DOM.paletteClassChips, true);
      DOM.paletteClassChips.innerHTML = '';
      return;
    }

    const totalVisible = [...classCount.values()].reduce((a, b) => a + b, 0);
    const sorted = [...classCount.keys()].sort();
    DOM.paletteClassChips.innerHTML =
      `<button type="button" class="palette-class-chip${!activeClassFilter ? ' active' : ''}" data-class="" aria-pressed="${!activeClassFilter ? 'true' : 'false'}">All classes <span class="chip-count">${totalVisible}</span></button>` +
      sorted.map(c =>
        `<button type="button" class="palette-class-chip${activeClassFilter === c ? ' active' : ''}" data-class="${escHtml(c)}" aria-pressed="${activeClassFilter === c ? 'true' : 'false'}">${escHtml(c)} <span class="chip-count">${classCount.get(c)}</span></button>`
      ).join('');
    setHidden(DOM.paletteClassChips, false);
  };

  const openPaletteWithClassFilter = (className) => {
    // Reset category to All so the class filter is never blocked by a stale category
    activeChip = 'All';
    activeTaskFilter = 'all';
    openPalette();
    // Sync category chip UI after openPalette rebuilds chips
    if (DOM.paletteChips) {
      DOM.paletteChips.querySelectorAll('.palette-chip').forEach(b => {
        const isActive = b.getAttribute('data-chip') === 'All';
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
    activeClassFilter = className || null;
    buildClassChips();
    buildTaskChips();
    handleSearch('');
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. PATIENT CONTEXT
  // ═══════════════════════════════════════════════════════════════════════════

  const PC_KEY = 'cg_patient_ctx';
  let patientCtx = { weight: '', egfr: '', pregnancy: 'none', hepatic: 'normal', age: '', allergies: [], sex: '', scr: '', qtc: '' };

  const hasStoredPatientCtx = () => {
    try {
      return window.localStorage.getItem(PC_KEY) != null;
    } catch (_) {
      return false;
    }
  };

  const removeStoredPatientCtx = () => {
    try {
      window.localStorage.removeItem(PC_KEY);
      return true;
    } catch (_) {
      return false;
    }
  };

  const isPatientCtxActive = () =>
    normalizePatientContext(patientCtx).active;

  const getCurrentPatientAlerts = () => getPatientAlerts(currentDrug, patientCtx);

  const clearPatientDecorations = () => {
    document.querySelectorAll('.pc-row-egfr, .pc-row-preg, .pc-row-hep, .pc-row-age, .pc-row-allergy, .pc-row-qtc').forEach(el =>
      el.classList.remove('pc-row-egfr', 'pc-row-preg', 'pc-row-hep', 'pc-row-age', 'pc-row-allergy', 'pc-row-qtc'));
    document.querySelectorAll('.pc-tag, .pc-calc').forEach(el => el.remove());
  };

  const validatePatientDraft = (draft) => {
    const errors = [];
    const check = (field, label, min, max) => {
      if (field === '' || field == null) return;
      const n = parseFloat(String(field));
      if (!Number.isFinite(n) || n < min || n > max) errors.push(`${label} must be ${min}-${max}.`);
    };
    check(draft.age, 'Age', 1, 110);
    check(draft.weight, 'Weight', 1, 300);
    check(draft.scr, 'Serum creatinine', 20, 2000);
    check(draft.egfr, 'eGFR', 0, 150);
    check(draft.qtc, 'QTc', 200, 700);
    return errors;
  };

  const getPatientContextChipLabels = (sourceCtx) => {
    const ctx = normalizePatientContext(sourceCtx);
    const chips = [];
    if (ctx.age != null) chips.push(`${Math.round(ctx.age)} years`);
    if (ctx.weight != null) chips.push(`${ctx.weight} kg`);
    if (ctx.sex) chips.push(ctx.sex === 'm' ? 'Male' : 'Female');
    if (ctx.manualEgfr != null) chips.push(`eGFR ${Math.round(ctx.manualEgfr)}`);
    else if (ctx.crcl != null) chips.push(`CrCl ${Math.round(ctx.crcl)}`);
    else if (ctx.scr != null) chips.push(`SCr ${Math.round(ctx.scr)}`);
    if (ctx.pregnancy !== 'none') chips.push(ctx.pregnancy === 'pregnant' ? 'Pregnant' : 'Lactating');
    if (ctx.hepatic !== 'normal') chips.push({ mild: 'Child-Pugh A', moderate: 'Child-Pugh B', severe: 'Child-Pugh C' }[ctx.hepatic]);
    if (ctx.qtc != null) chips.push(`QTc ${Math.round(ctx.qtc)}`);
    ctx.allergies.forEach(a => chips.push({ pcn: 'PCN allergy', sulfa: 'Sulfa', nsaid: 'NSAID', ceph: 'Ceph', macro: 'Macrolide', fluoro: 'Fluoro' }[a] || a));
    return chips;
  };

  const renderPatientChips = (sourceCtx, emptyText = 'No active patient parameters') => {
    const el = document.getElementById('ppActiveChips');
    if (!el) return;
    const chips = getPatientContextChipLabels(sourceCtx);
    el.innerHTML = chips.length
      ? chips.map(chip => `<span class="pp-active-chip">${escHtml(chip)}</span>`).join('')
      : `<span class="pp-active-empty">${escHtml(emptyText)}</span>`;
  };

  const renderActiveChips = () => {
    renderPatientChips(patientCtx);
  };

  const renderDraftChips = (draft) => {
    renderPatientChips(draft);
  };

  const renderPatientDraftPreview = (draft) => {
    const el = document.getElementById('ppLivePreview');
    if (!el) return;
    const ctx = normalizePatientContext(draft);
    if (!ctx.active) {
      el.className = 'pp-live-preview';
      el.innerHTML = '<div class="pp-live-title">Changes to check</div><div class="pp-live-text">No active patient parameters yet.</div>';
      return;
    }
    const chips = [];
    if (ctx.manualEgfr != null) chips.push(`eGFR ${Math.round(ctx.manualEgfr)}`);
    else if (ctx.crcl != null) chips.push(`CrCl ${Math.round(ctx.crcl)}`);
    if (ctx.qtc != null) chips.push(`QTc ${Math.round(ctx.qtc)}`);
    if (ctx.age != null && ctx.age >= 65) chips.push('older adult rows');
    if (ctx.age != null && ctx.age < 18) chips.push('paediatric rows');
    if (ctx.pregnancy !== 'none') chips.push(ctx.pregnancy === 'pregnant' ? 'pregnancy rows' : 'lactation rows');
    if (ctx.hepatic !== 'normal') chips.push('hepatic rows');
    if (ctx.allergies.length) chips.push('allergy rows');
    const alerts = currentDrug?.sections ? getPatientAlerts(currentDrug, draft) : [];
    const dangerCount = alerts.filter(a => a.severity === 'danger').length;
    const cautionCount = alerts.filter(a => a.severity === 'caution').length;
    const previewRows = alerts.slice(0, 3).map(a => {
      const inferred = a.source === 'fallback' ? ' · inferred text match' : '';
      return `<li><span>${escHtml(a.label || a.factor)}</span>${escHtml(a.sectionTitle)}${escHtml(inferred)}</li>`;
    }).join('');
    const summary = alerts.length
      ? `${alerts.length} matching row${alerts.length === 1 ? '' : 's'} for the current drug${dangerCount ? `, including ${dangerCount} contraindication flag${dangerCount === 1 ? '' : 's'}` : cautionCount ? `, including ${cautionCount} caution flag${cautionCount === 1 ? '' : 's'}` : ''}.`
      : currentDrug ? 'No matching rows found for the current drug.' : 'Select a drug to preview matching rows.';
    el.className = `pp-live-preview${dangerCount ? ' has-danger' : alerts.length ? ' has-matches' : ''}`;
    el.innerHTML = `<div class="pp-live-title">Changes to check</div><div class="pp-live-text">${escHtml(summary)}</div>${chips.length ? `<div class="pp-live-chips">${chips.map(c => `<span>${escHtml(c)}</span>`).join('')}</div>` : ''}${previewRows ? `<ul class="pp-live-list">${previewRows}</ul>` : ''}`;
  };

  const getAgeLabel = (v) => {
    if (v >= 65) return 'Elderly (≥65)';
    if (v < 18) return 'Paediatric (<18)';
    return '';
  };

  const getEgfrLabel = (v) => {
    if (v >= 90) return 'Normal (G1)';
    if (v >= 60) return 'Mild CKD (G2)';
    if (v >= 45) return 'Mild–Moderate CKD (G3a)';
    if (v >= 30) return 'Moderate–Severe CKD (G3b)';
    if (v >= 15) return 'Severe CKD (G4)';
    return 'Kidney Failure (G5)';
  };

  const getQtcLabel = (v) => {
    if (v >= 480) return { text: 'Prolonged ≥480 ms', cls: 'qtc-prolonged' };
    if (v >= 450) return { text: 'Borderline ≥450 ms', cls: 'qtc-borderline' };
    return { text: 'Normal', cls: 'qtc-normal' };
  };

  const updatePatientBadge = () => {
    const btn = document.getElementById('patientBtn');
    const text = document.getElementById('patientBtnText');
    if (!btn) return;
    const active = isPatientCtxActive();
    btn.classList.toggle('has-context', active);
    if (!text) return;
    if (!active) { text.textContent = 'Patient'; return; }
    const parts = [];
    if (patientCtx.weight) parts.push(`${patientCtx.weight} kg`);
    if (patientCtx.sex) parts.push(patientCtx.sex === 'm' ? 'M' : 'F');
    if (patientCtx.age) parts.push(`${patientCtx.age} yo`);
    if (patientCtx.egfr !== '') {
      parts.push(`eGFR ${patientCtx.egfr}`);
    } else if (patientCtx.scr !== '' && patientCtx.weight && patientCtx.age !== '' && patientCtx.sex) {
      const crcl = calcCrCl(parseFloat(patientCtx.scr), parseFloat(patientCtx.weight), parseFloat(patientCtx.age), patientCtx.sex);
      if (crcl !== null) parts.push(`CrCl ~${crcl}`);
    } else if (patientCtx.scr !== '') {
      parts.push(`SCr ${patientCtx.scr}`);
    }
    if (patientCtx.pregnancy !== 'none') parts.push(patientCtx.pregnancy === 'pregnant' ? 'Pregnant' : 'Lactating');
    if (patientCtx.hepatic !== 'normal') parts.push({ mild: 'CP-A', moderate: 'CP-B', severe: 'CP-C' }[patientCtx.hepatic] || '');
    if (patientCtx.qtc !== '') parts.push(`QTc ${patientCtx.qtc}`);
    const allergies = patientCtx.allergies || [];
    if (allergies.includes('pcn')) parts.push('PCN');
    if (allergies.includes('sulfa')) parts.push('Sulfa');
    if (allergies.includes('nsaid')) parts.push('NSAID');
    if (allergies.includes('ceph')) parts.push('Ceph');
    if (allergies.includes('macro')) parts.push('Macro');
    if (allergies.includes('fluoro')) parts.push('Fluoro');
    text.textContent = parts.join(' · ') || 'Patient';
  };

  const updateMatchCountPill = () => {
    const mc = document.getElementById('ppMatchCount');
    if (!mc) return;
    if (!currentDrug) {
      mc.textContent = 'No drug selected';
      mc.classList.remove('has-matches');
      return;
    }
    if (!isPatientCtxActive()) {
      mc.textContent = 'Set parameters to highlight relevant entries';
      mc.classList.remove('has-matches');
      return;
    }
    const rows = new Set(getCurrentPatientAlerts().map(a => `${a.secIndex}:${a.rowIndex}`));
    const n = rows.size;
    mc.textContent = n > 0 ? `${n} relevant entr${n === 1 ? 'y' : 'ies'}` : 'No relevant entries found';
    mc.classList.toggle('has-matches', n > 0);
  };

  const renderPatientAlertBanner = (alerts) => {
    const region = document.getElementById('patientAlertRegion');
    const banner = document.getElementById('patientAlertBanner');
    if (!banner) return;
    if (!alerts || alerts.length === 0) {
      if (region) region.hidden = true;
      banner.hidden = true;
      banner.innerHTML = '';
      updateMatchCountPill();
      return;
    }
    const hasDanger = alerts.some(a => a.severity === 'danger');
    const hasCaution = alerts.some(a => a.severity === 'caution');
    const tier = hasDanger ? 'danger' : hasCaution ? 'caution' : 'info';
    const headline = hasDanger ? 'Contraindicated for this patient' : hasCaution ? 'Patient-specific cautions' : 'Patient-specific notes';
    const icon = hasDanger ? '!' : hasCaution ? '!' : 'i';
    const seenIndexes = new Set();
    // Use <button> so clicks go through the content click delegation which
    // expands collapsed sections before scrolling — plain <a href> anchors
    // bypass that logic and leave the section collapsed.
    const linkEls = alerts.map(a => {
      const secIndex = typeof a.secIndex === 'number'
        ? a.secIndex
        : currentDrug?.sections?.findIndex(s => s.type === a.sectionType && s.title === a.sectionTitle);
      if (secIndex == null || secIndex === -1 || seenIndexes.has(secIndex)) return '';
      seenIndexes.add(secIndex);
      return `<button type="button" class="pa-section-link" data-sec-type="${escHtml(a.sectionType)}" data-sec-idx="${secIndex}">See ${escHtml(a.sectionTitle)}<span aria-hidden="true">↓</span></button>`;
    }).filter(Boolean);
    const itemsHtml = alerts.slice(0, 8).map(a => {
      const inferredClass = a.source === 'fallback' ? ' pa-item-inferred' : '';
      const verificationHtml = a.verificationText ? `<span class="pa-inferred-note">${escHtml(a.verificationText)}</span>` : '';
      const whyHtml = a.whyText ? `<span class="pa-why">Why matched: ${escHtml(a.whyText)}</span>` : '';
      const rowReferenceHtml = a.rowReference ? `<span class="pa-row-ref">Source row: ${escHtml(a.rowReference)}</span>` : '';
      return `<div class="pa-summary-item pa-item-${a.severity}${inferredClass}"><span class="pa-factor">${escHtml(a.label || a.factor || 'Relevant')}</span><span class="pa-summary-stack"><span class="pa-summary-text">${escHtml(a.text.replace(/^.*?—\s*/, ''))}${verificationHtml}</span>${whyHtml}${rowReferenceHtml}</span></div>`;
    }).join('');
    const moreHtml = alerts.length > 8 ? `<div class="pa-summary-item pa-item-${tier}"><span class="pa-summary-text">${alerts.length - 8} more relevant ${alerts.length - 8 === 1 ? 'row' : 'rows'}</span></div>` : '';
    if (region) region.hidden = false;
    banner.className = `patient-alert-banner pa-${tier}`;
    banner.hidden = false;
    banner.innerHTML = `<div class="pa-main"><div class="pa-heading"><span class="pa-marker" aria-hidden="true">${icon}</span><span class="pa-headline">${headline}</span></div><div class="pa-summary">${itemsHtml}${moreHtml}</div></div>${linkEls.length ? `<div class="pa-actions">${linkEls.join('')}</div>` : ''}`;
    updateMatchCountPill();
  };

  const annotateWeightDoses = (weight) => {
    document.querySelectorAll('#content .dose-amt, #content .dose-max').forEach(span => {
      if (span.querySelector('.pc-calc')) return;
      const m = span.textContent.match(/^([\d.]+(?:\s*[-–]\s*[\d.]+)?)\s*mg\/kg/i);
      if (!m) return;
      const parts = m[1].split(/\s*[-–]\s*/);
      const calc = document.createElement('span');
      calc.className = 'pc-calc';
      calc.textContent = ` = ${parts.map(p => (parseFloat(p) * weight).toFixed(1)).join('–')} mg`;
      span.appendChild(calc);
    });
  };

  const applyPatientContext = () => {
    clearPatientDecorations();
    const alerts = getCurrentPatientAlerts();
    renderPatientAlertBanner(alerts);
    if (!isPatientCtxActive()) {
      updateMatchCountPill();
      return;
    }
    requestAnimationFrame(() => {
      const weight = parseFloat(patientCtx.weight) || null;
      if (weight) annotateWeightDoses(weight);
      alerts.forEach(alert => {
        const rowEl = document.querySelector(`#content .sec-cell[data-sec-idx="${alert.secIndex}"][data-row-idx="${alert.rowIndex}"]`);
        if (!rowEl) return;
        const cls = PC_FACTOR_CLASS[alert.factor] || 'egfr';
        rowEl.classList.add(`pc-row-${cls}`);
        const td = rowEl.querySelector('.sec-cell-value');
        if (!td || td.querySelector(`.pc-tag-${alert.factor}`)) return;
        const tag = document.createElement('span');
        tag.className = `pc-tag pc-tag-${cls} pc-tag-${alert.factor}`;
        tag.textContent = alert.label || PC_FACTOR_LABEL[alert.factor] || 'Patient';
        td.prepend(tag);
      });

      updateMatchCountPill();
    });
  };

  const initPatientPanel = () => {
    updatePatientBadge();
    const patientBtn = document.getElementById('patientBtn');
    const panel = document.getElementById('patientPanel');
    if (!patientBtn || !panel) return;

    const ppWeight = document.getElementById('ppWeight');
    const ppEgfr = document.getElementById('ppEgfr');
    const ppPregnancy = document.getElementById('ppPregnancy');
    const ppHepatic = document.getElementById('ppHepatic');
    const ppEgfrHint = document.getElementById('ppEgfrHint');
    const ppAge = document.getElementById('ppAge');
    const ppAgeHint = document.getElementById('ppAgeHint');
    const ppScr = document.getElementById('ppScr');
    const ppScrHint = document.getElementById('ppScrHint');
    const ppQtc = document.getElementById('ppQtc');
    const ppQtcHint = document.getElementById('ppQtcHint');
    const ppAllergyPcn = document.getElementById('ppAllergyPcn');
    const ppAllergySulfa = document.getElementById('ppAllergySulfa');
    const ppAllergyNsaid = document.getElementById('ppAllergyNsaid');
    const ppAllergyCeph = document.getElementById('ppAllergyCeph');
    const ppAllergyMacro = document.getElementById('ppAllergyMacro');
    const ppAllergyFluoro = document.getElementById('ppAllergyFluoro');
    const ppValidation = document.getElementById('ppValidation');
    const ppApply = document.getElementById('ppApply');
    const ppStorageNotice = document.getElementById('ppStorageNotice');
    const ppRemoveStored = document.getElementById('ppRemoveStored');
    const sexBtns = panel.querySelectorAll('.pp-sex-btn');

    const syncStoredPatientNotice = () => {
      if (!ppStorageNotice) return;
      ppStorageNotice.hidden = !hasStoredPatientCtx();
    };

    const getDraftContext = () => {
      const allergies = [];
      if (ppAllergyPcn?.checked) allergies.push('pcn');
      if (ppAllergySulfa?.checked) allergies.push('sulfa');
      if (ppAllergyNsaid?.checked) allergies.push('nsaid');
      if (ppAllergyCeph?.checked) allergies.push('ceph');
      if (ppAllergyMacro?.checked) allergies.push('macro');
      if (ppAllergyFluoro?.checked) allergies.push('fluoro');
      const activeSexBtn = panel.querySelector('.pp-sex-btn.active');
      return {
        weight: ppWeight?.value ?? '',
        egfr: ppEgfr?.value ?? '',
        pregnancy: ppPregnancy?.value ?? 'none',
        hepatic: ppHepatic?.value ?? 'normal',
        age: ppAge?.value ?? '',
        sex: activeSexBtn?.dataset.value ?? '',
        scr: ppScr?.value ?? '',
        qtc: ppQtc?.value ?? '',
        allergies,
      };
    };

    const syncValidation = () => {
      const draft = getDraftContext();
      const errors = validatePatientDraft(draft);
      if (ppValidation) {
        ppValidation.classList.remove('pp-validation-info');
        ppValidation.hidden = errors.length === 0;
        ppValidation.innerHTML = errors.map(e => `<div>${escHtml(e)}</div>`).join('');
      }
      if (ppApply) ppApply.disabled = errors.length > 0;
      renderPatientDraftPreview(draft);
      renderDraftChips(draft);
      return errors;
    };

    const updateScrHint = () => {
      if (!ppScrHint) return;
      const scr = ppScr?.value ? parseFloat(ppScr.value) : null;
      const wt = ppWeight?.value ? parseFloat(ppWeight.value) : null;
      const age = ppAge?.value ? parseFloat(ppAge.value) : null;
      const sex = panel.querySelector('.pp-sex-btn.active')?.dataset.value || '';
      if (scr !== null && wt !== null && age !== null && sex) {
        const crcl = calcCrCl(scr, wt, age, sex);
        if (crcl !== null) {
          ppScrHint.textContent = `CrCl ≈ ${crcl} mL/min — ${getEgfrLabel(crcl)}`;
          return;
        }
      }
      ppScrHint.textContent = scr !== null ? 'Enter age, weight & sex for CrCl estimate' : '';
    };

    const syncMatchCount = () => updateMatchCountPill();

    const syncFields = () => {
      if (ppWeight) ppWeight.value = patientCtx.weight;
      if (ppEgfr) ppEgfr.value = patientCtx.egfr;
      if (ppPregnancy) ppPregnancy.value = patientCtx.pregnancy;
      if (ppHepatic) ppHepatic.value = patientCtx.hepatic;
      if (ppEgfrHint) ppEgfrHint.textContent = patientCtx.egfr !== '' ? getEgfrLabel(parseFloat(patientCtx.egfr)) : '';
      if (ppAge) ppAge.value = patientCtx.age;
      if (ppAgeHint) ppAgeHint.textContent = patientCtx.age !== '' ? getAgeLabel(parseFloat(patientCtx.age)) : '';
      if (ppScr) ppScr.value = patientCtx.scr;
      if (ppQtc) ppQtc.value = patientCtx.qtc;
      if (ppQtcHint) {
        if (patientCtx.qtc !== '') {
          const { text, cls } = getQtcLabel(parseFloat(patientCtx.qtc));
          ppQtcHint.textContent = text;
          ppQtcHint.className = `pp-qtc-hint ${cls}`;
        } else {
          ppQtcHint.textContent = '';
          ppQtcHint.className = 'pp-qtc-hint';
        }
      }
      sexBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.value === patientCtx.sex));
      updateScrHint();
      const allergies = patientCtx.allergies || [];
      if (ppAllergyPcn) ppAllergyPcn.checked = allergies.includes('pcn');
      if (ppAllergySulfa) ppAllergySulfa.checked = allergies.includes('sulfa');
      if (ppAllergyNsaid) ppAllergyNsaid.checked = allergies.includes('nsaid');
      if (ppAllergyCeph) ppAllergyCeph.checked = allergies.includes('ceph');
      if (ppAllergyMacro) ppAllergyMacro.checked = allergies.includes('macro');
      if (ppAllergyFluoro) ppAllergyFluoro.checked = allergies.includes('fluoro');
      renderActiveChips();
      syncValidation();
      syncMatchCount();
    };

    const openPanel = () => {
      closeMobileFabAll({ restoreFocus: false });
      syncStoredPatientNotice();
      syncFields();
      panel.classList.add('open');
      panel.setAttribute('aria-hidden', 'false');
      panel.removeAttribute('inert');
      patientBtn.setAttribute('aria-expanded', 'true');
      const firstFocus = panel.querySelector('.pp-sex-btn') || ppAge;
      if (firstFocus) firstFocus.focus();
    };

    const closePanel = () => {
      panel.classList.remove('open');
      panel.setAttribute('aria-hidden', 'true');
      panel.setAttribute('inert', '');
      patientBtn.setAttribute('aria-expanded', 'false');
      patientBtn.focus();
    };

    patientBtn.addEventListener('click', openPanel);
    document.getElementById('patientPanelBackdrop')?.addEventListener('click', closePanel);
    document.getElementById('patientPanelClose')?.addEventListener('click', closePanel);

    sexBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        sexBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        updateScrHint();
        syncValidation();
      });
    });

    if (ppEgfr && ppEgfrHint) {
      ppEgfr.addEventListener('input', () => {
        ppEgfrHint.textContent = ppEgfr.value ? getEgfrLabel(parseFloat(ppEgfr.value)) : '';
        syncValidation();
      });
    }

    if (ppAge && ppAgeHint) {
      ppAge.addEventListener('input', () => {
        ppAgeHint.textContent = ppAge.value ? getAgeLabel(parseFloat(ppAge.value)) : '';
        updateScrHint();
        syncValidation();
      });
    }

    if (ppScr) ppScr.addEventListener('input', () => { updateScrHint(); syncValidation(); });
    if (ppWeight) ppWeight.addEventListener('input', () => { updateScrHint(); syncValidation(); });
    if (ppPregnancy) ppPregnancy.addEventListener('change', syncValidation);
    if (ppHepatic) ppHepatic.addEventListener('change', syncValidation);
    [ppAllergyPcn, ppAllergySulfa, ppAllergyNsaid, ppAllergyCeph, ppAllergyMacro, ppAllergyFluoro]
      .forEach(input => input?.addEventListener('change', syncValidation));

    if (ppQtc && ppQtcHint) {
      ppQtc.addEventListener('input', () => {
        if (ppQtc.value) {
          const { text, cls } = getQtcLabel(parseFloat(ppQtc.value));
          ppQtcHint.textContent = text;
          ppQtcHint.className = `pp-qtc-hint ${cls}`;
        } else {
          ppQtcHint.textContent = '';
          ppQtcHint.className = 'pp-qtc-hint';
        }
        syncValidation();
      });
    }

    ppApply?.addEventListener('click', () => {
      if (syncValidation().length > 0) return;
      patientCtx = getDraftContext();
      updatePatientBadge();
      renderActiveChips();
      closePanel();
      if (currentDrug) applyPatientContext();
    });

    document.getElementById('ppClear')?.addEventListener('click', () => {
      patientCtx = { weight: '', egfr: '', pregnancy: 'none', hepatic: 'normal', age: '', allergies: [], sex: '', scr: '', qtc: '' };
      syncFields();
      updatePatientBadge();
      renderActiveChips();
      clearPatientDecorations();
      renderPatientAlertBanner([]);
      syncMatchCount();
    });

    ppRemoveStored?.addEventListener('click', () => {
      const removed = removeStoredPatientCtx();
      syncStoredPatientNotice();
      if (ppValidation) {
        ppValidation.hidden = false;
        ppValidation.classList.toggle('pp-validation-info', removed);
        ppValidation.innerHTML = removed
          ? '<div>Stored patient context was removed from this browser.</div>'
          : '<div>Stored patient context could not be removed in this browser.</div>';
      }
    });

    syncStoredPatientNotice();

    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closePanel(); patientBtn.focus(); }
      if (e.key === 'Tab' && panel.classList.contains('open')) {
        const focusables = getFocusableElements(panel);
        if (!focusables.length) return;
        e.preventDefault();
        const curIdx = focusables.indexOf(document.activeElement);
        const nextIdx = e.shiftKey
          ? (curIdx - 1 + focusables.length) % focusables.length
          : (curIdx + 1) % focusables.length;
        focusables[nextIdx].focus();
      }
    });
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. DRUG COMPARISON
  // ═══════════════════════════════════════════════════════════════════════════

  const MAX_COMPARE = 3;
  // Maximum results shown in the Indication and Mechanism sections before a
  // "show N more…" link appears.  Increase this value for a longer initial list.
  const IND_RESULTS_LIMIT = 12;
  let compareList = [];
  let compareViewOpen = false;
  let cvResizeObserver = null;
  let cvSwipeCleanup = null;
  let compareStacked = localStorage.getItem('cg_compare_stacked') === 'true';
  let compareTaskMode = localStorage.getItem('cg_compare_mode') || 'differences';

  const isInCompare = (id) => compareList.includes(id);

  const updateCompareBar = () => {
    const bar = document.getElementById('compareBar');
    if (!bar) return;
    const scrollBtn = getScrollTopControl();
    const mobileDock = document.getElementById('mobileClinicalDock');
    if (compareList.length === 0) {
      bar.classList.remove('visible');
      if (scrollBtn) scrollBtn.classList.remove('compare-bar-visible');
      if (mobileDock) mobileDock.classList.remove('compare-visible');
      updateCompareToggleBtn();
      return;
    }
    bar.classList.add('visible');
    if (scrollBtn) scrollBtn.classList.add('compare-bar-visible');
    if (mobileDock) mobileDock.classList.add('compare-visible');

    // Slot indicator dots (filled = drug added, empty = available slot)
    const slotsEl = document.getElementById('compareBarSlots');
    if (slotsEl) {
      slotsEl.innerHTML = Array.from({ length: MAX_COMPARE }, (_, i) => {
        const id = compareList[i];
        const d = id ? getDrugById(id) : null;
        if (d) return `<div class="${escHtml(withAccentClass('compare-bar-slot filled', d.accent))}" title="${escHtml(d.name)}"></div>`;
        return `<div class="compare-bar-slot" title="Empty slot"></div>`;
      }).join('');
    }

    // On mobile: reset to collapsed state whenever compare list changes
    if (window.innerWidth <= 600) {
      document.getElementById('compareBar')?.classList.remove('expanded');
    }

    // Drug chips — accent-coloured pill background
    const drugsEl = document.getElementById('compareBarDrugs');
    if (drugsEl) {
      drugsEl.innerHTML = compareList.map(id => {
        const d = getDrugById(id);
        if (!d) return '';
        return `<div class="${escHtml(withAccentClass('compare-bar-chip', d.accent))}">
          <span class="compare-bar-chip-name">${escHtml(d.name)}</span>
          <button class="compare-bar-chip-remove" data-remove="${escHtml(id)}" aria-label="Remove ${escHtml(d.name)}">×</button>
        </div>`;
      }).join('');
      drugsEl.querySelectorAll('.compare-bar-chip-remove').forEach(btn =>
        btn.addEventListener('click', () => removeFromCompare(btn.getAttribute('data-remove'))));
    }

    const hint = document.getElementById('compareBarHint');
    if (hint) {
      const rem = MAX_COMPARE - compareList.length;
      hint.textContent = compareList.length < 2
        ? `Add ${2 - compareList.length} more to compare`
        : rem > 0 ? `Up to ${rem} more` : 'Max reached';
    }

    const viewBtn = document.getElementById('compareViewBtn');
    if (viewBtn) viewBtn.disabled = compareList.length < 2;
    updateCompareToggleBtn();
  };

  const updateCompareToggleBtn = () => {
    if (!currentDrug) return;
    const active = isInCompare(currentDrug.id);
    document.querySelectorAll('#compareToggleBtn').forEach((btn) => {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-label', active ? 'Remove from comparison' : 'Add to comparison');
      btn.title = active ? 'Remove from comparison (C)' : 'Compare with another drug (C)';
    });
  };

  const addToCompare = (id) => {
    if (compareList.includes(id) || compareList.length >= MAX_COMPARE) return;
    compareList.push(id);
    updateCompareBar();
    if (compareViewOpen) { syncCompareHash('replace'); renderCompareTable(); }
  };

  const removeFromCompare = (id) => {
    compareList = compareList.filter(x => x !== id);
    updateCompareBar();
    if (compareList.length === 0 && compareViewOpen) closeCompareView();
    else if (compareViewOpen) {
      if (compareList.length >= 2) { syncCompareHash('replace'); renderCompareTable(); }
      else closeCompareView();
    }
  };

  const toggleCompare = (id) => {
    if (isInCompare(id)) removeFromCompare(id); else addToCompare(id);
  };

  const syncStackedToggleUI = (view) => {
    const stackToggle = document.getElementById('cvStackToggle');
    // At ≤360px the JS-driven force-stack takes precedence over the user toggle.
    view.classList.toggle('cv-stacked', narrowMQ.matches || compareStacked);
    if (stackToggle) {
      stackToggle.setAttribute('aria-pressed', compareStacked ? 'true' : 'false');
      stackToggle.setAttribute('aria-label', compareStacked ? 'Switch to side-by-side view' : 'Switch to stacked view');
      stackToggle.title = compareStacked ? 'Switch to side-by-side view' : 'Switch to stacked view';
    }
  };

  const openCompareView = async (opts = {}) => {
    if (compareList.length < 2) return;
    const view = document.getElementById('compareView');
    if (!view) return;
    closeMobileFabAll({ restoreFocus: false });
    compareViewOpen = true;
    view.classList.add('open');
    view.setAttribute('aria-hidden', 'false');
    view.removeAttribute('inert');
    syncStackedToggleUI(view);
    const countEl = document.getElementById('cvCount');
    if (countEl) countEl.textContent = `${compareList.length} drug${compareList.length > 1 ? 's' : ''}`;
    if (opts.updateHash !== false) syncCompareHash('push');
    await renderCompareTable();
    document.getElementById('compareClose')?.focus();
  };

  const closeCompareView = (opts = {}) => {
    const view = document.getElementById('compareView');
    if (!view) return;
    compareViewOpen = false;
    view.classList.remove('open');
    view.setAttribute('aria-hidden', 'true');
    view.setAttribute('inert', '');
    // Disconnect the resize observer and remove swipe listeners on every close path
    cvResizeObserver?.disconnect();
    cvResizeObserver = null;
    cvSwipeCleanup?.();
    cvSwipeCleanup = null;
    if (opts.updateHash !== false) restoreDrugHash();
    document.getElementById('compareViewBtn')?.focus();
  };

  const CV_SECTION_COLOURS = {
    summary: '#3730a3', dose: '#1e3a5f', form: '#0f766e',
    ind: '#7e22ce',     evid: '#0e7490', risk: '#c2410c',
    contra: '#9f1239',  inter: '#92400e', mon: '#166534',
    spec: '#0c4a6e',    pearl: '#86198f', sel: '#3d6b21',
    comp: '#9d174d',    safe: '#991b1b',  src: '#475569',
  };

  const CV_SECTIONS = [
    { key: 'summary', label: 'Summary' },
    { key: 'dose',    label: 'Dosing' },
    { key: 'form',    label: 'Formulation' },
    { key: 'ind',     label: 'Indications' },
    { key: 'evid',    label: 'Mechanism' },
    { key: 'risk',    label: 'Risk Profile' },
    { key: 'contra',  label: 'Contraindications' },
    { key: 'inter',   label: 'Interactions' },
    { key: 'mon',     label: 'Monitoring' },
    { key: 'pearl',   label: 'Clinical Pearls' },
    { key: 'sel',     label: 'Best Uses' },
    { key: 'comp',    label: 'Pros & Cons' },
    { key: 'spec',    label: 'Special Populations' },
    { key: 'safe',    label: 'Class Safety' },
    { key: 'src',     label: 'Sources' },
  ];
  const CV_TASK_MODES = [
    { id: 'differences', label: 'Differences', sectionTypes: null },
    { id: 'dosing', label: 'Dosing', sectionTypes: ['dose', 'form'] },
    { id: 'safety', label: 'Safety', sectionTypes: ['contra', 'risk', 'inter', 'safe', 'spec'] },
    { id: 'monitoring', label: 'Monitoring', sectionTypes: ['mon'] },
    { id: 'all', label: 'All sections', sectionTypes: 'all' },
  ];

  const normalizeCompareMode = () => {
    if (!CV_TASK_MODES.some(mode => mode.id === compareTaskMode)) compareTaskMode = 'differences';
    return compareTaskMode;
  };

  const getCompareGridTemplates = (count) => ({
    colsDrugValue: `repeat(${count}, minmax(0, 1fr))`,
    colsStatsValue: `minmax(110px, 140px) repeat(${count}, minmax(0, 1fr))`,
  });

  const getCompareSectionFingerprint = (drug, sectionKey) => {
    const sec = (drug.sections || []).find(s => s.type === sectionKey);
    if (!sec) return '__absent__';
    return (sec.rows || []).map(r => `${r.key}=${String(r.val || '').trim()}`).sort().join('|');
  };

  const renderCompareDrugHeader = (drug) => `
      <div class="${escHtml(withAccentClass('cv-drug-header', drug.accent))}">
        <div class="cv-drug-accent-bar"></div>
        <button class="cv-drug-remove-btn" data-remove="${escHtml(drug.slug)}" aria-label="Remove ${escHtml(drug.name)}" title="Remove ${escHtml(drug.name)}">×</button>
        <div class="cv-drug-tag">${escHtml(drug.tag)}</div>
        <div class="cv-drug-name">${escHtml(drug.name)}</div>
        <div class="cv-drug-sub">${escHtml(drug.class)} · ${escHtml(drug.subclass)}</div>
        ${renderSourceStatusChip(drug, 'cv-source-chip')}
      </div>`;

  const renderCompareMobileTabs = (drugs) => `<div class="cv-mobile-tabs" role="tablist" aria-label="Drug tabs">${
    drugs.map((drug, i) => `<button class="${escHtml(withAccentClass(`cv-mobile-tab${i === 0 ? ' active' : ''}`, drug.accent))}" data-tab-idx="${i}" role="tab" aria-selected="${i === 0}" tabindex="${i === 0 ? '0' : '-1'}">${escHtml(drug.name)}</button>`).join('')
  }</div>`;

  const renderCompareSectionCell = (drug, sectionKey) => {
    const sec = (drug.sections || []).find(s => s.type === sectionKey);
    const drugLabel = `<div class="${escHtml(withAccentClass('cv-stack-drug-label', drug.accent))}">${escHtml(drug.name)}</div>`;
    if (!sec) return `<div class="${escHtml(withAccentClass('cv-section-cell', drug.accent))}">${drugLabel}<div class="cv-empty-cell">Not available</div></div>`;
    const entries = (sec.rows || []).map(row => {
      const val = ["risk", "contra", "inter", "mon", "spec", "safe", "dose"].includes(sectionKey)
        ? renderRisk(row.val || '', sectionKey)
        : formatClinicalText(row.val || '', sectionKey);
      return `<div class="cv-cell-entry"><dt class="cv-cell-dt">${escHtml(row.key)}</dt><dd class="cv-cell-dd">${val}</dd></div>`;
    }).join('');
    return `<div class="${escHtml(withAccentClass('cv-section-cell', drug.accent))}">${drugLabel}<dl class="cv-cell-dl">${entries}</dl></div>`;
  };

  const renderCompareTable = async () => {
    const tableEl = document.getElementById('compareTable');
    if (!tableEl) return;
    const cvBody = tableEl.closest('.cv-body');
    const savedScrollLeft = cvBody ? cvBody.scrollLeft : 0;
    const savedScrollTop  = cvBody ? cvBody.scrollTop  : 0;
    renderAppStateInto(tableEl, {
      tone: "loading",
      title: "Loading comparison...",
      message: "Fetching selected medication details.",
    });

    let drugs;
    try {
      drugs = await Promise.all(compareList.map(async id => {
        const d = getDrugById(id);
        if (!d) throw new Error('Drug not found');
        if (d.sections) return d;
        return fetchDrug(d.slug || id);
      }));
    } catch(e) {
      renderAppStateInto(tableEl, {
        tone: "error",
        title: "Comparison unavailable",
        message: "One or more selected medications could not be loaded.",
      });
      return;
    }

    const n = drugs.length;
    const countEl = document.getElementById('cvCount');
    if (countEl) countEl.textContent = `${n} drug${n > 1 ? 's' : ''}`;
    const { colsDrugValue, colsStatsValue } = getCompareGridTemplates(n);
    const colsDrug = `grid-template-columns:${colsDrugValue}`;
    const colsStats = `grid-template-columns:${colsStatsValue}`;

    const headersHtml = drugs.map(renderCompareDrugHeader).join('');
    const tabsHtml = renderCompareMobileTabs(drugs);

    // ── Stats grid with numeric conditional formatting ───────────────────────
    const allLabels = [];
    drugs.forEach(d => (d.stats || []).forEach(s => { if (!allLabels.includes(s.label)) allLabels.push(s.label); }));
    const statsHtml = allLabels.map(lbl => {
      // Gather raw values for numeric comparison
      const values = drugs.map(d => {
        const s = (d.stats || []).find(x => x.label === lbl);
        return s ? s.value : null;
      });
      const hasStatDiff = new Set(values.map(v => v ?? '__missing__')).size > 1;
      // Try numeric comparison: extract leading number (e.g. "2.4 h", "30 mg")
      const nums = values.map(v => {
        if (v === null) return null;
        const m = v.match(/^([\d.]+)/);
        return m ? parseFloat(m[1]) : null;
      });
      const validNums = nums.filter(x => x !== null);
      const hasNumeric = validNums.length >= 2;
      const minNum = hasNumeric ? Math.min(...validNums) : null;
      const maxNum = hasNumeric ? Math.max(...validNums) : null;

      const cells = drugs.map((d, i) => {
        const s = (d.stats || []).find(x => x.label === lbl);
        if (!s) return `<div class="${escHtml(withAccentClass('cv-stat-value cv-stat-missing', d.accent))}" data-drug="${escHtml(d.name)}">—</div>`;
        let cls = s.cls === 'hi' ? ' hi' : s.cls === 'warn' ? ' warn' : s.cls === 'good' ? ' good' : '';
        // Apply numeric best/worst only when no manual cls override
        if (!cls && hasNumeric && nums[i] !== null && minNum !== maxNum) {
          if (nums[i] === minNum) cls = ' num-best';
          else if (nums[i] === maxNum) cls = ' num-worst';
        }
        return `<div class="${escHtml(withAccentClass(`cv-stat-value${cls}`, d.accent))}" data-drug="${escHtml(d.name)}">${escHtml(s.value)}</div>`;
      }).join('');
      return `<div class="cv-stat-row${hasStatDiff ? ' has-diff' : ' is-same'} cv-cols-stats-${n}"><div class="cv-stat-label">${escHtml(lbl)}</div>${cells}</div>`;
    }).join('');

    // ── Clinical section cells with DL layout + diff highlighting ───────────
    const sectionRows = CV_SECTIONS.map(({ key, label }) => {
      if (!drugs.some(d => (d.sections || []).some(s => s.type === key))) return '';
      // Compute diff: full content fingerprint (key + trimmed value) catches presence
      // divergence, row-key shape differences, AND value-level divergences (including
      // cases where keys match but one drug has a blank/absent value).
      const drugSectionFingerprints = drugs.map(d => getCompareSectionFingerprint(d, key));
      const hasDiff = new Set(drugSectionFingerprints).size > 1;
      const diffBadge = hasDiff ? '<span class="cv-diff-badge" aria-label="Differences found">Diff</span>' : '<span class="cv-same-badge" aria-label="No major differences">Same</span>';
      const cells = drugs.map(d => renderCompareSectionCell(d, key)).join('');

      return {
        key,
        label,
        hasDiff,
        html: `<div class="cv-section-row${hasDiff ? ' has-diff' : ' is-same'}" data-section-type="${key}">
        <div class="cv-section-title-row"><div class="cv-section-title-cell cv-section-title-${escHtml(key)}">${escHtml(label)}${diffBadge}</div></div>
        <div class="cv-section-cells cv-cols-drug-${n}">${cells}</div>
      </div>`,
      };
    }).filter(Boolean);

    const mode = normalizeCompareMode();
    const activeMode = CV_TASK_MODES.find(m => m.id === mode) || CV_TASK_MODES[0];
    const visibleSectionRows = sectionRows.filter(row => {
      if (mode === 'all') return true;
      if (mode === 'differences') return row.hasDiff;
      return Array.isArray(activeMode.sectionTypes) && activeMode.sectionTypes.includes(row.key);
    });
    const secHtml = visibleSectionRows.length
      ? visibleSectionRows.map(row => row.html).join('')
      : `<div class="cv-empty-mode">No ${escHtml(activeMode.label.toLowerCase())} differences found in the selected drug records.</div>`;
    const modeButtons = CV_TASK_MODES.map(modeDef =>
      `<button type="button" class="cv-mode-chip${modeDef.id === mode ? ' active' : ''}" data-cv-mode="${escHtml(modeDef.id)}" aria-pressed="${modeDef.id === mode ? 'true' : 'false'}">${escHtml(modeDef.label)}</button>`
    ).join('');
    const diffLabels = sectionRows.filter(row => row.hasDiff).map(row => row.label);
    const statDiffCount = allLabels.filter(lbl => {
      const values = drugs.map(d => {
        const s = (d.stats || []).find(x => x.label === lbl);
        return s ? s.value : null;
      });
      return new Set(values.map(v => v ?? '__missing__')).size > 1;
    }).length;
    const compareNote = [
      `Comparison: ${drugs.map(d => d.name).join(' vs ')}`,
      `Mode: ${activeMode.label}`,
      `Differing sections: ${diffLabels.length ? diffLabels.join(', ') : 'None found'}`,
      `Differing key stats: ${statDiffCount}`,
      '',
      'Source status:',
      ...drugs.map(d => `${d.name}: ${sourceStatusText(d)}`),
      '',
      'Review each full source row before changing management.',
    ].join('\n');
    const summaryItems = [
      diffLabels.length ? `${diffLabels.length} clinical section${diffLabels.length === 1 ? '' : 's'} differ: ${diffLabels.slice(0, 5).join(', ')}${diffLabels.length > 5 ? '...' : ''}.` : 'No differing clinical sections detected by exact row comparison.',
      statDiffCount ? `${statDiffCount} key stat${statDiffCount === 1 ? '' : 's'} differ.` : 'Key stats are unchanged or unavailable for comparison.',
      mode === 'differences' ? 'Showing only rows with detected differences.' : `Showing ${activeMode.label.toLowerCase()} rows.`,
    ];
    const summaryHtml = `<section class="cv-decision-summary" aria-label="Comparison summary">
      <div class="cv-summary-head">
        <div>
          <div class="cv-summary-title">What changes between these drugs</div>
          <div class="cv-summary-subtitle">Exact row comparison from the selected records, not a recommendation.</div>
        </div>
        ${renderCopyButton(compareNote, 'Copy comparison', 'cv-copy')}
      </div>
      <div class="cv-summary-list">${summaryItems.map(item => `<div class="cv-summary-item">${escHtml(item)}</div>`).join('')}</div>
    </section>`;

    tableEl.innerHTML = `
      ${tabsHtml}
      <div class="cv-mode-bar" role="group" aria-label="Comparison focus">${modeButtons}</div>
      ${summaryHtml}
      <div class="cv-drug-headers cv-sticky-headers cv-cols-drug-${n}">${headersHtml}</div>
      <div class="cv-section-heading">Key Stats</div>
      <div class="cv-stats-grid">${statsHtml}</div>
      <div class="cv-section-heading">Clinical Sections · ${escHtml(activeMode.label)}</div>
      <div class="cv-sections-grid">${secHtml}</div>`;

    tableEl.querySelectorAll('.cv-drug-remove-btn').forEach(btn =>
      btn.addEventListener('click', () => removeFromCompare(btn.getAttribute('data-remove'))));
    tableEl.querySelectorAll('.cv-mode-chip').forEach(btn =>
      btn.addEventListener('click', () => {
        compareTaskMode = btn.getAttribute('data-cv-mode') || 'differences';
        localStorage.setItem('cg_compare_mode', compareTaskMode);
        renderCompareTable();
      }));

    // ── Mobile tab switching — true single-column view ───────────────────────
    let activeMobileTab = 0;
    const isMobileView = () => window.innerWidth <= 600;

    const applyMobileTab = (idx) => {
      activeMobileTab = idx;
      // Update tab button visual state
      const tabBtns = tableEl.querySelectorAll('.cv-mobile-tab');
      tabBtns.forEach((btn, i) => {
        const drug = drugs[i];
        const isActive = i === idx;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        btn.setAttribute('tabindex', isActive ? '0' : '-1');
        setStyleText(btn, isActive ? `border-bottom-color:${drug.accent};color:var(--ink)` : "");
      });

      const view = document.getElementById('compareView');
      if (isMobileView()) {
        // Mark the overlay with a state class distinct from the real tab bar.
        view?.classList.add('cv-mobile-tab-mode');

        // Drug headers: collapse to single column and show only active card
        const headersGrid = tableEl.querySelector('.cv-drug-headers');
        if (headersGrid) setStyleText(headersGrid, 'grid-template-columns:1fr');
        tableEl.querySelectorAll('.cv-drug-header').forEach((el, i) => {
          setHidden(el, i !== idx);
          el.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
        });

        // Stats: show label + only active drug value per row
        tableEl.querySelectorAll('.cv-stat-row').forEach(row => {
          row.querySelectorAll('.cv-stat-value').forEach((el, i) => {
            setHidden(el, i !== idx);
            el.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
          });
          setStyleText(row, 'grid-template-columns:minmax(90px,120px) 1fr');
        });

        // Section cells: collapse to single column and show only active cell
        tableEl.querySelectorAll('.cv-section-cells').forEach(grid => {
          setStyleText(grid, 'grid-template-columns:1fr');
          grid.querySelectorAll('.cv-section-cell').forEach((el, i) => {
            setHidden(el, i !== idx);
            el.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
          });
        });
      } else {
        // Desktop: remove mobile-tab marker and restore all inline grid overrides
        view?.classList.remove('cv-mobile-tab-mode');
        const headersGrid = tableEl.querySelector('.cv-drug-headers');
        if (headersGrid) setStyleText(headersGrid, `grid-template-columns:${colsDrugValue}`);
        tableEl.querySelectorAll('.cv-drug-header').forEach(el => { setHidden(el, false); el.removeAttribute('aria-hidden'); });
        tableEl.querySelectorAll('.cv-stat-row').forEach(row => {
          row.querySelectorAll('.cv-stat-value').forEach(el => { setHidden(el, false); el.removeAttribute('aria-hidden'); });
          setStyleText(row, `grid-template-columns:${colsStatsValue}`);
        });
        tableEl.querySelectorAll('.cv-section-cells').forEach(grid => {
          setStyleText(grid, `grid-template-columns:${colsDrugValue}`);
          grid.querySelectorAll('.cv-section-cell').forEach(el => { setHidden(el, false); el.removeAttribute('aria-hidden'); });
        });
      }
    };

    tableEl.querySelectorAll('.cv-mobile-tab').forEach((btn, i) =>
      btn.addEventListener('click', () => applyMobileTab(i)));

    // ── Swipe gesture for mobile tab switching ───────────────────────────────
    // Remove any listeners from a previous renderCompareTable call before
    // re-attaching, so they don't accumulate across compare-list edits.
    cvSwipeCleanup?.();
    cvSwipeCleanup = null;

    // Attach to cv-body (the scrollable container) so swipes work anywhere in
    // the overlay content, not just on the tableEl itself.
    const swipeTarget = tableEl.closest('.cv-body') || tableEl;
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let swipeTracking = false;

    const onSwipeTouchStart = (e) => {
      if (!isMobileView()) return;
      const t = e.touches[0];
      swipeStartX = t.clientX;
      swipeStartY = t.clientY;
      swipeStartTime = Date.now();
      swipeTracking = true;
    };

    const onSwipeTouchMove = (e) => {
      // Suppress horizontal scroll while we're evaluating the gesture.
      // Only cancel default if the movement is clearly more horizontal than
      // vertical — this keeps normal vertical scrolling working.
      if (!swipeTracking || !isMobileView()) return;
      const t = e.touches[0];
      const dx = Math.abs(t.clientX - swipeStartX);
      const dy = Math.abs(t.clientY - swipeStartY);
      if (dx > dy && dx > 8) e.preventDefault();
    };

    const onSwipeTouchEnd = (e) => {
      if (!swipeTracking || !isMobileView()) return;
      swipeTracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - swipeStartX;
      const dy = t.clientY - swipeStartY;
      const elapsed = Date.now() - swipeStartTime;
      const velocity = Math.abs(dx) / (elapsed || 1); // px/ms

      // Ignore vertical-dominant gestures
      if (Math.abs(dy) > Math.abs(dx)) return;
      // Require either sufficient velocity or minimum distance
      if (velocity < 0.25 && Math.abs(dx) < 40) return;

      if (dx < 0 && activeMobileTab < drugs.length - 1) {
        // Swipe left → advance to next drug
        applyMobileTab(activeMobileTab + 1);
      } else if (dx > 0 && activeMobileTab > 0) {
        // Swipe right → go back to previous drug
        applyMobileTab(activeMobileTab - 1);
      }
    };

    swipeTarget.addEventListener('touchstart', onSwipeTouchStart, { passive: true });
    swipeTarget.addEventListener('touchmove',  onSwipeTouchMove,  { passive: false });
    swipeTarget.addEventListener('touchend',   onSwipeTouchEnd,   { passive: true });

    // Store cleanup so the next render or closeCompareView() can remove these
    // listeners regardless of how the overlay is dismissed.
    cvSwipeCleanup = () => {
      swipeTarget.removeEventListener('touchstart', onSwipeTouchStart);
      swipeTarget.removeEventListener('touchmove',  onSwipeTouchMove);
      swipeTarget.removeEventListener('touchend',   onSwipeTouchEnd);
    };

    // Apply tab layout immediately if on mobile
    if (isMobileView()) applyMobileTab(0);

    // Restore scroll position on desktop (no-op on mobile — we control layout instead)
    if (!isMobileView() && cvBody && (savedScrollLeft || savedScrollTop)) {
      cvBody.scrollLeft = savedScrollLeft;
      cvBody.scrollTop  = savedScrollTop;
    }

    // Resize: reapply when crossing the mobile breakpoint.
    // Use the hoisted cvResizeObserver so closeCompareView() can disconnect on
    // any close path (Escape, clear-all, hash change, etc.), not just the button.
    cvResizeObserver?.disconnect();
    cvResizeObserver = new ResizeObserver(() => {
      applyMobileTab(activeMobileTab);
    });
    cvResizeObserver.observe(document.body);
  };

  const initCompare = () => {
    document.getElementById('compareViewBtn')?.addEventListener('click', openCompareView);
    document.getElementById('compareClearBtn')?.addEventListener('click', () => {
      compareList = [];
      updateCompareBar();
      if (compareViewOpen) closeCompareView();
    });
    document.getElementById('compareClose')?.addEventListener('click', closeCompareView);

    // Mobile compare bar: tap the pill to expand from compact → full
    const barInner = document.querySelector('.compare-bar-inner');
    if (barInner) {
      barInner.addEventListener('click', (e) => {
        const bar = document.getElementById('compareBar');
        if (!bar || window.innerWidth > 600) return;
        // Only toggle if the click wasn't on an interactive child (button)
        if (e.target.closest('button')) return;
        bar.classList.toggle('expanded');
      });
    }

    const stackToggle = document.getElementById('cvStackToggle');
    if (stackToggle) {
      stackToggle.addEventListener('click', () => {
        const view = document.getElementById('compareView');
        if (!view) return;
        compareStacked = !compareStacked;
        if (compareStacked) {
          localStorage.setItem('cg_compare_stacked', 'true');
        } else {
          localStorage.removeItem('cg_compare_stacked');
        }
        syncStackedToggleUI(view);
      });
    }
  };

  const bootstrapApp = async () => {
    if (isInitialized) return;
    isInitialized = true;
    document.documentElement.dataset.drugGuideReady = 'false';

    // Platform-aware keyboard shortcut badge
    const kbdBadge = document.querySelector('.palette-btn-kbd');
    if (kbdBadge) {
      const isMac = /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.userAgent);
      kbdBadge.textContent = isMac ? '⌘K' : 'Ctrl K';
    }

    // Show loading indicator while fetching drug index
    const contentEl = document.getElementById('content');
    if (contentEl) {
      renderAppStateInto(contentEl, {
        tone: "loading",
        title: "Loading medications...",
        message: "Preparing the clinical guide.",
      });
    }

    let categoriesData;
    try {
      categoriesData = await fetchDrugCategories();
    } catch(e) {
      console.error("Clinical Drug Guide failed to load medication index", e);
      if (contentEl) {
        renderAppStateInto(contentEl, {
          tone: "error",
          title: "Medication data unavailable",
          message: "The medication database could not be loaded. Check your connection and try again.",
          actionLabel: "Reload",
          actionId: "reloadMedicationData",
        });
        contentEl.querySelector("#reloadMedicationData")?.addEventListener("click", () => {
          location.reload();
        }, { once: true });
      }
      return;
    }

    const database = normalizeDatabase(categoriesData.flatMap(g => g.drugs));
    if (!database.length) {
      if (contentEl) {
        renderAppStateInto(contentEl, {
          tone: "empty",
          title: "No medications available",
          message: "The API returned an empty medication index.",
        });
      }
      return;
    }
    database.forEach(d => drugMap.set(d.slug, d));

    // Build indication inverted index: token → Set of drugIds
    indicationIndex = new Map();
    database.forEach(d => {
      if (!d.indications || !d.indications.length) return;
      const tokens = tokenizeIndication(d.indications.join(' '));
      tokens.forEach(token => {
        if (!indicationIndex.has(token)) indicationIndex.set(token, new Set());
        indicationIndex.get(token).add(d.id);
      });
    });

    // Build mechanism index: normalized class/subclass phrase → Set of drugIds
    // This powers "By mechanism" search (e.g. "beta blocker", "ACE inhibitor", "SSRI")
    // Hyphens are normalised to spaces so "Beta-Blocker" and "Beta Blocker" both match.
    mechanismIndex = new Map();
    database.forEach(d => {
      [d.class, d.subclass].forEach(mech => {
        if (!mech) return;
        const key = mech.toLowerCase().trim().replace(/-/g, ' ');
        if (!key) return;
        if (!mechanismIndex.has(key)) mechanismIndex.set(key, new Set());
        mechanismIndex.get(key).add(d.id);
      });
    });

    // Merge clinician synonym map into the mechanism index.
    // Each synonym key maps to the union of drug IDs from one or more existing
    // class/subclass entries, so lay terms like "water pill" or "blood thinner"
    // resolve to the same drugs as their clinical equivalents.
    mergeMechanismSynonyms(mechanismIndex, MECHANISM_SYNONYMS);

    DOM.paletteList = document.getElementById("paletteList");
    DOM.emptyState = document.getElementById("emptyState");
    DOM.content = document.getElementById("content");
    DOM.main = document.getElementById("main");
    DOM.palette = document.getElementById('palette');
    DOM.paletteBackdrop = document.getElementById('paletteBackdrop');
    DOM.paletteInput = document.getElementById('paletteInput');
    DOM.paletteBtn = document.getElementById('paletteBtn');
    DOM.currentDrugChip = document.getElementById('currentDrugChip');
    DOM.favouritesBtn = document.getElementById('favouritesBtn');
    DOM.favouritesBtnCount = document.getElementById('favouritesBtnCount');
    DOM.favouritesPanel = document.getElementById('favouritesPanel');
    DOM.favouritesBackdrop = document.getElementById('favouritesBackdrop');
    DOM.favouritesPanelContent = document.getElementById('favouritesPanelContent');
    DOM.favouritesPanelClose = document.getElementById('favouritesPanelClose');
    DOM.favouritesSearch = document.getElementById('favouritesSearch');
    DOM.favouritesSummary = document.getElementById('favouritesSummary');
    DOM.favouritesList = document.getElementById('favouritesList');
    DOM.favouritesEmpty = document.getElementById('favouritesEmpty');
    DOM.favouritesSearchOpen = document.getElementById('favouritesSearchOpen');
    DOM.quickPrescribingPanel = document.getElementById('quickPrescribingPanel');
    DOM.quickPrescribingBackdrop = document.getElementById('quickPrescribingBackdrop');
    DOM.quickPrescribingContent = document.getElementById('quickPrescribingContent');
    DOM.quickPrescribingHeader = document.getElementById('quickPrescribingHeader');
    DOM.quickPrescribingBody = document.getElementById('quickPrescribingBody');
    DOM.userGuidePanel = document.getElementById('userGuidePanel');
    DOM.userGuideBackdrop = document.getElementById('userGuideBackdrop');
    DOM.userGuideContent = document.getElementById('userGuideContent');
    DOM.userGuideHeader = document.getElementById('userGuideHeader');
    DOM.userGuideBody = document.getElementById('userGuideBody');

    headerObserver = new IntersectionObserver(() => {
      scheduleStickyHeaderSync();
    }, { root: DOM.main, threshold: 0, rootMargin: '0px' });
    DOM.main?.addEventListener('scroll', scheduleStickyHeaderSync, { passive: true });
    window.addEventListener('resize', scheduleStickyHeaderSync, { passive: true });
    window.addEventListener('resize', syncClinicalBriefJumpTargets, { passive: true });
    window.addEventListener('resize', syncPatientAlertPlacement, { passive: true });

    sidebarCache = [];
    const categories = categoriesData.map(g => g.category);

    const html = categoriesData.map(g => {
      const cat = g.category;
      const groupDrugs = g.drugs.map(d => drugMap.get(d.slug)).filter(Boolean);
      const cacheGroup = { el: null, items: [], visible: true, category: cat };
      const itemsHtml = groupDrugs.map(d => {
        const searchString = `${d.name} ${d.class} ${d.subclass} ${cat} ${d.tag} ${d.variantLabel || ''}`.toLowerCase();
        cacheGroup.items.push({ el: null, drug: d, id: d.id, search: searchString, visible: true });
        return makeNavItemHtml(d, false);
      }).join("");
      sidebarCache.push(cacheGroup);
      return `<div class="cat-group"><div class="cat-label">${escHtml(cat)}</div>${itemsHtml}</div>`;
    }).join("");

    DOM.paletteList.insertAdjacentHTML('beforeend', html);

    // Append indication group after category groups so it renders below name results
    DOM.paletteList.insertAdjacentHTML('beforeend', `<div id="indicationGroup" class="palette-search-group" hidden><div class="cat-label ind-search-label"><svg aria-hidden="true" focusable="false" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Matching Indications</div><div class="indication-items"></div></div>`);

    // Append mechanism group after indication group
    DOM.paletteList.insertAdjacentHTML('beforeend', `<div id="mechanismGroup" class="palette-search-group" hidden><div class="cat-label mech-search-label"><svg aria-hidden="true" focusable="false" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M2 12h3M19 12h3M4.22 19.78l2.12 2.12M17.66 6.34l2.12 2.12"/></svg>By Mechanism</div><div class="mechanism-items"></div></div>`);

    const groupNodes = DOM.paletteList.querySelectorAll('.cat-group');
    groupNodes.forEach((gel, i) => {
      sidebarCache[i].el = gel;
      const itemNodes = gel.querySelectorAll('.nav-item');
      itemNodes.forEach((iel, j) => { sidebarCache[i].items[j].el = iel; });
    });

    // Build category chips
    const categorySet = ['All', ...categories.map(cat => {
      return cat.split(' - ')[0].split(' \u2014 ')[0].trim();
    }).filter((v, i, a) => a.indexOf(v) === i)];

    DOM.paletteChips = document.getElementById('paletteChips');
    DOM.paletteChips.innerHTML = categorySet.map(c =>
      `<button type="button" class="palette-chip${c === 'All' ? ' active' : ''}" data-chip="${escHtml(c)}" aria-pressed="${c === 'All' ? 'true' : 'false'}">${escHtml(c)}</button>`
    ).join('');

    DOM.paletteChips.addEventListener('click', e => {
      const chip = e.target.closest('.palette-chip');
      if (!chip) return;
      activeChip = chip.getAttribute('data-chip');
      DOM.paletteChips.querySelectorAll('.palette-chip').forEach(b => {
        const isActive = b.getAttribute('data-chip') === activeChip;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      // Reset class filter when switching categories
      activeClassFilter = null;
      buildClassChips();
      buildTaskChips();
      handleSearch(DOM.paletteInput.value);
    });

    DOM.paletteTaskChips = document.getElementById('paletteTaskChips');
    buildTaskChips();
    DOM.paletteTaskChips?.addEventListener('click', e => {
      const chip = e.target.closest('.palette-task-chip');
      if (!chip) return;
      activeTaskFilter = chip.getAttribute('data-task-filter') || 'all';
      syncTaskChips();
      handleSearch(DOM.paletteInput.value);
    });

    DOM.paletteClassChips = document.getElementById('paletteClassChips');
    setHidden(DOM.paletteClassChips, true);
    DOM.paletteClassChips.addEventListener('click', e => {
      const chip = e.target.closest('.palette-class-chip');
      if (!chip) return;
      const cls = chip.getAttribute('data-class');
      activeClassFilter = cls || null;
      DOM.paletteClassChips.querySelectorAll('.palette-class-chip').forEach(b => {
        const isActive = b.getAttribute('data-class') === (activeClassFilter || '');
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      buildTaskChips();
      handleSearch(DOM.paletteInput.value);
    });

    DOM.paletteClear = document.getElementById('paletteClear');
    DOM.paletteInput.addEventListener('input', e => {
      if (searchDebounce) clearTimeout(searchDebounce);
      const val = e.target.value;
      searchDebounce = setTimeout(() => handleSearch(val), 150);
      if (DOM.paletteClear) DOM.paletteClear.hidden = !val;
    });
    if (DOM.paletteClear) {
      DOM.paletteClear.addEventListener('click', () => {
        if (searchDebounce) clearTimeout(searchDebounce);
        DOM.paletteInput.value = '';
        DOM.paletteClear.hidden = true;
        handleSearch('');
        DOM.paletteInput.focus();
      });
    }

    DOM.paletteBtn.addEventListener('click', openPalette);
    DOM.paletteBackdrop.addEventListener('click', closePalette);
    DOM.favouritesBtn?.addEventListener('click', openFavouritesPanel);
    DOM.favouritesBackdrop?.addEventListener('click', () => closeFavouritesPanel());
    DOM.favouritesPanelClose?.addEventListener('click', () => closeFavouritesPanel());
    DOM.favouritesSearch?.addEventListener('input', renderFavouritesPanel);
    DOM.quickPrescribingBackdrop?.addEventListener('click', () => closeQuickPrescribingPanel());
    DOM.quickPrescribingPanel?.addEventListener('click', (e) => {
      const copyBtn = e.target.closest('.copy-action');
      if (!copyBtn) return;
      e.preventDefault();
      e.stopPropagation();
      copyFromButton(copyBtn);
    });
    DOM.userGuideBackdrop?.addEventListener('click', () => closeUserGuidePanel());
    DOM.favouritesSearchOpen?.addEventListener('click', () => {
      closeFavouritesPanel({ restoreFocus: false });
      openPalette();
    });
    DOM.favouritesList?.addEventListener('click', (e) => {
      const removeBtn = e.target.closest('.favourite-remove');
      if (removeBtn) {
        const id = removeBtn.getAttribute('data-id');
        if (id && getFavs().includes(resolveDrugId(id))) toggleFav(id);
        syncFavouriteSurfaces();
        return;
      }
      const openBtn = e.target.closest('.favourite-open');
      if (!openBtn) return;
      const drugId = openBtn.getAttribute('data-id');
      const d = getDrugById(drugId);
      if (d) {
        closeFavouritesPanel({ restoreFocus: false });
        showDrug(d);
      }
    });
    syncFavouriteSurfaces();

    DOM.paletteList.addEventListener('click', (e) => {
      const item = e.target.closest('.nav-item');
      if (!item) return;
      const drugId = item.getAttribute('data-id');
      const d = getDrugById(drugId);
      if (d) { showDrug(d); closePalette(); }
    });

    DOM.paletteList.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const item = e.target.closest('.nav-item');
        if (item) { e.preventDefault(); item.click(); }
      }
    });

    // Use AbortController so a subsequent script execution (e.g. hot-reload)
    // cleanly removes the previous listener before registering a new one —
    // this prevents both duplicate keydown handlers and stale closures.
    if (window.__cg_eventsController) window.__cg_eventsController.abort();
    const _eventsController = new AbortController();
    window.__cg_eventsController = _eventsController;
    {
      document.addEventListener('keydown', (e) => {
        const activeEl = document.activeElement;

        const isPaletteOpen = DOM.palette.classList.contains('open');
        const isFavouritesOpen = DOM.favouritesPanel?.classList.contains('open');
        const isQuickPrescribingOpen = DOM.quickPrescribingPanel?.classList.contains('open');
        const isUserGuideOpen = DOM.userGuidePanel?.classList.contains('open');
        const isMobileFabOpen = mobileFabIsOpen();

        if ((e.key === 'k' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          if (isUserGuideOpen) closeUserGuidePanel({ restoreFocus: false });
          if (isQuickPrescribingOpen) closeQuickPrescribingPanel({ restoreFocus: false });
          if (isFavouritesOpen) closeFavouritesPanel({ restoreFocus: false });
          if (isPaletteOpen) { closePalette(); } else { openPalette(); }
        }

        // Type-anywhere-to-search: a single printable character while the palette
        // is closed and no other input/textarea is focused opens the palette and
        // seeds the search box with that character.
        // Exclude the drug-level shortcut keys (f/p/c) so they don't open the
        // palette AND fire a drug action simultaneously.
        if (
          !isPaletteOpen &&
          !isFavouritesOpen &&
          !isQuickPrescribingOpen &&
          !isUserGuideOpen &&
          e.key.length === 1 &&
          !e.metaKey && !e.ctrlKey && !e.altKey &&
          activeEl.tagName !== 'INPUT' &&
          activeEl.tagName !== 'TEXTAREA' &&
          !activeEl.isContentEditable &&
          e.key !== 'f' && e.key !== 'p' && e.key !== 'c'
        ) {
          openPalette();
          // Seed the input with the pressed character after the palette opens
          if (paletteSeedTimer) clearTimeout(paletteSeedTimer);
          paletteSeedTimer = setTimeout(() => {
            paletteSeedTimer = null;
            if (DOM.palette.classList.contains('open') && DOM.paletteInput) {
              DOM.paletteInput.value = e.key;
              if (DOM.paletteClear) DOM.paletteClear.hidden = false;
              handleSearch(e.key);
            }
          }, 35);
        }

        if (e.key === 'Escape' && isPaletteOpen) {
          e.preventDefault();
          closePalette();
        }

        if (e.key === 'Escape' && isMobileFabOpen) {
          e.preventDefault();
          closeMobileFabAll({ restoreFocus: true });
        }

        if (e.key === 'Escape' && isFavouritesOpen) {
          e.preventDefault();
          closeFavouritesPanel();
        }

        if (e.key === 'Escape' && isQuickPrescribingOpen) {
          e.preventDefault();
          closeQuickPrescribingPanel();
        }

        if (e.key === 'Escape' && isUserGuideOpen) {
          e.preventDefault();
          closeUserGuidePanel();
        }

        // Escape closes any open hero schedule explainer tooltip
        if (e.key === 'Escape') {
          const openSched = document.querySelector('.hero-schedule[aria-expanded="true"]');
          if (openSched) {
            openSched.setAttribute('aria-expanded', 'false');
            const t = openSched.querySelector('.hero-tooltip');
            if (t) t.hidden = true;
            try { openSched.focus(); } catch (_) { /* noop */ }
          }
        }

        // Drug-level shortcuts: f = favourite, c = compare (palette must be closed)
        if (!isPaletteOpen && !isFavouritesOpen && !isQuickPrescribingOpen && !isUserGuideOpen && !e.metaKey && !e.ctrlKey && !e.altKey &&
            activeEl.tagName !== 'INPUT' && activeEl.tagName !== 'TEXTAREA' && !activeEl.isContentEditable) {
          if (e.key === 'f') {
            const btn = document.getElementById('favBtn');
            if (btn) { e.preventDefault(); btn.click(); }
          } else if (e.key === 'c') {
            if (currentDrug) { e.preventDefault(); toggleCompare(currentDrug.id); }
          }
        }

        if (e.key === 'Escape' && compareViewOpen) { e.preventDefault(); closeCompareView(); }

        if (e.key === 'Tab' && compareViewOpen) {
          const compareView = document.getElementById('compareView');
          const focusables = getFocusableElements(compareView);
          if (focusables.length) {
            e.preventDefault();
            const curIdx = focusables.indexOf(document.activeElement);
            const nextIdx = e.shiftKey
              ? (curIdx - 1 + focusables.length) % focusables.length
              : (curIdx + 1) % focusables.length;
            focusTrapTarget(focusables[nextIdx]);
          }
        }

        if (isPaletteOpen) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setFocusedItem(focusedPaletteIndex + 1);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusedItem(focusedPaletteIndex - 1);
          } else if (e.key === 'Enter' && focusedPaletteIndex >= 0) {
            e.preventDefault();
            const items = getPaletteItems();
            if (items[focusedPaletteIndex]) items[focusedPaletteIndex].click();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const focusables = getPaletteFocusables();
            if (!focusables.length) return;
            const curIdx = focusables.indexOf(document.activeElement);
            const nextIdx = e.shiftKey
              ? (curIdx - 1 + focusables.length) % focusables.length
              : (curIdx + 1) % focusables.length;
            focusTrapTarget(focusables[nextIdx]);
          }
        }

        if (isFavouritesOpen && e.key === 'Tab') {
          e.preventDefault();
          const focusables = getFavouritesFocusables();
          if (!focusables.length) return;
          const curIdx = focusables.indexOf(document.activeElement);
          const nextIdx = e.shiftKey
            ? (curIdx - 1 + focusables.length) % focusables.length
            : (curIdx + 1) % focusables.length;
          focusTrapTarget(focusables[nextIdx]);
        }

        if (isQuickPrescribingOpen && e.key === 'Tab') {
          e.preventDefault();
          const focusables = getQuickPrescribingFocusables();
          if (!focusables.length) return;
          const curIdx = focusables.indexOf(document.activeElement);
          const nextIdx = e.shiftKey
            ? (curIdx - 1 + focusables.length) % focusables.length
            : (curIdx + 1) % focusables.length;
          focusTrapTarget(focusables[nextIdx]);
        }

        if (isUserGuideOpen && e.key === 'Tab') {
          e.preventDefault();
          const focusables = getUserGuideFocusables();
          if (!focusables.length) return;
          const curIdx = focusables.indexOf(document.activeElement);
          const nextIdx = e.shiftKey
            ? (curIdx - 1 + focusables.length) % focusables.length
            : (curIdx + 1) % focusables.length;
          focusTrapTarget(focusables[nextIdx]);
        }
      }, { signal: _eventsController.signal });

      // Outside-click closes any open hero schedule explainer tooltip.  Bound
      // on document with the same AbortController signal so hot-reload re-init
      // cleanly removes the previous listener (no duplicate handler leaks).
      document.addEventListener('click', e => {
        const userGuideBtn = e.target.closest('[data-action="open-user-guide"]');
        if (userGuideBtn) {
          e.preventDefault();
          openUserGuidePanel();
          return;
        }

        const openSched = document.querySelector('.hero-schedule[aria-expanded="true"]');
        if (!openSched) return;
        if (openSched.contains(e.target)) return;
        openSched.setAttribute('aria-expanded', 'false');
        const t = openSched.querySelector('.hero-tooltip');
        if (t) t.hidden = true;
      }, { signal: _eventsController.signal });
    }

    // Content click delegation: fav button + section collapse + pa-section-link
    DOM.content.addEventListener('click', e => {
      const copyBtn = e.target.closest('.copy-action');
      if (copyBtn) {
        e.preventDefault();
        e.stopPropagation();
        copyFromButton(copyBtn);
        return;
      }

      const quickPrescribingBtn = e.target.closest('[data-action="open-quick-prescribing"]');
      if (quickPrescribingBtn) {
        e.preventDefault();
        openQuickPrescribingPanel();
        return;
      }

      const userGuideBtn = e.target.closest('[data-action="open-user-guide"]');
      if (userGuideBtn) {
        e.preventDefault();
        e.stopPropagation();
        openUserGuidePanel();
        return;
      }

      const taskJump = e.target.closest('.clinical-brief-item');
      if (taskJump) {
        const secType = taskJump.getAttribute('data-sec-type');
        const secIdx = taskJump.getAttribute('data-sec-idx');
        if (secType != null && secIdx != null) jumpToClinicalSection(secType, secIdx);
        return;
      }

      // Patient-alert banner "See <Section>" buttons: expand collapsed section then scroll.
      const paLink = e.target.closest('.pa-section-link');
      if (paLink) {
        const secType = paLink.getAttribute('data-sec-type');
        const secIdx  = paLink.getAttribute('data-sec-idx');
        jumpToClinicalSection(secType, secIdx);
        return;
      }
      // Hero tag pill: open palette pre-filled with the tag string so the user
      // can browse other medications sharing the same short label.
      const tagBtn = e.target.closest('.hero-badge[data-action="filter-tag"]');
      if (tagBtn) {
        const tag = tagBtn.getAttribute('data-tag');
        if (tag) {
          openPalette();
          DOM.paletteInput.value = tag;
          handleSearch(tag);
        }
        return;
      }
      // Hero schedule pill: toggle a small explainer tooltip describing what
      // the Australian Poisons Standard schedule means.
      const schedBtn = e.target.closest('.hero-schedule[data-action="explain-schedule"]');
      if (schedBtn) {
        const tip = schedBtn.querySelector('.hero-tooltip');
        const isOpen = schedBtn.getAttribute('aria-expanded') === 'true';
        document.querySelectorAll('.hero-schedule[aria-expanded="true"]').forEach(b => {
          b.setAttribute('aria-expanded', 'false');
          const t = b.querySelector('.hero-tooltip');
          if (t) t.hidden = true;
        });
        if (!isOpen && tip) {
          schedBtn.setAttribute('aria-expanded', 'true');
          tip.hidden = false;
        }
        return;
      }
      const favBtn = e.target.closest('.fav-btn');
      if (favBtn) {
        const id = favBtn.getAttribute('data-id');
        toggleFav(id);
        syncFavouriteSurfaces();
        favBtn.classList.remove('pop');
        void favBtn.offsetWidth;
        favBtn.classList.add('pop');
        favBtn.addEventListener('animationend', () => favBtn.classList.remove('pop'), { once: true });
        return;
      }
      const compareBtn = e.target.closest('.hero-compare-btn');
      if (compareBtn) {
        const id = compareBtn.getAttribute('data-id');
        if (id) toggleCompare(id);
        return;
      }
      const sibClassBtn = e.target.closest('.siblings-panel-class-btn');
      if (sibClassBtn) {
        const cls = sibClassBtn.getAttribute('data-filter-class');
        if (cls) openPaletteWithClassFilter(cls);
        return;
      }
      const sibCard = e.target.closest('.sibling-card');
      if (sibCard) {
        const id = sibCard.getAttribute('data-id');
        const d = getDrugById(id);
        if (d) showDrug(d);
        return;
      }
      const head = e.target.closest('.section-head');
      if (head) {
        const section = head.closest('.section');
        if (section) {
          if (sectionNavCancelPending) sectionNavCancelPending();
          const isCollapsed = section.toggleAttribute('data-collapsed');
          head.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
          if (sectionNavUpdate) sectionNavUpdate();
          if (collapseAllUpdate) collapseAllUpdate();
        }
      }
    });

    // Scroll-to-top button
    const scrollTopBtn = getScrollTopControl();
    if (scrollTopBtn) {
      scrollTopBtn.addEventListener('click', () => {
        DOM.main.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    window.addEventListener('resize', syncMobileFabClearance, { passive: true });
    let lastNarrowLayout = window.innerWidth <= 768;
    window.addEventListener('resize', () => {
      const nextNarrowLayout = window.innerWidth <= 768;
      if (nextNarrowLayout !== lastNarrowLayout) {
        lastNarrowLayout = nextNarrowLayout;
        resetMainScrollForDrugView();
      }
    }, { passive: true });

    // Browser back/forward + hash sync
    const routeFromHash = (historyMode = 'none') => {
      const compareSlugs = getCompareSlugsFromHash();
      if (compareSlugs) {
        // Navigate to a compare hash — resolve slugs and (re-)open the overlay
        const resolvedIds = compareSlugs.map(slug => {
          const d = drugMap.get(slug) || [...drugMap.values()].find(x => x.id === slug);
          return d ? d.id : null;
        }).filter(Boolean);
        const uniqueIds = [...new Set(resolvedIds)];
        if (uniqueIds.length >= 2) {
          compareList = uniqueIds;
          updateCompareBar();
          openCompareView({ updateHash: false });
          return;
        }
        // Fewer than 2 valid drugs resolved — fall through to normal drug routing
      }
      // Hash is a drug (or empty) — close the compare overlay if it is open
      if (compareViewOpen) closeCompareView({ updateHash: false });
      const hashDrug = getDrugFromHash();
      if (hashDrug) showDrug(hashDrug, { resetScroll: true, force: true, history: historyMode });
      else if (currentDrug) syncHashForDrug(currentDrug, 'replace');
    };
    window.addEventListener('popstate', () => routeFromHash('none'));
    window.addEventListener('hashchange', () => routeFromHash('replace'));

    // Populate palette footer with drug count
    const footerCount = document.getElementById('paletteFooterCount');
    if (footerCount) footerCount.textContent = `${database.length} medications`;

    // Auto-select based on URL hash or first drug
    initPatientPanel();
    initCompare();

    // On very narrow screens (≤360px) force stacked view regardless of the user
    // toggle, so the compare cards are never clipped. Uses the shared narrowMQ
    // media query instance so only one change-event listener is needed.
    const syncForceStack = () => {
      const view = document.getElementById('compareView');
      if (view) view.classList.toggle('cv-stacked', narrowMQ.matches || compareStacked);
    };
    narrowMQ.addEventListener('change', syncForceStack);
    document.documentElement.dataset.drugGuideReady = 'true';

    const initialCompareSlugs = getCompareSlugsFromHash();
    if (initialCompareSlugs && initialCompareSlugs.length >= 2) {
      // Pre-load compare from shared URL hash
      const resolvedIds = [...new Set(initialCompareSlugs.map(slug => {
        const d = drugMap.get(slug) || [...drugMap.values()].find(x => x.id === slug);
        return d ? d.id : null;
      }).filter(Boolean))];
      if (resolvedIds.length >= 2) {
        compareList = resolvedIds;
        updateCompareBar();
        // Show the first compared drug in the background (suppress its hash write),
        // then open the overlay which will (re-)write the compare hash.
        const firstDrug = getDrugById(resolvedIds[0]);
        if (firstDrug) showDrug(firstDrug, { scroll: false, history: 'none', force: true });
        openCompareView({ updateHash: true });
        return;
      }
    }

    const initialDrug = getDrugFromHash() || database[0];
    if (initialDrug) showDrug(initialDrug, { scroll: false, history: 'replace', force: true });
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. ASYNC DATA LAYER
  // ═══════════════════════════════════════════════════════════════════════════

  const fetchDrugCategories = async () => {
    const res = await fetch('/api/drugs/categories');
    if (!res.ok) throw new Error(`Drug categories fetch failed: ${res.status}`);
    return res.json();
  };

  const fetchDrug = async (slug) => {
    if (drugFullCache.has(slug)) return drugFullCache.get(slug);
    const res = await fetch(`/api/drugs/${encodeURIComponent(slug)}`);
    if (!res.ok) throw new Error(`Drug fetch failed: ${res.status}`);
    const data = await res.json();
    // Evict the oldest entry when the cache is at capacity to cap memory use.
    if (drugFullCache.size >= DRUG_CACHE_MAX) {
      drugFullCache.delete(drugFullCache.keys().next().value);
    }
    drugFullCache.set(slug, data);
    return data;
  };

  bootstrapApp();

})();

// ═══════════════════════════════════════════════════════════════════════════
// MODULE EXPORTS (feature-detect guard)
//
// Browser (<script src>): IIFE above self-initialises; nothing here changes
//   in-browser behaviour. The functions are available as file-scope variables.
//
// Node.js ESM (import / dynamic import):
//   await import('./drug-guide.js');
//   const { escHtml, formatDose } = globalThis.drugGuideUtils;
//
// Node.js CJS (require):
//   const { escHtml, formatDose } = require('./drug-guide.js');
//
// NOTE: True named ESM exports (`import { formatDose } from ...`) are not
// supported because the ES `export` keyword is a syntax error in a classic
// browser script. If strict ESM named-import ergonomics are needed, create
// a thin wrapper (.mjs) that does:
//   await import('./drug-guide.js');
//   export const { escHtml, ... } = globalThis.drugGuideUtils;
// ═══════════════════════════════════════════════════════════════════════════
const _drugGuideUtils = { escHtml, slugify, decodeHashFragment, renderAppState, parseMarkdown, formatDose, formatClinicalText, classifySeverityLabel, getRiskStyle, renderRisk, getPatientAlerts, getDrugProvenance, normalizePatientContext, indTagsHTML, MECHANISM_SYNONYMS, mergeMechanismSynonyms };
if (typeof document === 'undefined') {
  globalThis.drugGuideUtils = _drugGuideUtils;
}
if (typeof module !== 'undefined' && typeof module.exports !== 'undefined') {
  module.exports = _drugGuideUtils;
}
