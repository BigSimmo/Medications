import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const userAgent = process.env.npm_config_user_agent || "";
const execPath = process.env.npm_execpath || "";
const npmCommand = process.env.npm_command || "";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const yarnLock = path.join(root, "yarn.lock");

const isPnpm = userAgent.includes("pnpm") || execPath.includes("pnpm");
const isNpmCi = userAgent.includes("npm/") && npmCommand === "ci";

if (existsSync(yarnLock)) {
  console.error("Unexpected yarn.lock found. This repo is maintained with pnpm locally and npm ci only for CI compatibility.");
  console.error("Review the lockfile intentionally before removing or changing it.");
  process.exit(1);
}

if (!isPnpm && !isNpmCi) {
  console.error("Use pnpm install for local work, or npm ci for CI/preflight compatibility.");
  process.exit(1);
}
