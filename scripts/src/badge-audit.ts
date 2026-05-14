import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, relative, resolve } from "path";
import { fileURLToPath } from "url";
import {
  BADGE_DENSITY_LIMIT,
  type BadgeAuditBucket,
  type BadgeAuditSeverity,
  INDICATION_TAGS,
  classifySeverityLabel,
  inlineBadgeModeForSection,
  INLINE_BADGE_CONSERVATIVE_CLASSES,
  INLINE_BADGE_FULL_CLASSES,
  isKnownSeverityWord,
  isRegulatoryTag,
  isScheduleBadge,
  severityRenderSectionSet,
} from "./badge-policy.js";

interface DrugRow {
  key?: unknown;
  val?: unknown;
  tags?: unknown;
}

interface DrugSection {
  title?: unknown;
  type?: unknown;
  rows?: unknown;
}

interface DrugEntry {
  name?: unknown;
  slug?: unknown;
  schedule?: unknown;
  sections?: unknown;
}

export interface BadgeFinding {
  id: string;
  severity: BadgeAuditSeverity;
  bucket: BadgeAuditBucket;
  drug: string;
  slug: string;
  sectionType: string;
  sectionTitle: string;
  rowKey: string;
  rowValue: string;
  tags: string[];
  message: string;
  suggestedAction: string;
  sourceRequired: boolean;
}

interface BadgeAuditReport {
  generatedAt: string;
  snapshotPath: string;
  totals: {
    drugs: number;
    findings: number;
    fail: number;
    warn: number;
    info: number;
    autoFixable: number;
    needsSourceCheck: number;
    doNotBadge: number;
  };
  findings: BadgeFinding[];
}

const ROOT = resolve(import.meta.dirname, "../..");
const THIS_FILE = fileURLToPath(import.meta.url);
const DEFAULT_SNAPSHOT = resolve(ROOT, "scripts/src/drugs-snapshot.json");
const DEFAULT_OUT_DIR = resolve(ROOT, "reports");
const SEVERITY_PREFIX_RE = /^([A-Z][A-Z -]+)\s+[—–-]\s+/;
const OFF_LABEL_RE = /\b(off[-\s]?label|unapproved|not\s+(?:tga|pbs).*approved|outside\s+(?:pbs|tga|approved|label)|non[-\s]?pbs|private)\b/i;
const LIKELY_INDICATION_RE = /\b(indicat(?:ed|ion)|treat(?:ment)?|prevent(?:ion)?|prophyla(?:xis|ctic)|maintenance|adjunct|first[-\s]?line|second[-\s]?line|approved|access|pbs|tga)\b/i;
const CLINICAL_PLACE_RE = /\b(clinical\s+place|place\s+in\s+therapy|role|positioning|bottom\s+line|practice\s+point)\b/i;
const DANGER_LANGUAGE_RE = /\b(avoid|contraindicated|do\s+not\s+use|not\s+recommended|danger|critical)\b/i;
const SAFE_LANGUAGE_RE = /\b(safe|none|beneficial|minimal|low|rare)\b/i;
const INLINE_BADGE_PATTERNS = [
  { cls: "dose-max", pattern: /\bmax(?:imum)?\s+\d+(?:\.\d+)?\s*(?:mg|mcg|g|unit|units|mmol|mL|%)\b/gi },
  { cls: "route-badge", pattern: /\b(?:oral|po|iv|im|sc|subcut|sublingual|inhaled|topical|patch|nasal)\b/gi },
  { cls: "dose-amt", pattern: /\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|unit|units|mmol|mL|%)\b/gi },
  { cls: "dose-freq", pattern: /\b(?:bd|tds|qds|mane|nocte|prn|daily|weekly|monthly)\b/gi },
  { cls: "lab-badge", pattern: /\b(?:ecg|qtc|lft|alt|ast|egfr|fbc|uec|bp|hr|inr|hba1c)\b/gi },
  { cls: "pop-badge", pattern: /\b(?:pregnancy|lactation|elderly|frail|renal|hepatic|paediatric|child|adolescent)\b/gi },
  { cls: "mech-badge", pattern: /\b(?:agonist|antagonist|inhibitor|blocker|reuptake|partial agonist)\b/gi },
] as const;
const INLINE_BADGE_TOTAL_LIMIT = 6;
const INLINE_BADGE_CLASS_LIMITS: Record<string, number> = {
  "route-badge": 2,
  "dose-max": 2,
  "dose-amt": 2,
  "dose-freq": 1,
  "lab-badge": 2,
  "pop-badge": 2,
  "mech-badge": 1,
};

