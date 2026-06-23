/**
 * Drug entry fact-check + proof-check pipeline.
 *
 * Runs five layered checks against a drug entry (or a sweep of all entries)
 * and emits a traffic-light verification report.
 *
 *   Layer 1: Contract + lint  (Zod schema + renderer-aware lints)
 *   Layer 2: Placement        (canonical section order + row-key sanity)
 *   Layer 3: Mapping audit    (cross-check audit against placed JSON)
 *   Layer 4: Visual proof     (Playwright @ 375 / 834 / 1280px)
 *   Layer 5: Fact check       (Anthropic — only if --source provided)
 *
 * Exit codes:
 *   0  → GREEN or YELLOW (advisory only)
 *   1  → RED (contract / placement / mapping / visual failure)
 *   2  → tooling failure (cannot read source files, etc.)
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run check-drug-entry -- <path-or-id>
 *   pnpm --filter @workspace/scripts run check-drug-entry -- --all --check-only
 *   pnpm --filter @workspace/scripts run check-drug-entry -- ./entry.json --source ./pi.txt
 *   pnpm --filter @workspace/scripts run check-drug-entry -- 12 --report ./report.json
 */
import { readFileSync, existsSync, statSync, readdirSync } from "fs";
import { resolve, basename, dirname, join } from "path";
import { spawnSync } from "child_process";
import { db, drugs, drugSections, drugStats, drugQuick } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { loadRendererConstants, lintEntry } from "./drug-contract.js";

const ROOT = resolve(import.meta.dirname, "../..");
const API_SERVER_DIR = resolve(ROOT, "artifacts/api-server");

// ─── Shared types ─────────────────────────────────────────────────────────

type Severity = "RED" | "YELLOW" | "GREEN";

interface Finding {
  layer: "contract" | "placement" | "mapping" | "visual" | "fact";
  level: "fail" | "warn" | "info";
  msg: string;
}

interface DrugEntry {
  name: string;
  class: string;
  subclass: string;
  category: string;
  accent: string;
  tag: string;
  schedule: string;
  stats?: Array<{ label: string; value: string; cls?: string; flag?: string }>;
  sections?: Array<{
    title: string;
    type: string;
    rows: Array<{ key: string; val: string; tags?: string[]; patient?: Record<string, unknown> }>;
  }>;
  quick?: Array<{ label: string; value: string }>;
  // Optional metadata accepted at script level (NOT POSTed to API).
  __slug?: string;
  __id?: number;
  __source?: string; // path to JSON source for diagnostics
}

interface Report {
  source: string;
  name: string;
  level: Severity;
  findings: Finding[];
}

// ─── Renderer constants (loaded once via shared drug-contract module) ──────

const { SECTION_CODES, CANONICAL_ORDER, STAT_CAP, QUICK_CAP } = loadRendererConstants();

// ─── Layer 1: contract + lint ─────────────────────────────────────────────
// Delegates to the shared lintEntry() from drug-contract.ts so that
// validate-drug-json.ts and check-drug-entry.ts always run identical rules.

function contractCheck(drug: DrugEntry): Finding[] {
  return lintEntry(drug).map((v) => ({
    layer: "contract" as const,
    level: "fail" as const,
    msg: v.msg,
  }));
}

// ─── Layer 2: placement ───────────────────────────────────────────────────

// Suggested row keys per section type — informational, used for soft warnings.
// The normalize-row-keys script normalises stored data to match these sets.
// NOTE: dose rows are condition/indication-specific by design (e.g. "Renal
// Impairment", "Hypertension", "Acute Migraine") — the canonical set covers
// only the small number of generic administrative keys; condition-specific
// dose keys are expected to produce INFO advisories.
const EXPECTED_KEYS: Record<string, string[]> = {
  summary: ["Overview", "Maximum Dose", "Clinical Focus", "Bottom Line"],
  dose: ["Usual Range", "Administration", "Maximum Dose"],
  form: ["Brand Name", "Strengths", "Schedule", "Schedule / Access", "Formulation"],
  mon: ["Baseline", "Follow-up", "Effectiveness", "Adverse-effect", "Escalation"],
  contra: ["Absolute", "Avoid", "Cautions"],
  comp: ["Pros", "Cons"],
};

