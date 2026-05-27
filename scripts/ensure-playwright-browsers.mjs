import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_DIR = path.join(ROOT, "artifacts", "api-server");
const isWindows = process.platform === "win32";
const binaryName = isWindows ? "playwright.CMD" : "playwright";
const candidates = [
  path.join(API_DIR, "node_modules", ".bin", binaryName),
  path.join(ROOT, "node_modules", ".bin", binaryName),
];
const playwrightBin = candidates.find((candidate) => existsSync(candidate));
const forceInstall = process.argv.includes("--force") || process.env.PLAYWRIGHT_FORCE_INSTALL === "1";
const allowNetworkFailure = process.env.PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE === "1";

if (!playwrightBin) {
  console.error("Playwright is not installed. Run npm ci or pnpm install before running browser checks.");
  process.exit(1);
}

function loadChromium() {
  const bases = [API_DIR, ROOT];
  for (const base of bases) {
    try {
      const requireFromPackage = createRequire(path.join(base, "package.json"));
      const playwrightTest = requireFromPackage("@playwright/test");
      if (playwrightTest?.chromium) return playwrightTest.chromium;
    } catch {
      // Try the next package boundary.
    }
  }

  for (const base of bases) {
    try {
      const requireFromPackage = createRequire(path.join(base, "package.json"));
      const playwright = requireFromPackage("playwright");
      if (playwright?.chromium) return playwright.chromium;
    } catch {
      // Try the next package boundary.
    }
  }

  return null;
}

if (!forceInstall) {
  const chromium = loadChromium();
  if (chromium) {
    const executablePath = chromium.executablePath();
    if (executablePath && existsSync(executablePath)) {
      console.log(`[playwright] Chromium already installed at ${executablePath}`);
      process.exit(0);
    }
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

if ((result.status ?? 0) !== 0 && allowNetworkFailure) {
  console.warn("[playwright] Browser install failed, but PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE=1 is set. Continuing without browser installation.");
  process.exit(0);
}

process.exit(result.status ?? 0);
