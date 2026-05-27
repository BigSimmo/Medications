/**
 * Regenerates the auto-generated regions of the converter docs from the
 * website's source-of-truth constants.
 *
 *   - artifacts/api-server/static/drug-guide.js   (renderer constants)
 *   - artifacts/api-server/src/routes/drugs.ts    (API Zod schema)
 *
 * Targets:
 *   - artifacts/api-server/drug-data-converter-prompt.txt
 *   - artifacts/api-server/drug-data-converter-guide.md
 *
 * Modes:
 *   --check   dry-run; exits 1 if any region would change
 *   --write   (default) rewrites the regions in place
 *
 * Each auto-generated region is delimited by sentinel comments:
 *
 *   <!-- AUTO:<NAME>:START -->
 *   ...generated content...
 *   <!-- AUTO:<NAME>:END -->
 *
 * Hand-written prose outside the sentinels is left untouched.
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";

const ROOT = resolve(import.meta.dirname, "../..");
const JS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide.js");
const DRUGS_TS_PATH = resolve(ROOT, "artifacts/api-server/src/routes/drugs.ts");
const PROMPT_PATH = resolve(ROOT, "artifacts/api-server/drug-data-converter-prompt.txt");
const GUIDE_PATH = resolve(ROOT, "artifacts/api-server/drug-data-converter-guide.md");

// ─── Region names ──────────────────────────────────────────────────────────
const REGIONS = ["SECTIONS", "SCHEDULES", "PALETTE", "SEVERITY", "SCHEMA", "STAT_CAP", "TAGS_ALLOWLIST"] as const;
type RegionName = typeof REGIONS[number];

// ─── Source-of-truth extraction ────────────────────────────────────────────

export interface RendererFacts {
  sectionCodes: { code: string; navLabel: string; severityPill: boolean }[];
  schedules: { code: string; description: string }[];
  palette: { constant: string; hex: string }[];
  addictionAccent: string;
  severityWords: { word: string; bucket: string }[];
  severityEligibleTypes: string[];
  tagsAllowlist: string[];
}

export interface SchemaFacts {
  hexRegexSource: string;
  statCap: number;
  quickCap: number;
  topLevel: { name: string; required: boolean; type: string }[];
}

const SEVERITY_BUCKET_LABELS: Record<string, string> = {
  rc: "CRITICAL — red, also triggers warn-row ring",
  rp: "POPULATION — pink",
  rh: "HIGH — orange",
  rm: "CAUTION — amber",
  rl: "LOW — green",
  rn: "NEUTRAL/POSITIVE — blue",
  rd: "UNKNOWN — neutral grey (must fail review)",
};

const PALETTE_USES: Record<string, string> = {
  C_FGA: "First-gen antipsychotic",
  C_SGA: "Second-gen antipsychotic",
  C_LAI: "Long-acting injectable antipsychotic",
  C_MOOD: "Mood stabiliser",
  C_AD: "Antidepressant",
  C_SED: "Sedative / hypnotic",
  C_ADJ: "Adjunct (e.g. anticholinergic)",
  C_EMERG: "Emergency / reversal agent",
  C_MED: "General medical",
  C_INFECT: "Anti-infective",
  C_ANALGESIA: "Analgesic / opioid",
  C_CV: "Cardiovascular",
  C_GI: "Gastrointestinal",
  C_ENDO: "Endocrine",
  C_NUTRI: "Nutritional / vitamin",
};

const SECTION_NOTES: Record<string, string> = {
  summary: 'ALWAYS first. Auto-expanded. Renders a "Start Here" badge. Standard 4 rows: Overview, Maximum Dose, Clinical Focus, Bottom Line.',
  dose: "Dose-changing safety instructions may use severity pills, especially renal/hepatic/elderly/paediatric/max-dose instructions.",
  form: "",
  ind: 'Rows MAY carry tags ["PBS"|"TGA"|"OFF"].',
  evid: "",
  risk: "Severity-pill + warn-row eligible.",
  contra: "Severity-pill + warn-row eligible.",
  inter: "Severity-pill + warn-row eligible.",
  mon: "Severity-pill + warn-row eligible.",
  pearl: "Pearl icon prefixed.",
  sel: "",
  comp: "",
  spec: "Severity-pill + warn-row eligible.",
  safe: "Severity-pill + warn-row eligible. Optional, only for high-risk classes (LAIs, clozapine, MAOIs, OST opioids, lithium, insulin, anticoagulants).",
  src: "Always include if Source Notes provided.",
};

const SCHEDULE_DEFAULT_NOTE =
  "Use `UNSCHEDULED` only when the source supports general-sale / non-scheduled status. Default to `S4` only if the source explicitly names a prescription medicine and no S-code is given. Never invent S8/S9/S10 or composite schedule values.";

export function parseRenderer(js: string): RendererFacts {
  // SEC_CLS — order of keys is the canonical section list
  const secClsMatch = js.match(/const\s+SEC_CLS\s*=\s*\{([^}]+)\}/);
  if (!secClsMatch) throw new Error("Could not find SEC_CLS in drug-guide.js");
  const secCodes = [...secClsMatch[1].matchAll(/(\w+)\s*:\s*"[^"]*"/g)].map((m) => m[1]);

  // SEC_NAV_LABELS — code → human label
  const navMatch = js.match(/const\s+SEC_NAV_LABELS\s*=\s*\{([^}]+)\}/);
  if (!navMatch) throw new Error("Could not find SEC_NAV_LABELS in drug-guide.js");
  const navLabels = new Map<string, string>();
  for (const m of navMatch[1].matchAll(/(\w+)\s*:\s*'([^']+)'/g)) {
    navLabels.set(m[1], m[2]);
  }

  // SCHEDULE_DESCRIPTIONS
  const schedMatch = js.match(/const\s+SCHEDULE_DESCRIPTIONS\s*=\s*\{([\s\S]*?)\n\};/);
  if (!schedMatch) throw new Error("Could not find SCHEDULE_DESCRIPTIONS in drug-guide.js");
  const schedules: { code: string; description: string }[] = [];
  for (const m of schedMatch[1].matchAll(/(UNSCHEDULED|S\d+)\s*:\s*"([^"]+)"/g)) {
    schedules.push({ code: m[1], description: m[2] });
  }

  // Palette: const C_X = "#hex", C_Y = "#hex", ...  (declaration may be indented inside an IIFE)
  const palMatch = js.match(/const\s+(C_[A-Z]+\s*=\s*"#[0-9a-fA-F]{3,6}"(?:\s*,\s*C_[A-Z]+\s*=\s*"#[0-9a-fA-F]{3,6}")+\s*;)/);
  if (!palMatch) throw new Error("Could not find C_* palette declaration in drug-guide.js");
  const palette: { constant: string; hex: string }[] = [];
  for (const m of palMatch[1].matchAll(/(C_[A-Z]+)\s*=\s*"(#[0-9a-fA-F]{3,6})"/g)) {
    palette.push({ constant: m[1], hex: m[2] });
  }

  // Addiction-medicine accent: written as a literal hex inside the foundation
  // section (renderer code search). It sits in the prompt currently as #dc2626;
  // also appears as a string literal in the renderer for OST/AUD framing.
  // Pull from the palette block context — the convention is a separate hex
  // not assigned to a C_* constant, so we hardcode the addiction-medicine
  // hex by scanning for the # literal in the palette neighbourhood.
  const addictionMatch = js.match(/#dc2626/);
  const addictionAccent = addictionMatch ? "#dc2626" : "";

  // Severity words: from the renderer's policy table. This intentionally
  // avoids loose substring parsing so converter docs track the exact labels
  // the UI recognises as clinical badge signals.
  const severityPolicyMatch = js.match(/const\s+SEVERITY_STYLE_BUCKETS\s*=\s*\[([\s\S]*?)\n\];/);
  if (!severityPolicyMatch) throw new Error("Could not find SEVERITY_STYLE_BUCKETS in drug-guide.js");
  const severityWords: { word: string; bucket: string }[] = [];
  const bucketRe = /\{\s*bucket:\s*"([^"]+)"[\s\S]*?css:\s*"([^"]+)"[\s\S]*?words:\s*\[([^\]]+)\]/g;
  for (const m of severityPolicyMatch[1].matchAll(bucketRe)) {
    const bucket = m[2];
    const words = m[3];
    for (const w of words.matchAll(/"([A-Z][A-Z ]*)"/g)) {
      severityWords.push({ word: w[1].trim(), bucket });
    }
  }
  if (severityWords.length === 0) throw new Error("Failed to parse severity words from SEVERITY_STYLE_BUCKETS");

  // Severity-eligible section types: the warn-row class condition.
  const eligMatch = js.match(/\[\s*((?:"[a-z]+"\s*,\s*)+"[a-z]+")\s*\]\.includes\(sec\.type\)\s*&&\s*isCrit/);
  if (!eligMatch) throw new Error("Could not find severity-eligible section types list in drug-guide.js");
  const severityEligibleTypes = [...eligMatch[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]);

  // IND_MAP keys → tags allowlist
  const indMatch = js.match(/const\s+IND_MAP\s*=\s*\{([^}]+)\}/);
  if (!indMatch) throw new Error("Could not find IND_MAP in drug-guide.js");
  const tagsAllowlist = [...indMatch[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1]);

  const sectionCodes = secCodes.map((code) => ({
    code,
    navLabel: navLabels.get(code) ?? code,
    severityPill: severityEligibleTypes.includes(code),
  }));

  // Validate every code has a nav label and vice versa.
  for (const c of secCodes) {
    if (!navLabels.has(c)) throw new Error(`SEC_CLS code "${c}" has no SEC_NAV_LABELS entry`);
  }
  for (const k of navLabels.keys()) {
    if (!secCodes.includes(k)) throw new Error(`SEC_NAV_LABELS has orphan key "${k}" not in SEC_CLS`);
  }

  return {
    sectionCodes,
    schedules,
    palette,
    addictionAccent,
    severityWords,
    severityEligibleTypes,
    tagsAllowlist,
  };
}

export function parseSchema(ts: string): SchemaFacts {
  // hex regex
  const hexMatch = ts.match(/hexColorRegex\s*=\s*\/([^/]+)\//);
  if (!hexMatch) throw new Error("Could not find hexColorRegex in drugs.ts");

  // stat cap & quick cap
  const statCapMatch = ts.match(/stats:\s*z\.array\(statSchema\)\.max\((\d+)/);
  if (!statCapMatch) throw new Error("Could not find stats max cap in drug-schema.ts");
  const quickCapMatch = ts.match(/quick:\s*z\.array\(quickSchema\)\.max\((\d+)/);
  if (!quickCapMatch) throw new Error("Could not find quick max cap in drug-schema.ts");

  // drugCreateSchema fields
  const createMatch = ts.match(/drugCreateSchema\s*=\s*z\.object\(\{([\s\S]*?)\n\}\);/);
  if (!createMatch) throw new Error("Could not find drugCreateSchema in drugs.ts");
  const body = createMatch[1];

  // Merge continuation lines (starting with ".") onto the preceding field line so that
  // multiline chained expressions like `accent: z\n  .string()\n  .regex(...)` are
  // treated as a single logical line before type-detection.
  const mergedLines: string[] = [];
  for (const raw of body.split("\n")) {
    const trimmed = raw.trim();
    if (trimmed.startsWith(".") && mergedLines.length > 0) {
      mergedLines[mergedLines.length - 1] += " " + trimmed;
    } else {
      mergedLines.push(raw);
    }
  }

  const topLevel: { name: string; required: boolean; type: string }[] = [];
  for (const line of mergedLines) {
    const m = line.match(/^\s*(\w+)\s*:\s*(.+?)(,?\s*)$/);
    if (!m) continue;
    const name = m[1];
    const expr = m[2].replace(/,$/, "").trim();
    const required = !/\.optional\(\)\s*$/.test(expr);
    let type = "string";
    if (expr.startsWith("z.array(statSchema)")) type = "Stat[]";
    else if (expr.startsWith("z.array(sectionSchema)")) type = "Section[]";
    else if (expr.startsWith("z.array(quickSchema)")) type = "Quick[]";
    else if (/z\.string\(\)/.test(expr) && /regex/.test(expr)) type = "string (#hex)";
    else if (/z\.string\(\)/.test(expr)) type = "string";
    topLevel.push({ name, required, type });
  }
  if (topLevel.length === 0) throw new Error("Failed to parse any fields from drugCreateSchema");

  return {
    hexRegexSource: hexMatch[1],
    statCap: parseInt(statCapMatch[1], 10),
    quickCap: parseInt(quickCapMatch[1], 10),
    topLevel,
  };
}

// ─── Region content generation ─────────────────────────────────────────────

type Format = "txt" | "md";

function pad(s: string, n: number) {
  return s.length >= n ? s + " " : s + " ".repeat(n - s.length);
}

function renderRegion(region: RegionName, fmt: Format, r: RendererFacts, s: SchemaFacts): string {
  switch (region) {
    case "SECTIONS":
      return renderSections(fmt, r);
    case "SCHEDULES":
      return renderSchedules(fmt, r);
    case "PALETTE":
      return renderPalette(fmt, r);
    case "SEVERITY":
      return renderSeverity(fmt, r);
    case "SCHEMA":
      return renderSchema(fmt, s);
    case "STAT_CAP":
      return renderStatCap(fmt, s);
    case "TAGS_ALLOWLIST":
      return renderTagsAllowlist(fmt, r);
  }
}

function renderSections(fmt: Format, r: RendererFacts): string {
  if (fmt === "md") {
    const lines = [
      "| Code | Nav label | Severity-pill? | Notes |",
      "| --- | --- | --- | --- |",
      ...r.sectionCodes.map(({ code, navLabel, severityPill }) => {
        const note = (SECTION_NOTES[code] ?? "").replace(/\|/g, "\\|");
        return `| \`${code}\` | ${navLabel} | ${severityPill ? "yes" : "no"} | ${note} |`;
      }),
    ];
    return lines.join("\n");
  }
  // txt
  const codeWidth = 9;
  const labelWidth = 22;
  const lines: string[] = [];
  lines.push("  " + pad("Code", codeWidth) + pad("Nav label", labelWidth) + "Notes");
  lines.push("  " + "-".repeat(codeWidth - 1) + "  " + "-".repeat(labelWidth - 2) + "   " + "-".repeat(40));
  for (const { code, navLabel } of r.sectionCodes) {
    const note = SECTION_NOTES[code] ?? "";
    lines.push("  " + pad(code, codeWidth) + pad(navLabel, labelWidth) + note);
  }
  return lines.join("\n");
}

function renderSchedules(fmt: Format, r: RendererFacts): string {
  if (fmt === "md") {
    const lines = r.schedules.map(({ code, description }) => `\`${code}\` ${description}`);
    return lines.join("  \n") + `\n\n${SCHEDULE_DEFAULT_NOTE}`;
  }
  const lines: string[] = [];
  for (const { code, description } of r.schedules) {
    lines.push(`  ${pad(code, 5)}${description}`);
  }
  lines.push("");
  lines.push(SCHEDULE_DEFAULT_NOTE);
  return lines.join("\n");
}

function renderPalette(fmt: Format, r: RendererFacts): string {
  if (fmt === "md") {
    const lines = [
      "| Constant | Hex | Use for |",
      "| --- | --- | --- |",
      ...r.palette.map(({ constant, hex }) => `| \`${constant}\` | \`${hex}\` | ${PALETTE_USES[constant] ?? ""} |`),
    ];
    if (r.addictionAccent) {
      lines.push(`| (Addiction) | \`${r.addictionAccent}\` | OST, AUD, naloxone |`);
    }
    return lines.join("\n");
  }
  const lines: string[] = [];
  for (const { constant, hex } of r.palette) {
    lines.push(`  ${pad(constant, 12)}${pad(hex, 10)}${PALETTE_USES[constant] ?? ""}`);
  }
  if (r.addictionAccent) {
    lines.push("");
    lines.push(`For Addiction Medicine entries (OST, AUD, naloxone): use \`${r.addictionAccent}\`.`);
  }
  return lines.join("\n");
}

function renderSeverity(fmt: Format, r: RendererFacts): string {
  // Group by bucket, preserving first-occurrence order of buckets.
  const order: string[] = [];
  const grouped = new Map<string, string[]>();
  for (const { word, bucket } of r.severityWords) {
    if (!grouped.has(bucket)) {
      grouped.set(bucket, []);
      order.push(bucket);
    }
    grouped.get(bucket)!.push(word);
  }
  const eligible = r.severityEligibleTypes.map((t) => `\`${t}\``).join(", ");
  if (fmt === "md") {
    const lines = [
      `Severity prefixes recognised by the renderer (write any of these as the leading word of \`val\`, followed by \` — \` and the body). Eligible section types: ${eligible}.`,
      "",
      "| Bucket | Words |",
      "| --- | --- |",
      ...order.map((b) => `| ${SEVERITY_BUCKET_LABELS[b] ?? b} | ${grouped.get(b)!.map((w) => `\`${w}\``).join(", ")} |`),
      "",
      "Any leading word not in this list renders neutral and should fail review. `CRITICAL` or `ABSOLUTE` anywhere in `val` (case-insensitive) also triggers the red warn-row ring.",
    ];
    return lines.join("\n");
  }
  const lines: string[] = [];
  lines.push(`Eligible section types (severity-pill + warn-row): ${r.severityEligibleTypes.join(", ")}`);
  lines.push("");
  for (const b of order) {
    const label = SEVERITY_BUCKET_LABELS[b] ?? b;
    lines.push(`  ${label}`);
    lines.push(`    ${grouped.get(b)!.join(", ")}`);
  }
  lines.push("");
  lines.push("Any other leading word renders neutral and should fail review.");
  lines.push("`CRITICAL` or `ABSOLUTE` anywhere in `val` (case-insensitive) also triggers the red warn-row ring.");
  return lines.join("\n");
}

function renderSchema(fmt: Format, s: SchemaFacts): string {
  if (fmt === "md") {
    const lines = [
      "| Field | Required | Type |",
      "| --- | --- | --- |",
      ...s.topLevel.map(({ name, required, type }) => `| \`${name}\` | ${required ? "yes" : "no"} | ${type} |`),
      "",
      `Hex colour regex (server-side validation): \`/${s.hexRegexSource}/\``,
    ];
    return lines.join("\n");
  }
  const lines: string[] = [];
  lines.push("  Field       Required   Type");
  lines.push("  ---------   --------   ---------------");
  for (const { name, required, type } of s.topLevel) {
    lines.push(`  ${pad(name, 12)}${pad(required ? "yes" : "no", 11)}${type}`);
  }
  lines.push("");
  lines.push(`Hex colour regex (server-side validation): /${s.hexRegexSource}/`);
  return lines.join("\n");
}

function renderStatCap(fmt: Format, s: SchemaFacts): string {
  const text = `The server validates stat tiles at a maximum of ${s.statCap} per drug and Quick Prescribing Card rows at a maximum of ${s.quickCap}. Oversized payloads are rejected instead of silently truncated.`;
  return fmt === "md" ? text : text;
}

function renderTagsAllowlist(fmt: Format, r: RendererFacts): string {
  const tagList = r.tagsAllowlist.map((t) => (fmt === "md" ? `\`${t}\`` : t)).join(" | ");
  const text = `Indication row \`tags\` allowlist (used only inside \`ind\` sections): ${tagList}. Any other value renders as a neutral unknown chip and should fail review.`;
  return text;
}

// ─── Sentinel-based file rewriting ─────────────────────────────────────────

function regionRegex(region: RegionName): RegExp {
  return new RegExp(`(<!-- AUTO:${region}:START -->)([\\s\\S]*?)(<!-- AUTO:${region}:END -->)`, "g");
}

export function rewriteRegions(
  source: string,
  fmt: Format,
  facts: RendererFacts,
  schema: SchemaFacts,
): { output: string; missing: RegionName[] } {
  let out = source;
  const missing: RegionName[] = [];
  for (const region of REGIONS) {
    const re = regionRegex(region);
    if (!re.test(out)) {
      missing.push(region);
      continue;
    }
    const content = renderRegion(region, fmt, facts, schema).replace(/[ \t]+$/gm, "");
    out = out.replace(regionRegex(region), `$1\n${content}\n$3`);
  }
  return { output: out, missing };
}

// ─── Main ──────────────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);
  const checkMode = args.includes("--check");

  for (const p of [JS_PATH, DRUGS_TS_PATH, PROMPT_PATH, GUIDE_PATH]) {
    if (!existsSync(p)) {
      console.error(`Source file missing: ${p}`);
      process.exit(2);
    }
  }

  const DRUG_SCHEMA_TS_PATH = resolve(ROOT, "artifacts/api-server/src/drug-schema.ts");
  const facts = parseRenderer(readFileSync(JS_PATH, "utf8"));
  const schema = parseSchema(
    readFileSync(DRUG_SCHEMA_TS_PATH, "utf8") + "\n" + readFileSync(DRUGS_TS_PATH, "utf8"),
  );

  const targets: { path: string; fmt: Format }[] = [
    { path: PROMPT_PATH, fmt: "txt" },
    { path: GUIDE_PATH, fmt: "md" },
  ];

  let drift = 0;
  let missingTotal: { path: string; regions: RegionName[] }[] = [];
  for (const { path, fmt } of targets) {
    const original = readFileSync(path, "utf8");
    const { output, missing } = rewriteRegions(original, fmt, facts, schema);
    if (missing.length) {
      missingTotal.push({ path, regions: missing });
    }
    if (output !== original) {
      drift++;
      if (checkMode) {
        console.error(`DRIFT: ${path} would be rewritten.`);
      } else {
        writeFileSync(path, output);
        console.log(`WROTE: ${path}`);
      }
    } else {
      console.log(`OK:    ${path}`);
    }
  }

  if (missingTotal.length) {
    for (const { path, regions } of missingTotal) {
      console.error(`MISSING SENTINELS in ${path}: ${regions.join(", ")}`);
    }
    process.exit(1);
  }

  if (checkMode && drift > 0) {
    console.error(
      "\nConverter docs are stale. Run:\n  pnpm --filter @workspace/scripts run regen-converter-docs",
    );
    process.exit(1);
  }
  process.exit(0);
}

// Only run when invoked directly (not when imported by the sync check).
const isDirect = (() => {
  try {
    const argv1 = process.argv[1] ?? "";
    return argv1.endsWith("regen-converter-docs.ts") || argv1.endsWith("regen-converter-docs.js");
  } catch {
    return false;
  }
})();

if (isDirect) {
  main();
}