function placementCheck(drug: DrugEntry): Finding[] {
  const findings: Finding[] = [];
  if (!drug.sections || drug.sections.length === 0) return findings;

  // Canonical order: positions of each present section in CANONICAL_ORDER must
  // be strictly non-decreasing (duplicates allowed — e.g. Rapid Summary may be
  // first AND last in some drugs that have a closing summary; we skip dupes).
  let lastPos = -1;
  let lastCode = "";
  for (const sec of drug.sections) {
    const pos = CANONICAL_ORDER.indexOf(sec.type);
    if (pos === -1) continue; // contract layer already flagged the unknown code
    if (pos < lastPos) {
      findings.push({
        layer: "placement",
        level: "fail",
        msg:
          `section "${sec.title}" (type ${sec.type}) appears AFTER "${lastCode}" but the canonical ` +
          `order is: ${CANONICAL_ORDER.join(", ")}.`,
      });
      break; // one report is enough — order is broken
    }
    lastPos = pos;
    lastCode = sec.type;
  }

  // First section MUST be summary (if any sections present at all).
  if (drug.sections[0].type !== "summary") {
    findings.push({
      layer: "placement",
      level: "warn",
      msg: `first section is "${drug.sections[0].type}", not "summary". The renderer auto-expands the first section and treats it as the "Start Here" panel.`,
    });
  }

  // Per-row key advisory — emit one info per non-canonical row so reviewers
  // can spot mixed canonical/non-canonical keys (not just all-or-nothing).
  for (const sec of drug.sections) {
    const expected = EXPECTED_KEYS[sec.type];
    if (!expected) continue;
    const allowed = new Set(expected.map((s) => s.toLowerCase()));
    for (const row of sec.rows) {
      if (row.key && !allowed.has(row.key.toLowerCase())) {
        findings.push({
          layer: "placement",
          level: "info",
          msg: `section "${sec.title}" (type ${sec.type}) row key "${row.key}" is not canonical for this section (canonical: ${expected.join(" / ")}).`,
        });
      }
    }
  }

  return findings;
}

// ─── Cross-drug consistency (sweep mode) ─────────────────────────────────
// Required by the verification spec: drugs sharing a `category` should share
// the same `accent`. We compute the most common accent per category from the
// input set itself (no separate source-of-truth exists in the renderer) and
// flag drugs that deviate.

function categoryAccentSweep(drugs: DrugEntry[]): Map<string, Finding[]> {
  const findingsByName = new Map<string, Finding[]>();
  const accentCountByCategory = new Map<string, Map<string, number>>();
  for (const d of drugs) {
    if (!d.category || !d.accent) continue;
    let inner = accentCountByCategory.get(d.category);
    if (!inner) {
      inner = new Map();
      accentCountByCategory.set(d.category, inner);
    }
    inner.set(d.accent.toLowerCase(), (inner.get(d.accent.toLowerCase()) ?? 0) + 1);
  }
  // dominant accent per category (must hold >50% of entries to count)
  const dominant = new Map<string, string>();
  for (const [cat, counts] of accentCountByCategory) {
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    let best: [string, number] | null = null;
    for (const e of counts) if (!best || e[1] > best[1]) best = e;
    if (best && best[1] / total > 0.5) dominant.set(cat, best[0]);
  }
  for (const d of drugs) {
    if (!d.category || !d.accent) continue;
    const want = dominant.get(d.category);
    if (want && d.accent.toLowerCase() !== want) {
      const list = findingsByName.get(d.name) ?? [];
      list.push({
        layer: "placement",
        level: "warn",
        msg:
          `category↔accent drift — "${d.name}" uses ${d.accent} but the dominant ` +
          `accent for category "${d.category}" is ${want}.`,
      });
      findingsByName.set(d.name, list);
    }
  }
  return findingsByName;
}