function usage(): never {
  console.error(
    [
      "Usage: pnpm --filter @workspace/scripts run badge:audit -- [--snapshot <path>] [--out-dir <path>] [--fail-on-findings]",
      "",
      "Default snapshot: scripts/src/drugs-snapshot.json",
      "Default output: reports/badge-audit.json and reports/badge-audit.md",
    ].join("\n"),
  );
  process.exit(2);
}

function parseArgs(argv: string[]): { snapshotPath: string; outDir: string; failOnFindings: boolean } {
  let snapshotPath = DEFAULT_SNAPSHOT;
  let outDir = DEFAULT_OUT_DIR;
  let failOnFindings = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--snapshot") {
      const next = argv[i + 1];
      if (!next) usage();
      snapshotPath = resolve(next);
      i += 1;
    } else if (arg === "--out-dir") {
      const next = argv[i + 1];
      if (!next) usage();
      outDir = resolve(next);
      i += 1;
    } else if (arg === "--fail-on-findings") {
      failOnFindings = true;
    } else if (arg === "--help" || arg === "-h") {
      usage();
    } else {
      console.error(`Unknown argument: ${arg}`);
      usage();
    }
  }

  return { snapshotPath, outDir, failOnFindings };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asRows(value: unknown): DrugRow[] {
  return Array.isArray(value) ? (value as DrugRow[]) : [];
}

function asSections(value: unknown): DrugSection[] {
  return Array.isArray(value) ? (value as DrugSection[]) : [];
}

function asTags(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
}

