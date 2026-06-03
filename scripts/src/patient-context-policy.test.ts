import { describe, expect, it } from "vitest";
import { inferPatientMetadata } from "./patient-context-policy.js";

describe("patient context inference policy", () => {
  it("does not infer NSAID allergy metadata from plain NSAID use", () => {
    const inferred = inferPatientMetadata("contra", {
      key: "Absolute",
      val: "Use specialist caution in active peptic ulcer disease or NSAID use.",
    });

    expect(inferred?.factors ?? []).not.toContain("allergy-nsaid");
  });

  it("does not infer penicillin allergy from generic cross-reactivity wording", () => {
    const inferred = inferPatientMetadata("risk", {
      key: "Dermatological",
      val: "Cross-reacts in some patients with carbamazepine allergy.",
    });

    expect(inferred?.factors ?? []).not.toContain("allergy-pcn");
  });

  it("does not infer hepatic patient context from hepatic clearance wording", () => {
    const inferred = inferPatientMetadata("risk", {
      key: "Endocrine",
      val: "Low systemic exposure because of high first-pass hepatic clearance.",
    });

    expect(inferred?.factors ?? []).not.toContain("hepatic");
  });

  it("treats safe hepatic rows as information, not contraindications", () => {
    const inferred = inferPatientMetadata("contra", {
      key: "Hepatic impairment",
      val: "SAFE - Preferred in liver disease because it avoids oxidative hepatic metabolism.",
    });

    expect(inferred?.factors).toContain("hepatic");
    expect(inferred?.severity).toBe("info");
    expect(inferred?.action).toBe("info");
  });

  it("does not infer hepatic metadata from negated liver-failure reassurance", () => {
    const inferred = inferPatientMetadata("mon", {
      key: "Bedside",
      val: "Reassure the patient that urine colour change is not liver failure or bleeding.",
    });

    expect(inferred).toBeNull();
  });
});