// ─── Layer 3: mapping-audit cross-check ───────────────────────────────────

interface MappingAudit {
  rows: Array<{ source: string; section: string }>;
  placeholders: string[];
}

/** Parse a converter mapping audit. Format is intentionally loose:
 *   SOURCE HEADING -> section_code
 *   SOURCE HEADING => section_code
 *   - SOURCE HEADING => section_code
 *   PLACEHOLDERS USED: <section_code> (<reason>), <section_code> (<reason>)
 */
function parseMappingAudit(text: string): MappingAudit {
  const rows: Array<{ source: string; section: string }> = [];
  const placeholders: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const phMatch = line.match(/^PLACEHOLDERS USED\s*[:\-]\s*(.+)$/i);
    if (phMatch) {
      for (const m of phMatch[1].matchAll(/([a-z]+)/g)) {
        if (SECTION_CODES.has(m[1])) placeholders.push(m[1]);
      }
      continue;
    }
    const m = line.match(/^[-*]?\s*(.+?)\s*(?:->|=>|→)\s*([a-z][a-z]+)\b/);
    if (m) rows.push({ source: m[1].trim(), section: m[2].trim() });
  }
  return { rows, placeholders };
}

function mappingAuditCheck(drug: DrugEntry, audit: MappingAudit): Finding[] {
  const findings: Finding[] = [];
  const placedTypes = new Set((drug.sections ?? []).map((s) => s.type));
  const placeholderSet = new Set(audit.placeholders);

  // Every audit row's target must be a real placed section.
  for (const row of audit.rows) {
    if (!SECTION_CODES.has(row.section)) {
      findings.push({
        layer: "mapping",
        level: "fail",
        msg: `audit row "${row.source}" maps to unknown section code "${row.section}".`,
      });
      continue;
    }
    if (!placedTypes.has(row.section)) {
      findings.push({
        layer: "mapping",
        level: "fail",
        msg: `audit row "${row.source}" → ${row.section}, but no section of that type was placed in the JSON.`,
      });
    }
  }

  // Every placed section must trace back to an audit row OR a placeholder.
  const auditTargets = new Set(audit.rows.map((r) => r.section));
  for (const type of placedTypes) {
    if (!auditTargets.has(type) && !placeholderSet.has(type)) {
      findings.push({
        layer: "mapping",
        level: "fail",
        msg: `placed section "${type}" has no corresponding audit row and is not declared a placeholder — silent invention.`,
      });
    }
  }

  return findings;
}

// ─── Temp DB insert helpers (used to enable visual proof on file inputs) ──

function slugifyName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function insertTempDrug(drug: DrugEntry): Promise<{ id: number; slug: string }> {
  const slug = `_check_${slugifyName(drug.name)}_${Date.now()}`;
  const [row] = await db
    .insert(drugs)
    .values({
      slug,
      name: drug.name,
      class: drug.class,
      subclass: drug.subclass,
      category: drug.category,
      accent: drug.accent,
      tag: drug.tag,
      schedule: drug.schedule,
    })
    .returning({ id: drugs.id });

  if (drug.stats && drug.stats.length > 0) {
    await db.insert(drugStats).values(
      drug.stats.slice(0, STAT_CAP).map((s, i) => ({
        drugId: row.id,
        label: s.label,
        value: s.value,
        cls: s.cls || "",
        flag: s.flag || "",
        sortOrder: i,
      })),
    );
  }
  if (drug.sections && drug.sections.length > 0) {
    const rows: typeof drugSections.$inferInsert[] = [];
    drug.sections.forEach((sec, secIdx) => {
      sec.rows.forEach((r, rowIdx) => {
        rows.push({
          drugId: row.id,
          sectionTitle: sec.title,
          sectionType: sec.type,
          sectionSort: secIdx,
          rowKey: r.key,
          rowVal: r.val,
          rowTags: Array.isArray(r.tags) ? r.tags : [],
          rowPatient: r.patient ?? null,
          rowSort: rowIdx,
        });
      });
    });
    if (rows.length > 0) await db.insert(drugSections).values(rows);
  }
  if (drug.quick && drug.quick.length > 0) {
    await db.insert(drugQuick).values(
      drug.quick.slice(0, QUICK_CAP).map((q, i) => ({
        drugId: row.id,
        label: q.label,
        value: q.value,
        sortOrder: i,
      })),
    );
  }
  return { id: row.id, slug };
}

