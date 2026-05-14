import { describe, expect, it } from "vitest";
import {
  BADGE_DENSITY_LIMIT,
  INLINE_BADGE_CONSERVATIVE_CLASSES,
  INLINE_BADGE_FULL_CLASSES,
  INDICATION_TAGS,
  SCHEDULE_BADGES,
  SEVERITY_BUCKETS,
  classifySeverityLabel,
  inlineBadgeModeForSection,
  isKnownSeverityWord,
  isRegulatoryTag,
  isScheduleBadge,
  severityRenderSectionSet,
} from "./badge-policy.js";

describe("badge policy", () => {
  it("keeps regulatory indication tags restricted to source-backed status tags", () => {
    expect(INDICATION_TAGS).toEqual(["PBS", "TGA", "OFF"]);
    expect(isRegulatoryTag("PBS")).toBe(true);
    expect(isRegulatoryTag("CUSTOM")).toBe(false);
  });

  it("recognises each intentional severity bucket, including neutral-positive words", () => {
    expect(SEVERITY_BUCKETS.danger).toContain("DO NOT USE");
    expect(SEVERITY_BUCKETS.low).toContain("RARE");
    expect(SEVERITY_BUCKETS.neutralPositive).toEqual(["SAFE", "NONE", "BENEFICIAL"]);
    expect(isKnownSeverityWord("BENEFICIAL")).toBe(true);
    expect(isKnownSeverityWord("EXTREME")).toBe(false);
  });

  it("classifies exact clinical severity labels and rejects descriptive phrases", () => {
    expect(classifySeverityLabel("HIGH")).toEqual({ bucket: "high", word: "HIGH" });
    expect(classifySeverityLabel("renal")).toEqual({ bucket: "population", word: "RENAL" });
    expect(classifySeverityLabel("High risk")).toEqual({ bucket: "unknown", word: "HIGH RISK" });
    expect(isKnownSeverityWord("High risk")).toBe(false);
  });

  it("recognises unscheduled medicines and single SUSMP schedule badges only", () => {
    expect(SCHEDULE_BADGES).toContain("UNSCHEDULED");
    expect(SCHEDULE_BADGES).toContain("S4");
    expect(isScheduleBadge("UNSCHEDULED")).toBe(true);
    expect(isScheduleBadge("S8")).toBe(true);
    expect(isScheduleBadge("OTC")).toBe(false);
    expect(isScheduleBadge("S3/S4")).toBe(false);
  });

  it("allows severity rendering in dose rows but not summary rows", () => {
    const eligible = severityRenderSectionSet();
    expect(eligible.has("dose")).toBe(true);
    expect(eligible.has("summary")).toBe(false);
  });

  it("sets a practical badge-density limit for audit warnings", () => {
    expect(BADGE_DENSITY_LIMIT).toBeGreaterThanOrEqual(4);
    expect(BADGE_DENSITY_LIMIT).toBeLessThanOrEqual(6);
  });

  it("defines section-aware inline badge modes for clinical usefulness", () => {
    expect(inlineBadgeModeForSection("dose")).toBe("full");
    expect(inlineBadgeModeForSection("inter")).toBe("full");
    expect(inlineBadgeModeForSection("summary")).toBe("conservative");
    expect(inlineBadgeModeForSection("src")).toBe("none");
    expect(INLINE_BADGE_FULL_CLASSES).toContain("route-badge");
    expect(INLINE_BADGE_CONSERVATIVE_CLASSES).not.toContain("route-badge");
  });
});
