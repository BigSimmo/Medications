import { describe, it, expect, beforeAll } from "vitest";
import { fileURLToPath } from "url";
import path from "path";
import { sourceReviewFromRows } from "../drug-source-review";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type DrugGuideUtils = {
  escHtml: (s: unknown) => string;
  slugify: (value: unknown) => string;
  decodeHashFragment: (hash: unknown) => string;
  renderAppState: (options?: {
    tone?: string;
    title?: string;
    message?: string;
    actionLabel?: string;
    actionId?: string;
    accent?: string;
  }) => string;
  parseMarkdown: (s: string) => string;
  formatDose: (text: string) => string;
  formatClinicalText: (text: string, sectionType?: string) => string;
  classifySeverityLabel: (value: unknown) => { bucket: string; css: string; word: string } | null;
  getRiskStyle: (t: unknown) => { bg: string; fg: string; b: string } | null;
  renderRisk: (text: string, sectionType?: string) => string;
  getDrugProvenance: (drug: unknown) => {
    state: string;
    status: string;
    reviewDateText: string;
    detail: string;
  };
  getPatientAlerts: (
    drug: unknown,
    ctx: Record<string, unknown>,
  ) => Array<{
    severity: string;
    text: string;
    sectionType: string;
    sectionTitle: string;
    source?: string;
    verificationText?: string;
  }>;
  indTagsHTML: (tags: unknown) => string;
};

let utils: DrugGuideUtils;

beforeAll(async () => {
  const corePath = path.resolve(__dirname, "../../static/drug-guide-core.js");
  const provenancePath = path.resolve(__dirname, "../../static/drug-guide-provenance.js");
  const modulePath = path.resolve(__dirname, "../../static/drug-guide.js");
  await import(new URL(`file://${corePath}`).href);
  await import(new URL(`file://${provenancePath}`).href);
  const moduleUrl = new URL(`file://${modulePath}`).href;
  // The module sets globalThis.drugGuideUtils when document is undefined (Node context).
  await import(moduleUrl);
  utils = (globalThis as unknown as { drugGuideUtils: DrugGuideUtils }).drugGuideUtils;
});

// ─────────────────────────────────────────────
// escHtml
// ─────────────────────────────────────────────

describe("escHtml", () => {
  it("escapes ampersand", () => {
    expect(utils.escHtml("a & b")).toBe("a &amp; b");
  });

  it("escapes less-than and greater-than", () => {
    expect(utils.escHtml("<b>bold</b>")).toBe("&lt;b&gt;bold&lt;/b&gt;");
  });

  it("escapes double quotes", () => {
    expect(utils.escHtml('say "hello"')).toBe("say &quot;hello&quot;");
  });

  it("escapes single quotes", () => {
    expect(utils.escHtml("it's")).toBe("it&#39;s");
  });

  it("returns empty string for null", () => {
    expect(utils.escHtml(null)).toBe("");
  });

  it("returns empty string for undefined", () => {
    expect(utils.escHtml(undefined)).toBe("");
  });

  it("coerces numbers to string", () => {
    expect(utils.escHtml(42)).toBe("42");
  });

  it("leaves safe text unchanged", () => {
    expect(utils.escHtml("Metformin 500 mg")).toBe("Metformin 500 mg");
  });
});

// ─────────────────────────────────────────────
// slugify
// ─────────────────────────────────────────────

describe("slugify", () => {
  it("lower-cases the value", () => {
    expect(utils.slugify("Lisinopril")).toBe("lisinopril");
  });

  it("replaces spaces with hyphens", () => {
    expect(utils.slugify("Sodium Valproate")).toBe("sodium-valproate");
  });

  it("collapses multiple non-alphanumeric chars into a single hyphen", () => {
    expect(utils.slugify("Drug  --  Name")).toBe("drug-name");
  });

  it("strips leading and trailing hyphens", () => {
    expect(utils.slugify("--drug--")).toBe("drug");
  });

  it("returns 'drug' for empty string", () => {
    expect(utils.slugify("")).toBe("drug");
  });

  it("returns 'drug' for null", () => {
    expect(utils.slugify(null)).toBe("drug");
  });

  it("handles slash-separated names", () => {
    expect(utils.slugify("Co-amoxiclav / Augmentin")).toBe("co-amoxiclav-augmentin");
  });

  it("normalises diacritics to their base ASCII letter", () => {
    expect(utils.slugify("naïve")).toBe("naive");
    expect(utils.slugify("Résumé")).toBe("resume");
  });

  it("removes trademark and copyright symbols", () => {
    expect(utils.slugify("Clopidogrel\u00ae")).toBe("clopidogrel");
  });
});

