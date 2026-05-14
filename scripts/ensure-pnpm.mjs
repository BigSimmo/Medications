import { rm } from "node:fs/promises";

const userAgent = process.env.npm_config_user_agent || "";
const execPath = process.env.npm_execpath || "";
const npmCommand = process.env.npm_command || "";

const isPnpm = userAgent.includes("pnpm") || execPath.includes("pnpm");
const isNpmCi = userAgent.includes("npm/") && npmCommand === "ci";

if (!isPnpm && !isNpmCi) {
  console.error("Use pnpm install for local work, or npm ci for CI/preflight compatibility.");
  process.exit(1);
}

await rm("yarn.lock", { force: true });