async function removeTempDrug(id: number): Promise<void> {
  await db.delete(drugQuick).where(eq(drugQuick.drugId, id));
  await db.delete(drugSections).where(eq(drugSections.drugId, id));
  await db.delete(drugStats).where(eq(drugStats.drugId, id));
  await db.delete(drugs).where(eq(drugs.id, id));
}

// ─── Layer 4: visual proof (Playwright) ──────────────────────────────────

function visualCheck(drug: DrugEntry, slug: string, reportDir: string | null): Finding[] {
  const findings: Finding[] = [];
  const env = {
    ...process.env,
    DRUG_SLUG: slug,
    DRUG_REPORT_DIR: reportDir ?? "",
    DRUG_ACCENT: drug.accent ?? "",
    DRUG_SCHEDULE: drug.schedule ?? "",
    DRUG_HAS_STATS: drug.stats && drug.stats.length > 0 ? "1" : "0",
  };
  const result = spawnSync(
    "pnpm",
    [
      "--filter",
      "@workspace/api-server",
      "exec",
      "playwright",
      "test",
      "tests/single-drug.spec.ts",
      "--reporter=line",
    ],
    { cwd: ROOT, env, encoding: "utf8", timeout: 120_000 },
  );
  if (result.status === 0) {
    return findings;
  }
  const tail = ((result.stdout || "") + (result.stderr || ""))
    .split("\n")
    .filter((l) => /✘|Error|failed|expect/.test(l))
    .slice(0, 8)
    .join("\n");
  findings.push({
    layer: "visual",
    level: "fail",
    msg:
      `Playwright single-drug spec failed for slug "${slug}" (exit ${result.status}). ` +
      `Top failure lines:\n${tail || "(no output captured — see CLI logs)"}`,
  });
  return findings;
}

// ─── Layer 5: fact check (Anthropic) ─────────────────────────────────────