// ─────────────────────────────────────────────
// decodeHashFragment
// ─────────────────────────────────────────────

describe("decodeHashFragment", () => {
  it("decodes normal hash fragments without the leading #", () => {
    expect(utils.decodeHashFragment("#compare=drug%201,drug%202")).toBe("compare=drug 1,drug 2");
  });

  it("does not throw on malformed URI escape sequences", () => {
    expect(() => utils.decodeHashFragment("#%E0%A4%A")).not.toThrow();
    expect(utils.decodeHashFragment("#%E0%A4%A")).toBe("%E0%A4%A");
  });
});

// ─────────────────────────────────────────────
// renderAppState
// ─────────────────────────────────────────────

describe("renderAppState", () => {
  it("renders an accessible loading state", () => {
    const result = utils.renderAppState({
      tone: "loading",
      title: "Loading medications...",
      message: "Preparing the clinical guide.",
    });

    expect(result).toContain('class="app-state app-state--loading"');
    expect(result).toContain('role="status"');
    expect(result).toContain('aria-busy="true"');
    expect(result).toContain("Loading medications...");
  });

  it("renders an alert for error states with an optional action", () => {
    const result = utils.renderAppState({
      tone: "error",
      title: "Medication data unavailable",
      message: "Refresh the page.",
      actionLabel: "Refresh",
      actionId: "reloadMedicationData",
    });

    expect(result).toContain('class="app-state app-state--error"');
    expect(result).toContain('role="alert"');
    expect(result).toContain('id="reloadMedicationData"');
    expect(result).toContain(">Refresh<");
  });

  it("escapes rendered state content", () => {
    const result = utils.renderAppState({
      tone: "error",
      title: "<script>alert(1)</script>",
      message: "\"quoted\"",
      actionLabel: "<Retry>",
      actionId: "retry",
      accent: "red; color:<bad>",
    });

    expect(result).not.toContain("<script>");
    expect(result).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(result).toContain("&quot;quoted&quot;");
    expect(result).toContain("&lt;Retry&gt;");
    expect(result).not.toContain("style=");
  });
});

// ─────────────────────────────────────────────
// parseMarkdown
// ─────────────────────────────────────────────

describe("parseMarkdown", () => {
  it("returns empty string for falsy input", () => {
    expect(utils.parseMarkdown("")).toBe("");
  });

  it("converts **text** to <b>text</b>", () => {
    expect(utils.parseMarkdown("**bold**")).toBe("<b>bold</b>");
  });

  it("converts multiple **bold** segments in one string", () => {
    const result = utils.parseMarkdown("**A** and **B**");
    expect(result).toBe("<b>A</b> and <b>B</b>");
  });

  it("converts !!text!! to <strong class='text-rose-600'>text</strong>", () => {
    expect(utils.parseMarkdown("!!warning!!")).toBe(
      "<strong class='text-rose-600'>warning</strong>",
    );
  });

  it("converts both bold and warning in one string", () => {
    const result = utils.parseMarkdown("**note**: !!stop!!");
    expect(result).toContain("<b>note</b>");
    expect(result).toContain("<strong class='text-rose-600'>stop</strong>");
  });

  it("leaves plain text unchanged", () => {
    expect(utils.parseMarkdown("plain text")).toBe("plain text");
  });
});

// ─────────────────────────────────────────────
// indTagsHTML
// ─────────────────────────────────────────────

