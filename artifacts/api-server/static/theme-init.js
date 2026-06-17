/*
 * Theme controller for the Clinical Drug Guide.
 *
 * Loaded synchronously in <head> (before the stylesheet) so it can set
 * data-theme on <html> before first paint — no flash. It must be an external,
 * same-origin file because the server's Content-Security-Policy is
 * `script-src 'self'` (no 'unsafe-inline'); an inline script would be blocked.
 *
 * Theme choice is stored in localStorage under cg_theme: 'light' | 'dark' |
 * 'system' (default 'system'). Manual choice and the OS preference share the
 * single [data-theme="dark"] code path in the stylesheet.
 */
(function () {
  "use strict";
  var KEY = "cg_theme";
  var root = document.documentElement;
  // In-memory fallback for contexts where localStorage is blocked/throws (e.g.
  // private mode, sandboxed iframes, quota). Without it, readChoice() would
  // report the stale persisted value after a write fails, so the toggle could
  // not leave the previous choice. Once a write fails, storage is treated as
  // unreliable and the in-memory choice wins.
  var memChoice = null;
  var storageBroken = false;

  function systemDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function valid(v) {
    return v === "light" || v === "dark" || v === "system";
  }
  function readChoice() {
    // After a failed write the persisted value is stale — prefer the in-memory
    // choice the user actually selected this session.
    if (storageBroken && memChoice) return memChoice;
    try {
      var v = localStorage.getItem(KEY);
      if (valid(v)) return v;
    } catch (e) {
      storageBroken = true;
    }
    return memChoice || "system";
  }
  function writeChoice(next) {
    memChoice = next;
    try {
      localStorage.setItem(KEY, next);
    } catch (e) {
      /* storage unavailable; the in-memory choice carries this session. */
      storageBroken = true;
    }
  }
  function resolve(choice) {
    return choice === "light" || choice === "dark" ? choice : systemDark() ? "dark" : "light";
  }
  function apply(choice) {
    var resolved = resolve(choice);
    root.setAttribute("data-theme", resolved);
    root.setAttribute("data-theme-choice", choice);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#070b12" : "#f6f8fb");
  }

  // Pre-paint: set the theme before the body renders.
  apply(readChoice());

  // Follow OS changes while the user is on "system".
  try {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    var onChange = function () {
      if (readChoice() === "system") apply("system");
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch (e) {
    /* matchMedia unavailable; ignore. */
  }

  // Wire the app-bar toggle once the DOM is ready.
  function wire() {
    var btn = document.getElementById("themeToggleBtn");
    if (!btn) return;
    var ORDER = ["system", "light", "dark"];
    var LABEL = {
      system: "Theme: system. Activate to use light.",
      light: "Theme: light. Activate to use dark.",
      dark: "Theme: dark. Activate to use system."
    };
    var sync = function () {
      btn.setAttribute("aria-label", LABEL[readChoice()] || "Switch theme");
    };
    sync();
    btn.addEventListener("click", function () {
      var next = ORDER[(ORDER.indexOf(readChoice()) + 1) % ORDER.length];
      writeChoice(next);
      apply(next);
      sync();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
