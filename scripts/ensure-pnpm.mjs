import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const userAgent = process.env.npm_config_user_agent || "";
const execPath = process.env.npm_execpath || "";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const yarnLock = path.join(root, "yarn.lock");

const isPnpm = userAgent.includes("pnpm") || execPath.includes("pnpm");

if (existsSync(yarnLock)) {
  console.error("Unexpected yarn.lock found. This repo is maintained with pnpm (pnpm-lock.yaml is the only lockfile).");
  console.error("Review the lockfile intentionally before removing or changing it.");
  process.exit(1);
}

if (!isPnpm) {
  console.error("Use pnpm install (pnpm install --frozen-lockfile in CI); npm and npm ci are not supported.");
  process.exit(1);
}