describe("indTagsHTML", () => {
  it("returns empty string for null", () => {
    expect(utils.indTagsHTML(null)).toBe("");
  });

  it("returns empty string for non-array input", () => {
    expect(utils.indTagsHTML("PBS")).toBe("");
    expect(utils.indTagsHTML({})).toBe("");
  });

  it("returns empty string for an empty array", () => {
    expect(utils.indTagsHTML([])).toBe("");
  });

  it("renders PBS tag with ind-pbs class", () => {
    const result = utils.indTagsHTML(["PBS"]);
    expect(result).toContain('class="ind-tag ind-pbs"');
    expect(result).toContain(">PBS<");
  });

  it("renders TGA tag with ind-tga class", () => {
    const result = utils.indTagsHTML(["TGA"]);
    expect(result).toContain('class="ind-tag ind-tga"');
    expect(result).toContain(">TGA<");
  });

  it("renders OFF tag with ind-off class", () => {
    const result = utils.indTagsHTML(["OFF"]);
    expect(result).toContain('class="ind-tag ind-off"');
    expect(result).toContain(">OFF<");
  });

  it("falls back to ind-unknown class for an unknown tag", () => {
    const result = utils.indTagsHTML(["CUSTOM"]);
    expect(result).toContain('class="ind-tag ind-unknown"');
    expect(result).toContain(">CUSTOM<");
  });

  it("renders multiple tags in order", () => {
    const result = utils.indTagsHTML(["PBS", "TGA"]);
    const pbsIdx = result.indexOf("ind-pbs");
    const tgaIdx = result.indexOf("ind-tga");
    expect(pbsIdx).toBeGreaterThanOrEqual(0);
    expect(tgaIdx).toBeGreaterThan(pbsIdx);
  });

  it("HTML-escapes tag content", () => {
    const result = utils.indTagsHTML(["<script>"]);
    expect(result).not.toContain("<script>");
    expect(result).toContain("&lt;script&gt;");
  });
});

// ─────────────────────────────────────────────
// formatDose
// ─────────────────────────────────────────────

describe("formatDose", () => {
  it("returns empty string for falsy input", () => {
    expect(utils.formatDose("")).toBe("");
  });

  it("wraps a dose amount in a span", () => {
    const result = utils.formatDose("Take 500 mg daily");
    expect(result).toContain('<span class="dose-amt">500 mg</span>');
  });

  it("wraps a max dose with dose-max class", () => {
    const result = utils.formatDose("Max 2000 mg/day");
    expect(result).toContain('class="dose-max"');
    expect(result).toContain("2000 mg");
  });

  it("wraps IV route badge", () => {
    const result = utils.formatDose("Give IV over 30 min");
    expect(result).toContain('<span class="route-badge">IV</span>');
  });

  it("wraps frequency like TDS", () => {
    const result = utils.formatDose("500 mg TDS");
    expect(result).toContain('<span class="dose-freq">TDS</span>');
  });

  it("wraps time badge", () => {
    const result = utils.formatDose("Infuse over 30 min");
    expect(result).toContain('<span class="time-badge">30 min</span>');
  });

  it("wraps lab value ECG", () => {
    const result = utils.formatDose("Monitor ECG closely");
    expect(result).toContain('<span class="lab-badge">ECG</span>');
  });

  it("converts **bold** markdown to <b> tags", () => {
    const result = utils.formatDose("**Important** dose");
    expect(result).toContain("<b>Important</b>");
  });

  it("converts !!warning!! markdown to strong.text-rose-600", () => {
    const result = utils.formatDose("!!Avoid in pregnancy!!");
    // "pregnancy" gets matched by popRegex and wrapped in a badge span before
    // parseMarkdown runs, so the strong tag wraps badge-annotated content.
    expect(result).toContain("<strong class='text-rose-600'>");
    expect(result).toContain("Avoid in");
    expect(result).toContain("</strong>");
  });

  it("HTML-escapes user content before processing", () => {
    const result = utils.formatDose("<script>alert('xss')</script>");
    expect(result).not.toContain("<script>");
    expect(result).toContain("&lt;script&gt;");
  });

  it("wraps population keyword Elderly", () => {
    const result = utils.formatDose("Caution in Elderly patients");
    expect(result).toContain('<span class="pop-badge">Elderly</span>');
  });

  it("caps automatic inline badges so dense rows remain readable", () => {
    const result = utils.formatDose(
      "Give 5 mg IV over 30 min, then 10 mg IV over 60 min; monitor ECG QTc eGFR LFTs in Elderly Renal Hepatic patients BD PRN.",
    );
    const badgeCount = (result.match(/class="(?:dose-amt|dose-max|time-badge|route-badge|lab-badge|mech-badge|pop-badge|dose-freq)"/g) || []).length;
    expect(badgeCount).toBeLessThanOrEqual(6);
    expect(result).toContain('<span class="route-badge">IV</span>');
    expect(result).toContain('<span class="lab-badge">ECG</span>');
    expect(result).toContain('<span class="pop-badge">Elderly</span>');
  });

  it("handles a dose range like 5-10 mg", () => {
    const result = utils.formatDose("Start 5-10 mg OD");
    expect(result).toContain('<span class="dose-amt">5-10 mg</span>');
  });

  it("uses conservative inline badges in summary prose", () => {
    const result = utils.formatClinicalText("Give 5 mg IV over 30 min with ECG in Elderly patients BD", "summary");
    expect(result).toContain('<span class="dose-amt">5 mg</span>');
    expect(result).toContain('<span class="lab-badge">ECG</span>');
    expect(result).toContain('<span class="pop-badge">Elderly</span>');
    expect(result).not.toContain('class="route-badge"');
    expect(result).not.toContain('class="time-badge"');
    expect(result).not.toContain('class="dose-freq"');
  });

  it("suppresses inline badges in source rows", () => {
    const result = utils.formatClinicalText("AMH 2026; TGA PI; ECG and 5 mg noted in source text.", "src");
    expect(result).not.toContain("badge");
    expect(result).toContain("5 mg");
  });
});

