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

  function systemDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function readChoice() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" || v === "system" ? v : "system";
    } catch (e) {
      return "system";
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
      try {
        localStorage.setItem(KEY, next);
      } catch (e) {
        /* storage unavailable; theme still applies for this session. */
      }
      apply(next);
      sync();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
