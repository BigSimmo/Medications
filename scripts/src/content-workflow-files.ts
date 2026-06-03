import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const DEFAULT_SNAPSHOT_PATH = path.resolve(ROOT, "scripts/src/drugs-snapshot.json");
export const DEFAULT_EVIDENCE_PATH = path.resolve(ROOT, "reports/source-review-evidence.json");

export function resolveFromRoot(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.resolve(ROOT, filePath);
}

export function readJsonFile<T>(filePath: string): T {
  return JSON.parse(readFileSync(resolveFromRoot(filePath), "utf8")) as T;
}

export function readSnapshotFile<T>(snapshotPath = DEFAULT_SNAPSHOT_PATH): T {
  return readJsonFile<T>(snapshotPath);
}

export function readOptionalEvidenceFile<T>(evidencePath = DEFAULT_EVIDENCE_PATH): T | null {
  const resolved = resolveFromRoot(evidencePath);
  return existsSync(resolved) ? readJsonFile<T>(resolved) : null;
}
