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

  const MEDICATION_DATA_ERROR_TITLE = "Medication data unavailable";
  const MEDICATION_DATA_ERROR_ACTION_ID = "reloadMedicationData";
  const MEDICATION_DATA_ERROR_MESSAGE = "The medication database could not be loaded. Check your connection and try again.";

  const escHtml = (value) => (
    value == null
      ? ""
      : String(value).replace(/[&<>"']/g, (match) => htmlEscapes[match])
  );

  const slugify = (value) => {
    const slug = String(value || "")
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

  const normalizeAppStateCopy = ({ title, message, actionLabel, actionId }) => {
    if (title === MEDICATION_DATA_ERROR_TITLE && actionId === MEDICATION_DATA_ERROR_ACTION_ID) {
      return {
        message: MEDICATION_DATA_ERROR_MESSAGE,
        actionLabel: "Reload",
      };
    }
    return { message, actionLabel };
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
    const copy = normalizeAppStateCopy({ title, message, actionLabel, actionId });
    const icon = normalizedTone === "loading"
      ? '<div class="app-state-spinner" aria-hidden="true"></div>'
      : `<div class="app-state-icon" aria-hidden="true">${normalizedTone === "error" ? "!" : "0"}</div>`;
    const action = copy.actionLabel && actionId
      ? `<button type="button" class="app-state-action" id="${escHtml(actionId)}">${escHtml(copy.actionLabel)}</button>`
      : "";
    return `<div class="app-state app-state--${normalizedTone}" role="${role}" aria-live="polite"${busyAttr}${styleData}>${icon}<div class="app-state-title">${escHtml(title)}</div>${copy.message ? `<div class="app-state-message">${escHtml(copy.message)}</div>` : ""}${action}</div>`;
  };

  const ensurePatientActionButtonTypes = () => {
    const doc = root.document;
    if (!doc) return;
    ["ppClear", "ppApply"].forEach((id) => {
      doc.getElementById(id)?.setAttribute("type", "button");
    });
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

  if (root.document?.readyState === "loading") {
    root.document.addEventListener("DOMContentLoaded", ensurePatientActionButtonTypes, { once: true });
  } else {
    ensurePatientActionButtonTypes();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