// ─────────────────────────────────────────────
// getRiskStyle
// ─────────────────────────────────────────────

describe("getRiskStyle", () => {
  it("returns null for falsy input", () => {
    expect(utils.getRiskStyle(null)).toBeNull();
    expect(utils.getRiskStyle("")).toBeNull();
    expect(utils.getRiskStyle(undefined)).toBeNull();
  });

  it("returns critical CSS vars for CRITICAL text", () => {
    const s = utils.getRiskStyle("CRITICAL");
    expect(s).not.toBeNull();
    expect(s!.bg).toBe("var(--rc-bg)");
    expect(s!.fg).toBe("var(--rc-fg)");
  });

  it("returns critical CSS vars for exact ABSOLUTE text", () => {
    const s = utils.getRiskStyle("Absolute");
    expect(s!.bg).toBe("var(--rc-bg)");
  });

  it("returns population CSS vars for exact PREGNANCY text", () => {
    const s = utils.getRiskStyle("Pregnancy");
    expect(s!.bg).toBe("var(--rp-bg)");
    expect(s!.fg).toBe("var(--rp-fg)");
  });

  it("returns population CSS vars for exact RENAL text", () => {
    const s = utils.getRiskStyle("Renal");
    expect(s!.bg).toBe("var(--rp-bg)");
  });

  it("returns high CSS vars for exact HIGH text", () => {
    const s = utils.getRiskStyle("High");
    expect(s!.bg).toBe("var(--rh-bg)");
  });

  it("returns high CSS vars for exact MANDATORY text", () => {
    const s = utils.getRiskStyle("Mandatory");
    expect(s!.bg).toBe("var(--rh-bg)");
  });

  it("returns moderate CSS vars for MODERATE text", () => {
    const s = utils.getRiskStyle("Moderate");
    expect(s!.bg).toBe("var(--rm-bg)");
  });

  it("returns caution CSS vars for exact CAUTION and MONITOR text", () => {
    expect(utils.getRiskStyle("Caution")!.bg).toBe("var(--rm-bg)");
    expect(utils.getRiskStyle("Monitor")!.bg).toBe("var(--rm-bg)");
  });

  it("returns low CSS vars for exact LOW text", () => {
    const s = utils.getRiskStyle("Low");
    expect(s!.bg).toBe("var(--rl-bg)");
  });

  it("returns low CSS vars for exact MINIMAL text", () => {
    const s = utils.getRiskStyle("Minimal");
    expect(s!.bg).toBe("var(--rl-bg)");
  });

  it("returns low CSS vars for exact RARE text", () => {
    const s = utils.getRiskStyle("Rare");
    expect(s!.bg).toBe("var(--rl-bg)");
  });

  it("returns neutral-positive CSS vars for exact SAFE, NONE, and BENEFICIAL text", () => {
    expect(utils.getRiskStyle("Safe")!.bg).toBe("var(--rn-bg)");
    expect(utils.getRiskStyle("None")!.bg).toBe("var(--rn-bg)");
    expect(utils.getRiskStyle("Beneficial")!.bg).toBe("var(--rn-bg)");
  });

  it("returns null for unrecognised text", () => {
    expect(utils.getRiskStyle("Some random label")).toBeNull();
  });

  it("is case-insensitive for exact labels", () => {
    expect(utils.getRiskStyle("critical")!.bg).toBe("var(--rc-bg)");
    expect(utils.getRiskStyle("high")!.bg).toBe("var(--rh-bg)");
  });

  it("classifies exact severity labels and treats descriptive phrases as unknown", () => {
    expect(utils.classifySeverityLabel("HIGH")!.bucket).toBe("high");
    expect(utils.classifySeverityLabel("High risk")!.bucket).toBe("unknown");
  });
});

