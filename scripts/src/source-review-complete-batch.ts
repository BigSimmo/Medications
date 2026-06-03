import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  type AppraiserCoverageRecord,
  buildAppraiserCoverageReport,
  writeAppraiserCoverageReport,
} from "./source-review-coverage.js";
import {
  type BatchEvidenceBuildResult,
  buildEvidenceForBatch,
  writeBatchEvidenceArtifacts,
} from "./source-review-seed-batch.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SCRIPTS_DIR = path.resolve(ROOT, "scripts");
const REPORTS_DIR = path.resolve(ROOT, "reports");
const SUMMARY_DIR = path.resolve(REPORTS_DIR, "batch-completion");
const TSX_CLI = path.resolve(SCRIPTS_DIR, "node_modules/tsx/dist/cli.mjs");

export const BATCH_COMPLETION_BLOCKING_STATUSES = [
  "needs-source-pack",
  "blocked-source-gap",
  "source-ready-pending-appraiser",
  "implemented-with-source-gap",
  "blocked-appraiser-error",
] as const;

export const BATCH_COMPLETION_ACCEPTED_STATUSES = ["implemented", "source-gap-scaffolded"] as const;

interface CommandResult {
  label: string;
  command: string;
  args: string[];
}

interface BatchCompletionSummary {
  generatedAt: string;
  checkedAt: string;
  group: string;
  writeRequested: boolean;
  fullVerifyRequested: boolean;
  completionReady: boolean;
  proposedEditCount: number;
  sourceCount: number;
  appraisedSlugs: string[];
  alreadyCurrentSlugs: string[];
  editedSlugs: string[];
  sourceGapScaffoldedSlugs: string[];
  blockingRecords: Array<Pick<AppraiserCoverageRecord, "slug" | "status" | "blocker" | "nextRequiredSources">>;
  commandsRun: CommandResult[];
  reportFiles: {
    evidence: string;
    coverage: string;
    review: string;
    apply: string;
    summaryJson: string;
    summaryMarkdown: string;
  };
}

function argValue(name: string, fallback = ""): string {
  const args = process.argv.slice(2);
  const prefix = `${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")) return args[index + 1];
  return fallback;
}

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

function rel(file: string): string {
  return path.relative(ROOT, file).replace(/\\/g, "/");
}

function run(label: string, script: string, args: string[], commandsRun: CommandResult[]): Promise<void> {
  const commandArgs = [TSX_CLI, script, ...args];
  commandsRun.push({ label, command: process.execPath, args: commandArgs.map((arg) => relOrValue(arg)) });
  console.log(`\n[content:complete-batch] ${label}`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, commandArgs, {
      cwd: SCRIPTS_DIR,
      stdio: "inherit",
      shell: false,
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed with exit code ${code}`));
    });
  });
}

function runNode(label: string, script: string, args: string[], commandsRun: CommandResult[]): Promise<void> {
  commandsRun.push({ label, command: process.execPath, args: [rel(script), ...args] });
  console.log(`\n[content:complete-batch] ${label}`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: ROOT,
      stdio: "inherit",
      shell: false,
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed with exit code ${code}`));
    });
  });
}

function relOrValue(value: string): string {
  return path.isAbsolute(value) && value.startsWith(ROOT) ? rel(value) : value;
}

export function getBatchCompletionBlockingRecords(records: AppraiserCoverageRecord[]): AppraiserCoverageRecord[] {
  const blocking = new Set<string>(BATCH_COMPLETION_BLOCKING_STATUSES);
  return records.filter((record) => blocking.has(record.status));
}

function renderSummaryMarkdown(summary: BatchCompletionSummary): string {
  const blockers =
    summary.blockingRecords.length > 0
      ? summary.blockingRecords
          .map((record) => `| ${record.slug} | ${record.status} | ${record.blocker ?? record.nextRequiredSources.join(" ")} |`)
          .join("\n")
      : "| None |  |  |";
  const commands = summary.commandsRun
    .map((command) => `- ${command.label}: \`${[command.command, ...command.args].join(" ")}\``)
    .join("\n");
  return `# Batch Completion Summary

Generated: ${summary.generatedAt}
Group: ${summary.group}
Checked-at date: ${summary.checkedAt}
Write requested: ${summary.writeRequested ? "yes" : "no"}
Full verify requested: ${summary.fullVerifyRequested ? "yes" : "no"}
Completion ready: ${summary.completionReady ? "yes" : "no"}

## Counts

- Sources: ${summary.sourceCount}
- Proposed edits: ${summary.proposedEditCount}
- Appraised drugs: ${summary.appraisedSlugs.length}
- Already current drugs: ${summary.alreadyCurrentSlugs.length}
- Edited drugs: ${summary.editedSlugs.length}
- Source-gap scaffolds: ${summary.sourceGapScaffoldedSlugs.length}
- Blocking records: ${summary.blockingRecords.length}

## Blocking Records

| Slug | Status | Blocker |
| --- | --- | --- |
${blockers}

## Commands Run

${commands}

## Files

- Evidence: \`${summary.reportFiles.evidence}\`
- Coverage: \`${summary.reportFiles.coverage}\`
- Content review: \`${summary.reportFiles.review}\`
- Apply report: \`${summary.reportFiles.apply}\`
`;
}

