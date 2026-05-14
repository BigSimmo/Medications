/**
 * Apply one reviewed intake candidate to the API.
 *
 * Dry-run is the default. Add --apply to write to the app.
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run intake:apply -- --file candidate.json --dry-run
 *   pnpm --filter @workspace/scripts run intake:apply -- --file candidate.json --apply --api-url https://your-app.up.railway.app --api-key <key>
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateIntakeCandidate } from "./intake-candidate.js";

const ROOT = resolve(import.meta.dirname, "../..");

interface CliOpts {
  file: string | null;
  apiUrl: string;
  apiKey: string;
  apply: boolean;
}

function parseArgs(argv: string[]): CliOpts {
  const opts: CliOpts = {
    file: null,
    apiUrl: process.env.API_BASE_URL ?? "",
    apiKey: process.env.ADMIN_API_KEY ?? "",
    apply: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--file") opts.file = argv[++i];
    else if (arg === "--api-url") opts.apiUrl = argv[++i];
    else if (arg === "--api-key") opts.apiKey = argv[++i];
    else if (arg === "--apply") opts.apply = true;
    else if (arg === "--dry-run") opts.apply = false;
  }

  return opts;
}

async function apiJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`HTTP ${response.status} from ${url}: ${text.slice(0, 500)}`);
  }
  return (await response.json()) as T;
}

async function fetchTargetId(apiUrl: string, slug: string): Promise<number> {
  const drug = await apiJson<{ id: number }>(`${apiUrl}/api/drugs/${encodeURIComponent(slug)}`, {
    method: "GET",
  });
  if (!Number.isInteger(drug.id)) throw new Error(`Target slug "${slug}" did not return a numeric id.`);
  return drug.id;
}

async function assertApiIdentity(apiUrl: string): Promise<void> {
  const health = await apiJson<{ status?: string; projectId?: string; serviceName?: string }>(`${apiUrl}/api/healthz`, {
    method: "GET",
  });
  if (health.status !== "ok" || health.projectId !== "medication-app-clean") {
    throw new Error(
      `Refusing to write to ${apiUrl}: /api/healthz did not identify medication-app-clean. ` +
        `Check --api-url and make sure the intended Clinical Drug Guide API is running.`,
    );
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.file) {
    console.error("Usage: intake:apply -- --file <candidate.json> [--apply] [--api-url <url>] [--api-key <key>]");
    process.exit(2);
  }

  let filePath = resolve(opts.file);
  try {
    readFileSync(filePath, "utf8");
  } catch {
    filePath = resolve(ROOT, opts.file);
  }

  const raw = JSON.parse(readFileSync(filePath, "utf8"));
  const result = validateIntakeCandidate(raw);

  for (const finding of result.findings) {
    console.log(`[${finding.level}] ${finding.field}: ${finding.msg}`);
  }

  if (!result.candidate || !result.canApply) {
    console.error("Candidate is not eligible to apply. Fix the failures above first.");
    process.exit(1);
  }

  const candidate = result.candidate;
  const payload = candidate.payload;
  const apiUrl = opts.apiUrl.trim().replace(/\/+$/, "");

  if (!opts.apply) {
    console.log(
      `Dry run passed: ${candidate.target.mode} candidate "${(payload as { name?: string }).name ?? candidate.source.title}" is ready.`,
    );
    console.log("Add --apply and provide ADMIN_API_KEY to write it to the app.");
    return;
  }

  if (!opts.apiKey) {
    console.error("--api-key or ADMIN_API_KEY is required when --apply is used.");
    process.exit(2);
  }
  if (!apiUrl) {
    console.error("--api-url or API_BASE_URL is required when --apply is used. Refusing to default to localhost.");
    process.exit(2);
  }

  await assertApiIdentity(apiUrl);

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${opts.apiKey}`,
  };

  if (candidate.target.mode === "create") {
    const created = await apiJson<{ id: number; slug: string; name: string }>(`${apiUrl}/api/drugs`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    console.log(`Applied create: ${created.name} (id ${created.id}, slug ${created.slug})`);
    return;
  }

  const id = candidate.target.id ?? (await fetchTargetId(apiUrl, candidate.target.slug!));
  const updated = await apiJson<{ id: number; slug: string; name: string }>(`${apiUrl}/api/drugs/${id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  console.log(`Applied update: ${updated.name} (id ${updated.id}, slug ${updated.slug})`);
}

main().catch((err) => {
  console.error(`ERROR: ${(err as Error).message}`);
  process.exit(1);
});