// ─────────────────────────────────────────────
// renderRisk
// ─────────────────────────────────────────────

describe("renderRisk", () => {
  it("returns empty string for falsy input", () => {
    expect(utils.renderRisk("")).toBe("");
  });

  it("wraps plain text (no dash separator) in a plain span", () => {
    const result = utils.renderRisk("Some note without separator");
    expect(result).toMatch(/^<span>/);
    expect(result).toContain("Some note without separator");
  });

  it("renders a risk pill when format is 'LEVEL — detail'", () => {
    const result = utils.renderRisk("High — Monitor QTc carefully");
    expect(result).toContain('class="risk-pill"');
    expect(result).toContain("High");
    expect(result).toContain('class="risk-detail"');
    expect(result).toContain("Monitor");
  });

  it("renders a risk pill with em-dash separator", () => {
    const result = utils.renderRisk("Critical — Absolute contraindication");
    expect(result).toContain('class="risk-pill"');
    expect(result).toContain("Critical");
  });

  it("does not render a risk pill for an unrecognised level", () => {
    const result = utils.renderRisk("Unknown — some detail");
    expect(result).toContain("Unknown");
    expect(result).toContain("some detail");
    expect(result).not.toContain('class="risk-pill"');
  });

  it("does not split dose-range rows into unknown risk pills", () => {
    const result = utils.renderRisk("Start **PO** 3-5 mg **OD** to target INR", "dose");
    expect(result).not.toContain('class="risk-pill"');
    expect(result).toContain('<span class="route-badge">PO</span>');
    expect(result).toContain('<span class="dose-amt">3-5 mg</span>');
  });

  it("HTML-escapes the level text inside risk pill", () => {
    const result = utils.renderRisk('High<> — detail');
    expect(result).not.toContain("High<>");
    expect(result).toContain("High&lt;&gt;");
  });
});

// ─────────────────────────────────────────────
// getDrugProvenance
// ─────────────────────────────────────────────

describe("getDrugProvenance", () => {
  it("prefers structured sourceReview metadata when available", () => {
    const provenance = utils.getDrugProvenance({
      sourceReview: {
        state: "reviewed",
        confidence: "high",
        checkedAt: "2026-05-10",
        checkedAtText: "Checked 10/05/2026",
        label: "Source-reviewed entry",
        detail: "API-derived source review.",
      },
      sections: [],
    });

    expect(provenance.state).toBe("reviewed");
    expect(provenance.status).toBe("Source-reviewed entry");
    expect(provenance.reviewDateText).toBe("Checked 10/05/2026");
    expect(provenance.detail).toBe("API-derived source review.");
  });

  it("derives reviewed source status and Australian date from an existing Sources row", () => {
    const provenance = utils.getDrugProvenance({
      sections: [{
        type: "src",
        title: "Sources",
        rows: [{
          key: "Source Review",
          val: "Source Check — Australian PI and PBS records checked 2026-05-10 for this entry.",
        }],
      }],
    });

    expect(provenance.state).toBe("reviewed");
    expect(provenance.status).toBe("Source-reviewed entry");
    expect(provenance.reviewDateText).toBe("Checked 10/05/2026");
    expect(provenance.detail).toBe("See Sources section for the full source row.");
  });

  it("marks pending or source-gap source rows as caveats", () => {
    const provenance = utils.getDrugProvenance({
      sections: [{
        type: "src",
        title: "Sources",
        rows: [{
          key: "Source Review",
          val: "Source check pending — exact Australian PI remains a source gap.",
        }],
      }],
    });

    expect(provenance.state).toBe("caution");
    expect(provenance.status).toBe("Source review caveat");
    expect(provenance.reviewDateText).toBe("Review date not provided");
  });

  it("marks rows awaiting clinical sign-off as caveats", () => {
    const val =
      "Source Check — Australian PI checked 2026-05-10. Checked against source 20 Oct 2026 (audit); awaiting clinical sign-off.";
    const provenance = utils.getDrugProvenance({
      sections: [{ type: "src", title: "Sources", rows: [{ key: "Source Review", val }] }],
    });

    expect(provenance.state).toBe("caution");
    expect(provenance.status).toBe("Source review caveat");
    expect(sourceReviewFromRows([{ rowKey: "Source Review", rowVal: val }]).state).toBe("caution");
  });

  it("uses conservative source-required wording when no Sources row exists", () => {
    const provenance = utils.getDrugProvenance({
      sections: [{ type: "summary", title: "Rapid Summary", rows: [{ key: "Role", val: "Example." }] }],
    });

    expect(provenance.state).toBe("missing");
    expect(provenance.status).toBe("Source and review date required before clinical use");
    expect(provenance.reviewDateText).toBe("Review date not provided");
  });
});

