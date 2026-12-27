import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../../static/drug-guide.css"), "utf8");

/** Declarations of the last rule whose selector list contains exactly this selector. */
function lastRule(selector: string): { index: number; body: string } {
  let found = { index: -1, body: "" };
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((part) => part.trim());
    if (selectors.includes(selector)) found = { index: match.index, body: match[2]! };
  }
  return found;
}

// The panel's shared hint rule is green and !important, so each warning state needs its own later,
// more specific !important rule. Without one a prolonged QTc is shown in the "normal" colour.
describe("patient panel warning colours", () => {
  it.each([
    [".pp-qtc-hint.qtc-prolonged", "#be123c"],
    [".pp-egfr-hint.kidney-severe", "#be123c"],
    [".pp-scr-hint.kidney-severe", "#be123c"],
    [".pp-qtc-hint.qtc-borderline", "#b45309"],
    [".pp-age-hint", "#b45309"],
  ])("shows %s in its warning colour", (state, colour) => {
    const shared = lastRule("#patientPanelContent .pp-egfr-hint");
    const rule = lastRule(`#patientPanelContent ${state}`);
    expect(shared.body).toContain("color: #047857 !important");
    expect(rule.index).toBeGreaterThan(shared.index);
    expect(rule.body).toContain(`color: ${colour} !important`);
  });

  it("tints the preview red when it includes a contraindication", () => {
    const base = lastRule("#patientPanelContent .pp-live-preview");
    const danger = lastRule("#patientPanelContent .pp-live-preview.has-danger");
    expect(danger.index).toBeGreaterThan(base.index);
    expect(danger.body).toContain("background: #fff1f2 !important");
  });
});