function writeSummary(summary: BatchCompletionSummary): void {
  mkdirSync(SUMMARY_DIR, { recursive: true });
  const jsonPath = path.resolve(SUMMARY_DIR, `${summary.group}.json`);
  const mdPath = path.resolve(SUMMARY_DIR, `${summary.group}.md`);
  summary.reportFiles.summaryJson = rel(jsonPath);
  summary.reportFiles.summaryMarkdown = rel(mdPath);
  writeFileSync(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  writeFileSync(mdPath, renderSummaryMarkdown(summary), "utf8");
}

function buildSummary(
  result: BatchEvidenceBuildResult,
  checkedAt: string,
  writeRequested: boolean,
  fullVerifyRequested: boolean,
  commandsRun: CommandResult[],
): BatchCompletionSummary {
  const coverage = buildAppraiserCoverageReport(checkedAt, { group: result.batch.group });
  const coveragePaths = writeAppraiserCoverageReport(coverage);
  const blockingRecords = getBatchCompletionBlockingRecords(coverage.records);
  return {
    generatedAt: new Date().toISOString(),
    checkedAt,
    group: result.batch.group,
    writeRequested,
    fullVerifyRequested,
    completionReady: blockingRecords.length === 0,
    proposedEditCount: result.evidenceFile.proposedEdits.length,
    sourceCount: result.evidenceFile.sources.length,
    appraisedSlugs: result.appraisedSlugs,
    alreadyCurrentSlugs: result.alreadyCurrentSlugs,
    editedSlugs: result.editedSlugs,
    sourceGapScaffoldedSlugs: result.sourceGapScaffoldedSlugs,
    blockingRecords: blockingRecords.map((record) => ({
      slug: record.slug,
      status: record.status,
      blocker: record.blocker,
      nextRequiredSources: record.nextRequiredSources,
    })),
    commandsRun,
    reportFiles: {
      evidence: "reports/source-review-evidence.json",
      coverage: rel(coveragePaths.json),
      review: "reports/full-drug-content-review.json",
      apply: "reports/source-review-apply.json",
      summaryJson: "",
      summaryMarkdown: "",
    },
  };
}

async function runCli(): Promise<void> {
  const group = argValue("--group", "");
  if (!group) throw new Error("Missing required --group <group>.");
  const checkedAt = argValue("--checked-at", new Date().toISOString().slice(0, 10));
  const writeRequested = hasFlag("--write");
  const fullVerifyRequested = hasFlag("--full");
  const commandsRun: CommandResult[] = [];

  const result = buildEvidenceForBatch(group, checkedAt, { mode: "appraise" });
  writeBatchEvidenceArtifacts(result, checkedAt);

  await run("source-backed content review", path.resolve(SCRIPTS_DIR, "src/source-backed-content-review.ts"), [], commandsRun);
  await run("source-backed proposed edit dry-run", path.resolve(SCRIPTS_DIR, "src/source-review-apply-proposed.ts"), [], commandsRun);

  if (writeRequested) {
    await run("source-backed proposed edit write", path.resolve(SCRIPTS_DIR, "src/source-review-apply-proposed.ts"), ["--write"], commandsRun);
    await runNode("edited-drug content verification", path.resolve(ROOT, "scripts/run-local-checks.mjs"), ["content-edited"], commandsRun);
    if (fullVerifyRequested) {
      await runNode("full content verification", path.resolve(ROOT, "scripts/run-local-checks.mjs"), ["content-full"], commandsRun);
    }
  }

  const summary = buildSummary(result, checkedAt, writeRequested, fullVerifyRequested, commandsRun);
  writeSummary(summary);

  console.log(
    `\nBatch completion summary written.\n` +
      `  Group          : ${summary.group}\n` +
      `  Completion ready: ${summary.completionReady ? "yes" : "no"}\n` +
      `  Appraised      : ${summary.appraisedSlugs.length}\n` +
      `  Source scaffolds: ${summary.sourceGapScaffoldedSlugs.length}\n` +
      `  Proposed edits : ${summary.proposedEditCount}\n` +
      `  Blocking records: ${summary.blockingRecords.length}\n` +
      `  Summary        : reports/batch-completion/${summary.group}.md\n` +
      `  Write mode     : ${writeRequested ? "applied through guarded path" : "dry-run only; rerun with --write to apply"}`,
  );

  if (!summary.completionReady) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