function loadSnapshot(snapshotPath: string): DrugEntry[] {
  const raw = JSON.parse(readFileSync(snapshotPath, "utf8")) as unknown;
  if (!Array.isArray(raw)) {
    throw new Error(`Expected snapshot to be a JSON array: ${snapshotPath}`);
  }
  return raw as DrugEntry[];
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function inlineClassesForSection(sectionType: string): Set<string> {
  const mode = inlineBadgeModeForSection(sectionType);
  if (mode === "none") return new Set();
  if (mode === "conservative") return new Set(INLINE_BADGE_CONSERVATIVE_CLASSES);
  return new Set(INLINE_BADGE_FULL_CLASSES);
}

function estimateInlineBadgeDensity(sectionType: string, rowValue: string, tags: string[], hasSeverityPrefix: boolean): number {
  let inlineCount = 0;
  const allowedClasses = inlineClassesForSection(sectionType);
  const totalLimit = hasSeverityPrefix ? Math.max(0, INLINE_BADGE_TOTAL_LIMIT - 1) : INLINE_BADGE_TOTAL_LIMIT;
  for (const { cls, pattern } of INLINE_BADGE_PATTERNS) {
    if (!allowedClasses.has(cls)) continue;
    inlineCount += Math.min(countMatches(rowValue, pattern), INLINE_BADGE_CLASS_LIMITS[cls] ?? 1);
  }
  inlineCount = Math.min(inlineCount, totalLimit);
  return inlineCount + tags.length + (hasSeverityPrefix ? 1 : 0);
}

function makeFinding(
  params: Omit<BadgeFinding, "id">,
  sequence: number,
): BadgeFinding {
  return {
    id: `BADGE-${String(sequence).padStart(4, "0")}`,
    ...params,
  };
}

function auditDrugs(drugs: DrugEntry[]): BadgeFinding[] {
  const findings: BadgeFinding[] = [];
  const severitySections: ReadonlySet<string> = severityRenderSectionSet();

  const push = (finding: Omit<BadgeFinding, "id">): void => {
    findings.push(makeFinding(finding, findings.length + 1));
  };

  for (const drug of drugs) {
    const drugName = asString(drug.name) || "(unnamed drug)";
    const slug = asString(drug.slug);
    const schedule = asString(drug.schedule);

    if (schedule && !isScheduleBadge(schedule)) {
      push({
        severity: "warn",
        bucket: "needs-source-check",
        drug: drugName,
        slug,
        sectionType: "hero",
        sectionTitle: "Hero",
        rowKey: "Schedule",
        rowValue: schedule,
        tags: [],
        message: `Schedule "${schedule}" is outside the canonical S2-S10 badge set.`,
        suggestedAction:
          "Verify whether this should be a legal schedule badge, access note, or plain text before changing it.",
        sourceRequired: true,
      });
    }

    for (const section of asSections(drug.sections)) {
      const sectionType = asString(section.type);
      const sectionTitle = asString(section.title);

      for (const row of asRows(section.rows)) {
        const rowKey = asString(row.key);
        const rowValue = asString(row.val);
        const tags = asTags(row.tags);
        const combinedText = `${rowKey} ${rowValue}`;
        const severityMatch = rowValue.match(SEVERITY_PREFIX_RE);
        const hasSeverityPrefix = Boolean(severityMatch);

        for (const tag of tags) {
          if (!isRegulatoryTag(tag)) {
            push({
              severity: "fail",
              bucket: "auto-fixable",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: `Unsupported indication tag "${tag}".`,
              suggestedAction: `Use only ${INDICATION_TAGS.join(", ")} or remove the tag.`,
              sourceRequired: false,
            });
          }
        }

        if (tags.length > 0 && sectionType !== "ind") {
          push({
            severity: "fail",
            bucket: "auto-fixable",
            drug: drugName,
            slug,
            sectionType,
            sectionTitle,
            rowKey,
            rowValue,
            tags,
            message: "Regulatory/access tags are present outside an indication section.",
            suggestedAction: "Remove the tags from this row or move the access statement into an ind row.",
            sourceRequired: false,
          });
        }

        if (sectionType === "ind") {
          if (tags.length === 0 && LIKELY_INDICATION_RE.test(combinedText) && !CLINICAL_PLACE_RE.test(combinedText)) {
            push({
              severity: "warn",
              bucket: "needs-source-check",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: "Likely indication/access row has no PBS/TGA/OFF tag.",
              suggestedAction:
                "Check TGA PI/ARTG and PBS data before adding PBS, TGA, or OFF. Do not infer from clinical wording alone.",
              sourceRequired: true,
            });
          }

          if (tags.includes("OFF") && !OFF_LABEL_RE.test(combinedText)) {
            push({
              severity: "warn",
              bucket: "needs-source-check",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: "OFF tag is present without clear off-label/access wording in the row.",
              suggestedAction:
                "Verify source support and either add explicit off-label wording or remove the OFF tag.",
              sourceRequired: true,
            });
          }

          if (tags.length > 0 && CLINICAL_PLACE_RE.test(combinedText)) {
            push({
              severity: "warn",
              bucket: "do-not-badge",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: "Clinical-place commentary has regulatory/access tags.",
              suggestedAction:
                "Keep clinical-place rows untagged unless the row explicitly states regulatory or access status.",
              sourceRequired: false,
            });
          }

          if (tags.includes("OFF") && (tags.includes("PBS") || tags.includes("TGA"))) {
            push({
              severity: "warn",
              bucket: "needs-source-check",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: "OFF appears alongside PBS/TGA on the same row.",
              suggestedAction:
                "Split mixed regulatory statuses into separate rows or verify that the combined tagging is intentional.",
              sourceRequired: true,
            });
          }
        }

        if (severityMatch) {
          const severityWord = severityMatch[1].trim();
          const severity = classifySeverityLabel(severityWord);
          if (!severitySections.has(sectionType)) {
            push({
              severity: "warn",
              bucket: "auto-fixable",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: `Severity prefix "${severityWord}" appears in a non-rendering section.`,
              suggestedAction:
                "Remove the prefix, or move the row into risk/contra/inter/mon/spec/safe/dose if it should render as a badge.",
              sourceRequired: false,
            });
          } else if (!severity || severity.bucket === "unknown" || !isKnownSeverityWord(severityWord)) {
            push({
              severity: "fail",
              bucket: "auto-fixable",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: `Unrecognised severity word "${severityWord}".`,
              suggestedAction:
                "Replace with a recognised policy word or remove the badge prefix if it is not decision-changing.",
              sourceRequired: false,
            });
          }

          if (SAFE_LANGUAGE_RE.test(severityWord) && DANGER_LANGUAGE_RE.test(rowValue.replace(severityMatch[0], ""))) {
            push({
              severity: "fail",
              bucket: "auto-fixable",
              drug: drugName,
              slug,
              sectionType,
              sectionTitle,
              rowKey,
              rowValue,
              tags,
              message: "Neutral/positive severity prefix conflicts with danger wording in the row body.",
              suggestedAction: "Reword or choose a higher-risk severity prefix so the visual signal matches the content.",
              sourceRequired: false,
            });
          }
        }

        const density = estimateInlineBadgeDensity(sectionType, rowValue, tags, hasSeverityPrefix);
        if (density > BADGE_DENSITY_LIMIT) {
          push({
            severity: "info",
            bucket: "do-not-badge",
            drug: drugName,
            slug,
            sectionType,
            sectionTitle,
            rowKey,
            rowValue,
            tags,
            message: `Estimated badge density is ${density}, above the policy limit of ${BADGE_DENSITY_LIMIT}.`,
            suggestedAction:
              "Prune repeated low-value badge triggers or split dense content so badges remain high-yield.",
            sourceRequired: false,
          });
        }
      }
    }
  }

  return findings;
}

function buildReport(snapshotPath: string, findings: BadgeFinding[], drugCount: number): BadgeAuditReport {
  return {
    generatedAt: new Date().toISOString(),
    snapshotPath: relative(ROOT, snapshotPath).replace(/\\/g, "/"),
    totals: {
      drugs: drugCount,
      findings: findings.length,
      fail: findings.filter((finding) => finding.severity === "fail").length,
      warn: findings.filter((finding) => finding.severity === "warn").length,
      info: findings.filter((finding) => finding.severity === "info").length,
      autoFixable: findings.filter((finding) => finding.bucket === "auto-fixable").length,
      needsSourceCheck: findings.filter((finding) => finding.bucket === "needs-source-check").length,
      doNotBadge: findings.filter((finding) => finding.bucket === "do-not-badge").length,
    },
    findings,
  };
}

function markdownEscape(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function renderMarkdown(report: BadgeAuditReport): string {
  const lines = [
    "# Badge Audit Report",
    "",
    `Generated: ${report.generatedAt}`,
    `Snapshot: \`${report.snapshotPath}\``,
    "",
    "## Summary",
    "",
    `- Drugs scanned: ${report.totals.drugs}`,
    `- Findings: ${report.totals.findings}`,
    `- Fail: ${report.totals.fail}`,
    `- Warn: ${report.totals.warn}`,
    `- Info: ${report.totals.info}`,
    `- Auto-fixable: ${report.totals.autoFixable}`,
    `- Needs source check: ${report.totals.needsSourceCheck}`,
    `- Do not badge / prune: ${report.totals.doNotBadge}`,
    "",
    "## Policy",
    "",
    "- Regulatory indication tags remain restricted to `PBS`, `TGA`, and `OFF`.",
    "- `PBS` and `TGA` must not be inferred from clinical wording alone.",
    "- Clinical-place rows normally remain untagged unless they explicitly state regulatory or access status.",
    "- Severity prefixes are intentionally rendered only in `risk`, `contra`, `inter`, `mon`, `spec`, `safe`, and `dose` rows.",
    "",
    "## Findings",
    "",
  ];

  if (report.findings.length === 0) {
    lines.push("No badge audit findings.");
    return lines.join("\n");
  }

  lines.push(
    "| ID | Severity | Bucket | Drug | Section | Row | Message | Suggested action |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const finding of report.findings) {
    lines.push(
      [
        finding.id,
        finding.severity,
        finding.bucket,
        finding.slug ? `${finding.drug} (${finding.slug})` : finding.drug,
        `${finding.sectionTitle || "(untitled)"} / ${finding.sectionType || "(unknown)"}`,
        finding.rowKey || "(none)",
        finding.message,
        finding.suggestedAction,
      ]
        .map(markdownEscape)
        .join(" | ")
        .replace(/^/, "| ")
        .replace(/$/, " |"),
    );
  }

  return lines.join("\n");
}

function main(): void {
  const { snapshotPath, outDir, failOnFindings } = parseArgs(process.argv.slice(2));
  const drugs = loadSnapshot(snapshotPath);
  const findings = auditDrugs(drugs);
  const report = buildReport(snapshotPath, findings, drugs.length);
  const jsonPath = resolve(outDir, "badge-audit.json");
  const mdPath = resolve(outDir, "badge-audit.md");

  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(mdPath, `${renderMarkdown(report)}\n`);

  console.log(`Badge audit scanned ${report.totals.drugs} drugs.`);
  console.log(
    `Findings: ${report.totals.findings} (${report.totals.fail} fail, ${report.totals.warn} warn, ${report.totals.info} info).`,
  );
  console.log(`Wrote ${relative(ROOT, jsonPath)} and ${relative(ROOT, mdPath)}.`);

  if (failOnFindings && findings.length > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(THIS_FILE)) {
  main();
}
