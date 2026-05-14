import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { INDICATION_TAGS, isRegulatoryTag } from "./badge-policy.js";

interface DrugRow {
  key?: unknown;
  val?: unknown;
  tags?: unknown;
}

interface DrugSection {
  type?: unknown;
  rows?: unknown;
}

interface DrugEntry {
  name?: unknown;
  slug?: unknown;
  sections?: unknown;
}

interface ReviewedBadgeChange {
  id: string;
  approved: true;
  slug: string;
  sectionType: string;
  rowKey: string;
  currentValue: string;
  replacementValue?: string;
  currentTags?: string[];
  replacementTags?: string[];
  sourceNote?: string;
  reviewerNote: string;
}

interface ReviewedBadgeChangeFile {
  snapshotPath?: string;
  changes: ReviewedBadgeChange[];
}

const ROOT = resolve(import.meta.dirname, "../..");
const DEFAULT_SNAPSHOT = resolve(ROOT, "scripts/src/drugs-snapshot.json");

function usage(): never {
  console.error(
    [
      "Usage: pnpm --filter @workspace/scripts run badge:apply -- --review <reviewed-json> [--snapshot <path>] [--write]",
      "",
      "Without --write, the command validates and prints a dry-run summary only.",
      "Review JSON shape:",
      "{",
      '  "changes": [',
      '    { "id": "BADGE-0001", "approved": true, "slug": "...", "sectionType": "dose",',
      '      "rowKey": "Renal Impairment", "currentValue": "...", "replacementValue": "...",',
      '      "reviewerNote": "Why this change is correct", "sourceNote": "Required for tag changes" }',
      "  ]",
      "}",
    ].join("\n"),
  );
  process.exit(2);
}

function parseArgs(argv: string[]): { reviewPath: string; snapshotPath: string; write: boolean } {
  let reviewPath = "";
  let snapshotPath = DEFAULT_SNAPSHOT;
  let write = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--review") {
      const next = argv[i + 1];
      if (!next) usage();
      reviewPath = resolve(next);
      i += 1;
    } else if (arg === "--snapshot") {
      const next = argv[i + 1];
      if (!next) usage();
      snapshotPath = resolve(next);
      i += 1;
    } else if (arg === "--write") {
      write = true;
    } else if (arg === "--help" || arg === "-h") {
      usage();
    } else {
      console.error(`Unknown argument: ${arg}`);
      usage();
    }
  }

  if (!reviewPath) usage();
  return { reviewPath, snapshotPath, write };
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

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function parseJsonFile<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function assertReviewedChange(change: ReviewedBadgeChange): void {
  if (!change.id || !change.slug || !change.sectionType || !change.rowKey || !change.currentValue) {
    throw new Error(`Change ${change.id || "(missing id)"} is missing required targeting fields.`);
  }
  if (change.approved !== true) {
    throw new Error(`Change ${change.id} is not explicitly approved.`);
  }
  if (!change.reviewerNote || change.reviewerNote.trim().length < 8) {
    throw new Error(`Change ${change.id} needs a reviewerNote explaining why it is correct.`);
  }
  if (change.replacementValue === undefined && change.replacementTags === undefined) {
    throw new Error(`Change ${change.id} has no replacementValue or replacementTags.`);
  }
  if (change.replacementTags !== undefined) {
    for (const tag of change.replacementTags) {
      if (!isRegulatoryTag(tag)) {
        throw new Error(
          `Change ${change.id} uses unsupported tag "${tag}". Allowed tags: ${INDICATION_TAGS.join(", ")}.`,
        );
      }
    }
    if (!change.sourceNote || change.sourceNote.trim().length < 8) {
      throw new Error(`Change ${change.id} changes regulatory tags and needs a sourceNote.`);
    }
  }
}

function findTarget(
  drugs: DrugEntry[],
  change: ReviewedBadgeChange,
): { drug: DrugEntry; section: DrugSection; row: DrugRow } {
  const drug = drugs.find((entry) => asString(entry.slug) === change.slug);
  if (!drug) throw new Error(`Change ${change.id}: no drug found for slug "${change.slug}".`);

  const section = asSections(drug.sections).find((candidate) => asString(candidate.type) === change.sectionType);
  if (!section) {
    throw new Error(`Change ${change.id}: no "${change.sectionType}" section found on ${change.slug}.`);
  }

  const row = asRows(section.rows).find(
    (candidate) => asString(candidate.key) === change.rowKey && asString(candidate.val) === change.currentValue,
  );
  if (!row) {
    throw new Error(`Change ${change.id}: no matching row/value found. Snapshot may have changed since review.`);
  }

  return { drug, section, row };
}

function applyReviewedChanges(
  drugs: DrugEntry[],
  changes: ReviewedBadgeChange[],
): { changedValues: number; changedTags: number } {
  let changedValues = 0;
  let changedTags = 0;

  for (const change of changes) {
    assertReviewedChange(change);
    const { section, row } = findTarget(drugs, change);

    if (change.replacementValue !== undefined) {
      row.val = change.replacementValue;
      changedValues += 1;
    }

    if (change.replacementTags !== undefined) {
      if (asString(section.type) !== "ind") {
        throw new Error(`Change ${change.id}: regulatory tags can only be applied inside ind sections.`);
      }
      const currentTags = asStringArray(row.tags);
      if (change.currentTags && JSON.stringify(currentTags) !== JSON.stringify(change.currentTags)) {
        throw new Error(`Change ${change.id}: currentTags do not match snapshot. Snapshot may have changed.`);
      }
      row.tags = change.replacementTags;
      changedTags += 1;
    }
  }

  return { changedValues, changedTags };
}

function main(): void {
  const { reviewPath, snapshotPath, write } = parseArgs(process.argv.slice(2));
  const review = parseJsonFile<ReviewedBadgeChangeFile>(reviewPath);
  const actualSnapshotPath = review.snapshotPath ? resolve(ROOT, review.snapshotPath) : snapshotPath;
  const drugs = parseJsonFile<DrugEntry[]>(actualSnapshotPath);

  if (!Array.isArray(review.changes) || review.changes.length === 0) {
    throw new Error("Review file must contain at least one approved change.");
  }
  if (!Array.isArray(drugs)) {
    throw new Error("Snapshot must be a JSON array.");
  }

  const result = applyReviewedChanges(drugs, review.changes);
  console.log(
    `${write ? "Applied" : "Dry run"} ${review.changes.length} approved badge change(s): ${result.changedValues} row value update(s), ${result.changedTags} tag update(s).`,
  );

  if (write) {
    writeFileSync(actualSnapshotPath, `${JSON.stringify(drugs, null, 2)}\n`);
    console.log(`Wrote ${actualSnapshotPath}`);
  } else {
    console.log("No files changed. Re-run with --write after reviewing the dry-run result.");
  }
}

main();
