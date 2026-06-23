"use strict";

// Pure helpers shared by the classic browser script and Node-side tests.
// Keep this file dependency-free so it can be loaded before drug-guide.js.
(function initDrugGuideCore(root) {
  const htmlEscapes = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  const escHtml = (value) => (
    value == null
      ? ""
      : String(value).replace(/[&<>"']/g, (match) => htmlEscapes[match])
  );

  const slugify = (value) => {
    const slug = String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return slug || "drug";
  };

  const decodeHashFragment = (hash) => {
    const rawHash = String(hash || "").replace(/^#/, "");
    try {
      return decodeURIComponent(rawHash);
    } catch {
      return rawHash;
    }
  };

  const sanitizeCssColor = (value) => {
    const text = String(value || "").trim();
    return /^#[0-9a-f]{3,8}$/i.test(text) ? text : "";
  };

  const renderAppState = ({
    tone = "loading",
    title = "",
    message = "",
    actionLabel = "",
    actionId = "",
    accent = "",
  } = {}) => {
    const normalizedTone = ["loading", "error", "empty"].includes(tone) ? tone : "loading";
    const role = normalizedTone === "error" ? "alert" : "status";
    const busyAttr = normalizedTone === "loading" ? ' aria-busy="true"' : "";
    const safeAccent = sanitizeCssColor(accent);
    const styleData = safeAccent ? ` data-css-vars="--accent:${safeAccent}"` : "";
    const icon = normalizedTone === "loading"
      ? '<div class="app-state-spinner" aria-hidden="true"></div>'
      : `<div class="app-state-icon" aria-hidden="true">${normalizedTone === "error" ? "!" : "0"}</div>`;
    const action = actionLabel && actionId
      ? `<button type="button" class="app-state-action" id="${escHtml(actionId)}">${escHtml(actionLabel)}</button>`
      : "";
    return `<div class="app-state app-state--${normalizedTone}" role="${role}" aria-live="polite"${busyAttr}${styleData}>${icon}<div class="app-state-title">${escHtml(title)}</div>${message ? `<div class="app-state-message">${escHtml(message)}</div>` : ""}${action}</div>`;
  };

  const helpers = {
    escHtml,
    slugify,
    decodeHashFragment,
    sanitizeCssColor,
    renderAppState,
  };

  root.drugGuideCore = helpers;
  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = helpers;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
