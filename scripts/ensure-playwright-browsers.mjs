import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isWindows = process.platform === "win32";
const binaryName = isWindows ? "playwright.CMD" : "playwright";
const candidates = [
  path.join(ROOT, "node_modules", ".bin", binaryName),
  path.join(ROOT, "artifacts", "api-server", "node_modules", ".bin", binaryName),
];
const playwrightBin = candidates.find((candidate) => existsSync(candidate));
const forceInstall = process.argv.includes("--force") || process.env.PLAYWRIGHT_FORCE_INSTALL === "1";

if (!playwrightBin) {
  console.error("Playwright is not installed. Run npm ci or pnpm install before running browser checks.");
  process.exit(1);
}

if (!forceInstall) {
  try {
    const { chromium } = await import("playwright");
    const executablePath = chromium.executablePath();
    if (executablePath && existsSync(executablePath)) {
      console.log(`[playwright] Chromium already installed at ${executablePath}`);
      process.exit(0);
    }
  } catch {
    // Fall through to the CLI install path when the package cannot be imported.
  }
}

const command = isWindows ? process.env.ComSpec || "cmd.exe" : playwrightBin;
const installArgs = process.env.GITHUB_ACTIONS === "true" && process.platform === "linux"
  ? ["install", "--with-deps", "chromium"]
  : ["install", "chromium"];
const args = isWindows ? ["/d", "/c", playwrightBin, ...installArgs] : installArgs;
const result = spawnSync(command, args, {
  cwd: ROOT,
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 0);