// ─────────────────────────────────────────────
// getPatientAlerts
// ─────────────────────────────────────────────

describe("getPatientAlerts", () => {
  const emptyCtx = {
    weight: "", egfr: "", pregnancy: "none", hepatic: "normal", age: "", allergies: [],
  };

  const makeDrug = (sections: object[]) => ({ sections });

  it("returns empty array when context is all-empty", () => {
    const drug = makeDrug([{
      type: "contra", title: "Contraindications", rows: [
        { key: "Pregnancy", val: "Avoid — teratogen" },
      ],
    }]);
    expect(utils.getPatientAlerts(drug, emptyCtx)).toEqual([]);
  });

  it("returns empty array when drug is null", () => {
    const ctx = { ...emptyCtx, egfr: "30" };
    expect(utils.getPatientAlerts(null, ctx)).toEqual([]);
  });

  it("returns empty array when drug has no sections", () => {
    const ctx = { ...emptyCtx, egfr: "30" };
    expect(utils.getPatientAlerts({}, ctx)).toEqual([]);
  });

  it("returns a danger alert for eGFR match in a contra section", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [{ key: "Renal failure", val: "Avoid if eGFR < 30" }],
    }]);
    const ctx = { ...emptyCtx, egfr: "20" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].severity).toBe("danger");
    expect(alerts[0].text).toContain("eGFR 20");
    expect(alerts[0].sectionType).toBe("contra");
    expect(alerts[0].source).toBe("fallback");
    expect(alerts[0].verificationText).toBe(
      "Inferred text match. Verify against the full row before using.",
    );
  });

  it("uses structured patient metadata when present", () => {
    const drug = makeDrug([{
      type: "summary",
      title: "Rapid Summary",
      rows: [{
        key: "Renal warning",
        val: "Source-independent metadata should drive this row.",
        patient: {
          factors: ["renal"],
          action: "dose-adjust",
          severity: "caution",
          match: { egfr: { lt: 45 } },
        },
      }],
    }]);
    const ctx = { ...emptyCtx, egfr: "30" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("eGFR 30");
    expect(alerts[0].sectionType).toBe("summary");
    expect(alerts[0].source).toBe("metadata");
    expect(alerts[0].verificationText).toBe("");
  });

  it("does not fallback-highlight patient keywords in prose-only summary rows", () => {
    const drug = makeDrug([{
      type: "summary",
      title: "Rapid Summary",
      rows: [{ key: "Clinical Focus", val: "Renally cleared and discussed in severe CKD." }],
    }]);
    const ctx = { ...emptyCtx, egfr: "25" };
    expect(utils.getPatientAlerts(drug, ctx)).toEqual([]);
  });

  it("returns a caution alert for eGFR match in a risk section", () => {
    const drug = makeDrug([{
      type: "risk",
      title: "Risk Profile",
      rows: [{ key: "Renal impairment", val: "Use caution if eGFR < 60" }],
    }]);
    const ctx = { ...emptyCtx, egfr: "45" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].severity).toBe("caution");
    expect(alerts[0].sectionType).toBe("risk");
  });

  it("returns a pregnancy alert when patient is pregnant", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [{ key: "Teratogen", val: "Category D — avoid in pregnancy" }],
    }]);
    const ctx = { ...emptyCtx, pregnancy: "pregnant" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Pregnant");
    expect(alerts[0].severity).toBe("danger");
  });

  it("returns a lactation alert when patient is lactating", () => {
    const drug = makeDrug([{
      type: "risk",
      title: "Risk Profile",
      rows: [{ key: "Lactation", val: "Drug passes into breast milk" }],
    }]);
    const ctx = { ...emptyCtx, pregnancy: "lactating" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Lactating");
  });

  it("returns a hepatic alert for mild hepatic impairment", () => {
    const drug = makeDrug([{
      type: "risk",
      title: "Risk Profile",
      rows: [{ key: "Hepatic dosing", val: "Reduce dose in hepatic impairment (Child-Pugh)" }],
    }]);
    const ctx = { ...emptyCtx, hepatic: "mild" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Child-Pugh A");
  });

  it("returns a hepatic alert for severe hepatic impairment", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [{ key: "Liver failure", val: "Contraindicated in severe hepatic failure" }],
    }]);
    const ctx = { ...emptyCtx, hepatic: "severe" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Child-Pugh C");
    expect(alerts[0].severity).toBe("danger");
  });

  it("returns a PCN allergy danger alert", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [{ key: "Penicillin hypersensitivity", val: "Avoid if penicillin allergy known" }],
    }]);
    const ctx = { ...emptyCtx, allergies: ["pcn"] };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("PCN allergy");
    expect(alerts[0].severity).toBe("danger");
  });

  it("returns a sulfa allergy danger alert", () => {
    const drug = makeDrug([{
      type: "risk",
      title: "Risk Profile",
      rows: [{ key: "Sulfonamide sensitivity", val: "Cross-reaction with sulfonamides" }],
    }]);
    const ctx = { ...emptyCtx, allergies: ["sulfa"] };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Sulfa allergy");
    expect(alerts[0].severity).toBe("danger");
  });

  it("returns an NSAID allergy danger alert", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [{ key: "NSAID sensitivity", val: "Avoid — NSAID intolerance" }],
    }]);
    const ctx = { ...emptyCtx, allergies: ["nsaid"] };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("NSAID allergy");
  });

  it("returns an elderly caution alert for patients aged 65+", () => {
    const drug = makeDrug([{
      type: "spec",
      title: "Special Populations",
      rows: [{ key: "Elderly", val: "Start low, go slow — dose reduction recommended" }],
    }]);
    const ctx = { ...emptyCtx, age: "72" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Elderly");
    expect(alerts[0].text).toContain("72");
    expect(alerts[0].severity).toBe("caution");
  });

  it("does NOT return an elderly alert for patients under 65", () => {
    const drug = makeDrug([{
      type: "spec",
      title: "Special Populations",
      rows: [{ key: "Elderly", val: "Start low — dose reduction recommended" }],
    }]);
    const ctx = { ...emptyCtx, age: "45" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(0);
  });

  it("returns a paediatric caution alert for patients under 18", () => {
    const drug = makeDrug([{
      type: "spec",
      title: "Special Populations",
      rows: [{ key: "Paediatric dosing", val: "Use caution in children" }],
    }]);
    const ctx = { ...emptyCtx, age: "10" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
    expect(alerts[0].text).toContain("Paediatric");
    expect(alerts[0].text).toContain("10");
  });

  it("deduplicates identical alerts", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [
        { key: "Renal failure", val: "Avoid if eGFR < 30" },
        { key: "Renal failure", val: "Avoid if eGFR < 30" },
      ],
    }]);
    const ctx = { ...emptyCtx, egfr: "20" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(1);
  });

  it("ignores non-contra/risk/spec section types", () => {
    const drug = makeDrug([{
      type: "dose",
      title: "Dosing",
      rows: [{ key: "Renal failure", val: "Avoid if eGFR < 30" }],
    }]);
    const ctx = { ...emptyCtx, egfr: "10" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(0);
  });

  it("returns multiple alerts when multiple conditions match", () => {
    const drug = makeDrug([{
      type: "contra",
      title: "Contraindications",
      rows: [
        { key: "Renal failure", val: "Avoid if eGFR < 30" },
        { key: "Teratogen", val: "Category D — avoid in pregnancy" },
      ],
    }]);
    const ctx = { ...emptyCtx, egfr: "20", pregnancy: "pregnant" };
    const alerts = utils.getPatientAlerts(drug, ctx);
    expect(alerts.length).toBe(2);
  });
});
