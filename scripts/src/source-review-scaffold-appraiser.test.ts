import { describe, expect, it } from "vitest";
import { templateContainsPlaceholderMarkers } from "./source-review-scaffold-appraiser.js";

describe("source review appraiser scaffold", () => {
  it("blocks scaffolds that still contain placeholders", () => {
    const template = `const foo = "TODO";\nconst source = "https://example.invalid/replace-with-public-source";`;
    expect(templateContainsPlaceholderMarkers(template)).toBe(true);
  });

  it("allows scaffolds with no placeholder markers", () => {
    const template = `sourceId: "tga-pi-abc", title: "Example Australian PI", url: "https://www.tga.gov.au/medicines",`;
    expect(templateContainsPlaceholderMarkers(template)).toBe(false);
  });
});