async function factCheck(drug: DrugEntry, sourceText: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const baseURL = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  if (!baseURL || !apiKey) {
    findings.push({
      layer: "fact",
      level: "info",
      msg: "Anthropic integration not configured — skipping fact-check (set AI_INTEGRATIONS_ANTHROPIC_* env vars).",
    });
    return findings;
  }

  // Collect claims worth checking — doses, schedule, contraindications,
  // interactions, stats, severity-flagged rows. Pearls / best-uses are
  // advisory-only and we don't include them by default.
  const claims: string[] = [];
  if (drug.schedule) claims.push(`Schedule: ${drug.schedule}`);
  for (const stat of drug.stats ?? []) claims.push(`Stat — ${stat.label}: ${stat.value}`);
  for (const sec of drug.sections ?? []) {
    if (!["dose", "contra", "inter", "mon", "spec", "risk", "safe"].includes(sec.type)) continue;
    for (const row of sec.rows) {
      claims.push(`${sec.type}/${row.key}: ${row.val}`);
    }
  }
  if (claims.length === 0) {
    findings.push({ layer: "fact", level: "info", msg: "No checkable claims found in entry." });
    return findings;
  }

  const Anthropic = (await import("@anthropic-ai/sdk")).default;
  const client = new Anthropic({ baseURL, apiKey });

  const system =
    "You are a conservative clinical fact-checker. You will be given SOURCE TEXT and a list of CLAIMS extracted from a drug-guide entry. " +
    "For each claim, decide whether the SOURCE TEXT directly supports it. " +
    "Output a strict JSON object: {\"unsupported\": [\"claim text 1\", \"claim text 2\"], \"notes\": \"\"}. " +
    "Only include a claim under \"unsupported\" if the source clearly contradicts it OR is silent on the specific number/word. " +
    "Do NOT include claims that are merely paraphrased. Do NOT invent. If unsure, omit the claim from \"unsupported\".";

  const user =
    `SOURCE TEXT:\n${sourceText}\n\nCLAIMS (one per line):\n` +
    claims.map((c, i) => `${i + 1}. ${c}`).join("\n");

  let raw: string;
  try {
    const resp = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 8192,
      system,
      messages: [{ role: "user", content: user }],
    });
    raw = resp.content
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { type: string; text?: string }) => b.text ?? "")
      .join("\n");
  } catch (err) {
    findings.push({
      layer: "fact",
      level: "warn",
      msg: `Anthropic call failed: ${(err as Error).message}. Skipping fact-check.`,
    });
    return findings;
  }

  let parsed: { unsupported?: string[]; notes?: string } | null = null;
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
  } catch {
    parsed = null;
  }
  if (!parsed) {
    findings.push({
      layer: "fact",
      level: "warn",
      msg: `Could not parse fact-checker response as JSON. Raw: ${raw.slice(0, 240)}…`,
    });
    return findings;
  }
  for (const claim of parsed.unsupported ?? []) {
    findings.push({
      layer: "fact",
      level: "warn",
      msg: `UNSUPPORTED — ${claim}`,
    });
  }
  if ((parsed.unsupported ?? []).length === 0) {
    findings.push({
      layer: "fact",
      level: "info",
      msg: `Fact-checker found no unsupported claims (${claims.length} checked).`,
    });
  }
  return findings;
}

// ─── Input loading ────────────────────────────────────────────────────────

async function loadFromDb(idOrSlug: string): Promise<DrugEntry | null> {
  const numericId = /^\d+$/.test(idOrSlug) ? parseInt(idOrSlug, 10) : null;
  const [drug] = numericId
    ? await db.select().from(drugs).where(eq(drugs.id, numericId))
    : await db.select().from(drugs).where(eq(drugs.slug, idOrSlug));
  if (!drug) return null;
  const stats = await db
    .select()
    .from(drugStats)
    .where(eq(drugStats.drugId, drug.id))
    .orderBy(asc(drugStats.sortOrder));
  const sectionRows = await db
    .select()
    .from(drugSections)
    .where(eq(drugSections.drugId, drug.id))
    .orderBy(asc(drugSections.sectionSort), asc(drugSections.rowSort));
  const quick = await db
    .select()
    .from(drugQuick)
    .where(eq(drugQuick.drugId, drug.id))
    .orderBy(asc(drugQuick.sortOrder));

  // Group section rows by section_sort + section_type.
  const secMap = new Map<
    number,
    { title: string; type: string; rows: { key: string; val: string; tags?: string[]; patient?: Record<string, unknown> }[] }
  >();
  for (const r of sectionRows) {
    if (!secMap.has(r.sectionSort)) {
      secMap.set(r.sectionSort, { title: r.sectionTitle, type: r.sectionType, rows: [] });
    }
    secMap.get(r.sectionSort)!.rows.push({
      key: r.rowKey,
      val: r.rowVal,
      tags: r.rowTags && r.rowTags.length ? r.rowTags : undefined,
      patient: r.rowPatient ?? undefined,
    });
  }
  const sections = [...secMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

  return {
    name: drug.name,
    class: drug.class,
    subclass: drug.subclass,
    category: drug.category,
    accent: drug.accent,
    tag: drug.tag,
    schedule: drug.schedule,
    stats: stats.map((s) => ({ label: s.label, value: s.value, cls: s.cls || undefined, flag: s.flag || undefined })),
    sections,
    quick: quick.map((q) => ({ label: q.label, value: q.value })),
    __slug: drug.slug,
    __id: drug.id,
    __source: `db:${drug.slug}`,
  };
}

function loadFromFile(filePath: string): DrugEntry[] {
  const text = readFileSync(filePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`${filePath}: invalid JSON — ${(err as Error).message}`);
  }
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map((d) => ({ ...(d as DrugEntry), __source: filePath }));
}

