export const INDICATION_TAGS = ["PBS", "TGA", "OFF"] as const;

export const SCHEDULE_BADGES = [
  "UNSCHEDULED",
  "S2",
  "S3",
  "S4",
  "S5",
  "S6",
  "S7",
  "S8",
  "S9",
  "S10",
] as const;

export const SEVERITY_BUCKETS = {
  danger: ["CRITICAL", "ABSOLUTE", "CONTRAINDICATED", "AVOID", "DO NOT USE"],
  high: ["HIGH", "MANDATORY", "SEVERE", "WARNING"],
  caution: ["CAUTION", "MONITOR", "MODERATE"],
  low: ["LOW", "MINIMAL", "RARE"],
  neutralPositive: ["SAFE", "NONE", "BENEFICIAL"],
  population: ["POPULATION", "PREGNANCY", "LACTATION", "ELDERLY", "FRAIL", "RENAL", "HEPATIC"],
} as const;

export const SEVERITY_RENDER_SECTIONS = ["risk", "contra", "inter", "mon", "spec", "safe", "dose"] as const;

export const SUMMARY_SEVERITY_SECTIONS = ["summary"] as const;

export const BADGE_DENSITY_LIMIT = 6;

export const INLINE_BADGE_FULL_SECTIONS = ["dose", "form", "risk", "contra", "inter", "mon", "spec", "safe"] as const;
export const INLINE_BADGE_CONSERVATIVE_SECTIONS = ["summary", "ind", "pearl", "sel", "comp", "evid"] as const;
export const INLINE_BADGE_NONE_SECTIONS = ["src"] as const;
export const INLINE_BADGE_FULL_CLASSES = [
  "dose-max",
  "dose-amt",
  "time-badge",
  "route-badge",
  "lab-badge",
  "mech-badge",
  "pop-badge",
  "dose-freq",
] as const;
export const INLINE_BADGE_CONSERVATIVE_CLASSES = ["dose-max", "dose-amt", "lab-badge", "pop-badge"] as const;

export type BadgeAuditBucket = "auto-fixable" | "needs-source-check" | "do-not-badge";
export type BadgeAuditSeverity = "info" | "warn" | "fail";
export type SeverityBucket = keyof typeof SEVERITY_BUCKETS;
export type InlineBadgeMode = "full" | "conservative" | "none";

export interface SeverityClassification {
  bucket: SeverityBucket | "unknown";
  word: string;
}

export function normalizeSeverityLabel(value: string): string {
  return value.toUpperCase().trim().replace(/\s+/g, " ");
}

export function classifySeverityLabel(value: string): SeverityClassification | null {
  const word = normalizeSeverityLabel(value);
  if (!word) return null;
  for (const [bucket, words] of Object.entries(SEVERITY_BUCKETS) as Array<[SeverityBucket, readonly string[]]>) {
    if (words.includes(word)) return { bucket, word };
  }
  return { bucket: "unknown", word };
}

export function knownSeverityWords(): Set<string> {
  return new Set(Object.values(SEVERITY_BUCKETS).flat());
}

export function indicationTagSet(): Set<string> {
  return new Set(INDICATION_TAGS);
}

export function scheduleBadgeSet(): Set<string> {
  return new Set(SCHEDULE_BADGES);
}

export function severityRenderSectionSet(): Set<string> {
  return new Set(SEVERITY_RENDER_SECTIONS);
}

export function inlineBadgeModeForSection(sectionType: string): InlineBadgeMode {
  if ((INLINE_BADGE_NONE_SECTIONS as readonly string[]).includes(sectionType)) return "none";
  if ((INLINE_BADGE_CONSERVATIVE_SECTIONS as readonly string[]).includes(sectionType)) return "conservative";
  return "full";
}

export function isRegulatoryTag(tag: string): tag is (typeof INDICATION_TAGS)[number] {
  return indicationTagSet().has(tag);
}

export function isKnownSeverityWord(word: string): boolean {
  const classification = classifySeverityLabel(word);
  return classification !== null && classification.bucket !== "unknown";
}

export function isScheduleBadge(value: string): value is (typeof SCHEDULE_BADGES)[number] {
  return scheduleBadgeSet().has(value);
}
