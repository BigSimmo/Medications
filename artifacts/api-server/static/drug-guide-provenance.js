"use strict";

(function(root) {
  const plainProvenanceText = (value) => String(value || "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/!!(.*?)!!/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  const sourceRowPlainText = (row) => {
    const key = plainProvenanceText(row?.rowKey ?? row?.key ?? "");
    const val = plainProvenanceText(row?.rowVal ?? row?.val ?? "");
    return key && val ? `${key}: ${val}` : key || val;
  };

  const formatAustralianDate = (isoDate) => {
    const parts = String(isoDate || "").split("-");
    if (parts.length !== 3) return "";
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  const normalizeSourceReview = (sourceReview) => {
    if (!sourceReview || typeof sourceReview !== "object") return null;
    const state = ["reviewed", "caution", "unknown", "missing"].includes(sourceReview.state)
      ? sourceReview.state
      : "unknown";
    const confidence = ["high", "caution", "unknown"].includes(sourceReview.confidence)
      ? sourceReview.confidence
      : state === "reviewed" ? "high" : state === "caution" ? "caution" : "unknown";
    const checkedAt = typeof sourceReview.checkedAt === "string" && sourceReview.checkedAt.trim()
      ? sourceReview.checkedAt.trim()
      : null;
    const checkedAtText = sourceReview.checkedAtText || (checkedAt ? `Checked ${formatAustralianDate(checkedAt)}` : "Review date not provided");
    const label = sourceReview.label || (
      state === "reviewed" ? "Source-reviewed entry" :
      state === "caution" ? "Source review caveat" :
      state === "missing" ? "Source and review date required before clinical use" :
      "Source status requires review"
    );
    return {
      state,
      confidence,
      checkedAt,
      checkedAtText,
      label,
      detail: sourceReview.detail || "See Sources section for the full source row.",
      status: label,
      reviewDateText: checkedAtText,
    };
  };

  const sourceReviewFromRows = (rows = []) => {
    const fallback = {
      state: "missing",
      confidence: "unknown",
      checkedAt: null,
      checkedAtText: "Review date not provided",
      label: "Source and review date required before clinical use",
      detail: "No source review row was found for this medicine.",
    };
    if (!Array.isArray(rows) || !rows.length) return { ...fallback, status: fallback.label, reviewDateText: fallback.checkedAtText };

    const sourceRow = rows.find(row =>
      /source\s*(review|check)|review/i.test(String(row?.rowKey ?? row?.key ?? "")) ||
      /source[- ]?backed|source\s+check|checked|source\s+review|source\s+gap|pending/i.test(String(row?.rowVal ?? row?.val ?? ""))
    ) || rows[0];
    const sourceText = sourceRowPlainText(sourceRow);
    if (!sourceText) return { ...fallback, status: fallback.label, reviewDateText: fallback.checkedAtText };

    const dateMatch = sourceText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    const checkedAt = dateMatch ? dateMatch[1] : null;
    const checkedAtText = checkedAt ? `Checked ${formatAustralianDate(checkedAt)}` : "Review date not provided";
    const caveat = /\b(pending|source\s+gap|source-gap|not\s+supported|do\s+not\s+rely|separately\s+source-reviewed|awaiting\s+clinical\s+sign-off|off-label)\b/i.test(sourceText);
    const reviewed = /\b(source[- ]?backed|source\s+check|checked|review)\b/i.test(sourceText);
    const state = caveat ? "caution" : reviewed ? "reviewed" : "unknown";
    const label = state === "reviewed"
      ? "Source-reviewed entry"
      : state === "caution"
        ? "Source review caveat"
        : "Source status requires review";
    const confidence = state === "reviewed" ? "high" : state === "caution" ? "caution" : "unknown";
    return {
      state,
      confidence,
      checkedAt,
      checkedAtText,
      label,
      detail: "See Sources section for the full source row.",
      status: label,
      reviewDateText: checkedAtText,
    };
  };

  const getDrugProvenance = (drug) => {
    const structured = normalizeSourceReview(drug?.sourceReview);
    if (structured) return structured;
    const sourceSection = (drug?.sections || []).find(sec =>
      sec?.type === "src" || /\bsource/i.test(String(sec?.title || ""))
    );
    return sourceReviewFromRows(sourceSection?.rows || []);
  };

  const api = {
    plainProvenanceText,
    sourceRowPlainText,
    formatAustralianDate,
    sourceReviewFromRows,
    getDrugProvenance,
  };

  root.DrugGuideProvenance = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