async function loadInputs(arg: string, sweepAll: boolean): Promise<DrugEntry[]> {
  if (sweepAll) {
    const all = await db.select({ slug: drugs.slug }).from(drugs).orderBy(asc(drugs.name));
    const out: DrugEntry[] = [];
    for (const { slug } of all) {
      const drug = await loadFromDb(slug);
      if (drug) out.push(drug);
    }
    return out;
  }
  if (existsSync(arg)) {
    const st = statSync(arg);
    if (st.isDirectory()) {
      const files = readdirSync(arg)
        .filter((f) => f.endsWith(".json"))
        .map((f) => join(arg, f));
      const out: DrugEntry[] = [];
      for (const f of files) out.push(...loadFromFile(f));
      return out;
    }
    return loadFromFile(arg);
  }
  // Fallback: treat as id / slug
  const drug = await loadFromDb(arg);
  if (!drug) throw new Error(`No drug found in DB for id/slug "${arg}", and no file at that path.`);
  return [drug];
}

// ─── Reporting ────────────────────────────────────────────────────────────

function rollUp(findings: Finding[]): Severity {
  if (findings.some((f) => f.level === "fail")) return "RED";
  if (findings.some((f) => f.level === "warn")) return "YELLOW";
  return "GREEN";
}

function printReport(reports: Report[]): void {
  for (const r of reports) {
    const colour = r.level === "RED" ? "🔴" : r.level === "YELLOW" ? "🟡" : "🟢";
    console.log(`\n${colour} ${r.level} — ${r.name}  [${r.source}]`);
    if (r.findings.length === 0) {
      console.log("  (no findings)");
      continue;
    }
    for (const f of r.findings) {
      const tag = f.level === "fail" ? "FAIL" : f.level === "warn" ? "WARN" : "INFO";
      console.log(`  [${tag}] (${f.layer}) ${f.msg.replace(/\n/g, "\n         ")}`);
    }
  }

  const counts = { GREEN: 0, YELLOW: 0, RED: 0 };
  for (const r of reports) counts[r.level]++;
  console.log(
    `\nSummary: ${reports.length} entr${reports.length === 1 ? "y" : "ies"} — ` +
      `🟢 ${counts.GREEN} GREEN  🟡 ${counts.YELLOW} YELLOW  🔴 ${counts.RED} RED`,
  );
  console.log(
    "Reminder: GREEN means no machine-detectable issues. It is NOT clinical sign-off.",
  );
}

// ─── CLI ──────────────────────────────────────────────────────────────────

interface CliOpts {
  target: string | null;
  sweepAll: boolean;
  checkOnly: boolean;
  source: string | null;
  report: string | null;
}

function parseArgs(argv: string[]): CliOpts {
  const opts: CliOpts = {
    target: null,
    sweepAll: false,
    checkOnly: false,
    source: null,
    report: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") opts.sweepAll = true;
    else if (a === "--check-only") opts.checkOnly = true;
    else if (a === "--source") {
      const v = argv[++i];
      if (!v) {
        console.error("--source requires a file path argument.");
        process.exit(2);
      }
      opts.source = v;
    } else if (a === "--report") {
      const v = argv[++i];
      if (!v) {
        console.error("--report requires a file path argument.");
        process.exit(2);
      }
      opts.report = v;
    }
    else if (!a.startsWith("--")) opts.target = a;
  }
  return opts;
}

