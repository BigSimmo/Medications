import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const REPORT_DIR = path.resolve(ROOT, "reports");
const JSON_REPORT = path.resolve(REPORT_DIR, "csp-readiness-audit.json");
const MD_REPORT = path.resolve(REPORT_DIR, "csp-readiness-audit.md");

const TARGET_CANDIDATES = [
  "artifacts/api-server/src/app.ts",
  "artifacts/api-server/clinical-drug-guide.html",
  "artifacts/api-server/static/drug-guide.js",
  "artifacts/api-server/static/drug-guide-core.js",
  "artifacts/api-server/static/drug-guide-provenance.js",
];

const fileContents = new Map<string, string>();

const targets = TARGET_CANDIDATES.filter((file) => {
  try {
    const contents = readFileSync(path.resolve(ROOT, file), "utf8");
    fileContents.set(file, contents);
    return true;
  } catch {
    return false;
  }
});

const patterns = [
  { bucket: "inline-style-attribute", pattern: /\bstyle\s*=/g },
  { bucket: "style-set-property", pattern: /\.style\.setProperty\s*\(/g },
  { bucket: "direct-style-mutation", pattern: /\.style\.[a-zA-Z_$][\w$]*\s*=/g },
  { bucket: "style-src-unsafe-inline-note", pattern: /style-src[^;\n]*unsafe-inline/gi },
] as const;

type Bucket = (typeof patterns)[number]["bucket"];

interface Finding {
  file: string;
  bucket: Bucket;
  line: number;
  text: string;
}

function lineNumberForIndex(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

const findings: Finding[] = [];
for (const file of targets) {
  const text = fileContents.get(file) ?? "";
  for (const { bucket, pattern } of patterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      const line = lineNumberForIndex(text, index);
      const sourceLine = text.split(/\r?\n/)[line - 1]?.trim() ?? "";
      findings.push({ file, bucket, line, text: sourceLine.slice(0, 240) });
    }
  }
}

const initialCounts = Object.fromEntries(patterns.map(({ bucket }) => [bucket, 0])) as Record<Bucket, number>;
const counts = findings.reduce<Record<Bucket, number>>((acc, finding) => {
  acc[finding.bucket] = (acc[finding.bucket] ?? 0) + 1;
  return acc;
}, initialCounts);

const report = {
  generatedAt: new Date().toISOString(),
  policy: "Report-only CSP readiness inventory. style-src should remain CSP-safe without 'unsafe-inline'; dynamic styling must use classes or stylesheet-defined CSS variables.",
  targets,
  counts,
  findings,
};

mkdirSync(REPORT_DIR, { recursive: true });
writeFileSync(JSON_REPORT, `${JSON.stringify(report, null, 2)}\n`, "utf8");

const lines = [
  "# CSP Readiness Audit",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  "Report-only inventory. `style-src` should remain CSP-safe without `'unsafe-inline'`.",
  "",
  "## Counts",
  "",
  ...patterns.map(({ bucket }) => `- ${bucket}: ${counts[bucket] ?? 0}`),
  "",
  "## Findings",
  "",
  ...findings.slice(0, 200).map((finding) => `- ${finding.file}:${finding.line} [${finding.bucket}] ${finding.text}`),
];
if (findings.length > 200) lines.push(`- ${findings.length - 200} additional findings omitted from Markdown; see JSON.`);
writeFileSync(MD_REPORT, `${lines.join("\n")}\n`, "utf8");

console.log(`CSP readiness audit: ${findings.length} finding(s). Reports: ${JSON_REPORT}`);
