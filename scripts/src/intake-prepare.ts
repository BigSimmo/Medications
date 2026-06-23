/**
 * Create a reviewed intake candidate scaffold from source material.
 *
 * The scaffold deliberately starts as needs_review. It is not suitable to
 * apply until the payload has been rewritten, appraised, sourced, and approved.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

function slugify(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "candidate"
  );
}

interface CliOpts {
  source: string | null;
  payload: string | null;
  name: string | null;
  mode: "create" | "update";
  slug: string | null;
  outDir: string;
}

function parseArgs(argv: string[]): CliOpts {
  const opts: CliOpts = {
    source: null,
    payload: null,
    name: null,
    mode: "create",
    slug: null,
    outDir: resolve(ROOT, "data/intake/candidates"),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--source") opts.source = argv[++i];
    else if (arg === "--payload") opts.payload = argv[++i];
    else if (arg === "--name") opts.name = argv[++i];
    else if (arg === "--mode") opts.mode = argv[++i] as CliOpts["mode"];
    else if (arg === "--slug") opts.slug = argv[++i];
    else if (arg === "--out-dir") opts.outDir = argv[++i];
  }

  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.source && !opts.payload) {
  console.error("Usage: intake:prepare -- --source <raw.txt> [--payload converted.json] [--name \"Drug name\"]");
  process.exit(2);
}

let payload: unknown | undefined;
if (opts.payload) {
  payload = JSON.parse(readFileSync(resolve(opts.payload), "utf8"));
}

const payloadName =
  payload && typeof payload === "object" && typeof (payload as { name?: unknown }).name === "string"
    ? ((payload as { name: string }).name)
    : null;

const sourceText = opts.source ? readFileSync(resolve(opts.source), "utf8") : "";
const title = opts.name ?? payloadName ?? (opts.source ? basename(opts.source) : "Untitled intake candidate");
const slug = opts.slug ?? slugify(title);

const candidate = {
  candidateVersion: 1,
  status: "needs_review",
  decision: payload ? (opts.mode === "create" ? "add_after_rewrite" : "merge_with_existing") : "needs_human_review",
  target: {
    mode: opts.mode,
    ...(opts.mode === "update" ? { slug } : {}),
  },
  source: {
    title,
    submittedAt: new Date().toISOString(),
    rawSourcePath: opts.source ? resolve(opts.source) : undefined,
    summary: sourceText ? sourceText.replace(/\s+/g, " ").trim().slice(0, 500) : undefined,
    references: [],
  },
  appraisal: {
    confidence: "low",
    riskLevel: "medium",
    scores: {
      relevance: 0,
      evidence: 0,
      novelty: 0,
      safety: 0,
      clarity: 0,
      structureFit: 0,
      overall: 0,
    },
    rationale: [],
    risks: ["Unreviewed source material"],
    requiredVerification: [
      "Confirm source authority and date.",
      "Check clinical claims against appropriate Australian sources.",
      "Rewrite payload into the app structure and include a source section.",
    ],
    decisionReason: "Draft candidate created for review.",
  },
  ...(payload ? { payload } : {}),
};

const outDir = resolve(opts.outDir);
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, `${slug}.candidate.json`);
writeFileSync(outPath, JSON.stringify(candidate, null, 2) + "\n", "utf8");
console.log(outPath);