function findSiblingAudit(jsonPath: string): string | null {
  const base = basename(jsonPath).replace(/\.json$/i, "");
  const candidates = [
    join(dirname(jsonPath), `${base}.audit.txt`),
    join(dirname(jsonPath), `${base}.audit.md`),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.target && !opts.sweepAll) {
    console.error(
      "Usage: pnpm --filter @workspace/scripts run check-drug-entry -- <path-or-id|--all> " +
        "[--source <file>] [--report <out.json>] [--check-only]",
    );
    process.exit(2);
  }

  let inputs: DrugEntry[];
  try {
    inputs = await loadInputs(opts.target ?? "", opts.sweepAll);
  } catch (err) {
    console.error(`FATAL: ${(err as Error).message}`);
    process.exit(2);
  }

  const reports: Report[] = [];

  // Cross-drug category↔accent consistency (only meaningful with ≥2 inputs).
  const sweepFindings =
    inputs.length >= 2 ? categoryAccentSweep(inputs) : new Map<string, Finding[]>();

  for (const drug of inputs) {
    const findings: Finding[] = [];

    findings.push(...contractCheck(drug));
    findings.push(...placementCheck(drug));
    const cross = sweepFindings.get(drug.name);
    if (cross) findings.push(...cross);

    // Layer 3 — mapping audit (if a sibling audit exists)
    if (drug.__source && !drug.__source.startsWith("db:")) {
      const auditPath = findSiblingAudit(drug.__source);
      if (auditPath) {
        try {
          const audit = parseMappingAudit(readFileSync(auditPath, "utf8"));
          findings.push(...mappingAuditCheck(drug, audit));
        } catch (err) {
          findings.push({
            layer: "mapping",
            level: "warn",
            msg: `Failed to read sibling audit ${auditPath}: ${(err as Error).message}`,
          });
        }
      }
    }

    // Heavy layers — only for non --check-only mode.
    if (!opts.checkOnly) {
      let slug = drug.__slug;
      let tempInsertId: number | null = null;
      // For file inputs, insert a temporary copy into the DB so the SPA can
      // load it by hash. Cleaned up in the finally block below.
      if (!slug) {
        try {
          const inserted = await insertTempDrug(drug);
          tempInsertId = inserted.id;
          slug = inserted.slug;
        } catch (err) {
          findings.push({
            layer: "visual",
            level: "warn",
            msg: `Could not insert temp drug for visual check: ${(err as Error).message}.`,
          });
        }
      }
      try {
        if (slug) {
          findings.push(...visualCheck(drug, slug, opts.report ? dirname(opts.report) : null));
        }
        if (opts.source) {
          if (!existsSync(opts.source)) {
            findings.push({
              layer: "fact",
              level: "warn",
              msg: `--source file not found: ${opts.source}`,
            });
          } else {
            findings.push(...(await factCheck(drug, readFileSync(opts.source, "utf8"))));
          }
        }
      } finally {
        if (tempInsertId !== null) {
          try {
            await removeTempDrug(tempInsertId);
          } catch (err) {
            findings.push({
              layer: "visual",
              level: "warn",
              msg: `Failed to clean up temp drug ${tempInsertId}: ${(err as Error).message}`,
            });
          }
        }
      }
    }

    reports.push({
      source: drug.__source ?? "(unknown)",
      name: drug.name,
      level: rollUp(findings),
      findings,
    });
  }

  printReport(reports);

  if (opts.report) {
    const { writeFileSync, mkdirSync } = await import("fs");
    mkdirSync(dirname(opts.report), { recursive: true });
    writeFileSync(opts.report, JSON.stringify(reports, null, 2));
    console.log(`\nWrote machine-readable report → ${opts.report}`);
  }

  // Drain DB pool so the process can exit cleanly.
  try {
    const { pool } = await import("@workspace/db");
    await pool.end();
  } catch {
    /* ignore */
  }

  const anyRed = reports.some((r) => r.level === "RED");
  process.exit(anyRed ? 1 : 0);
}

main().catch((err) => {
  console.error(`FATAL: ${(err as Error).stack ?? err}`);
  process.exit(2);
});

// silence "API_SERVER_DIR is unused" if reorganised later
void API_SERVER_DIR;
