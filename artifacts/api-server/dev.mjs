import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require("../../scripts/local-dev-config.cjs");
const localApiPort = String(LOCAL_DEV_CONFIG.apiPort ?? 8080);
const rootEnvPath = resolve(import.meta.dirname, "../../.env");

function loadMissingLocalEnv(filePath) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    if (/^\s*(#|$)/.test(line)) continue;
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const [, name, rawValue] = match;
    if (process.env[name]) continue;
    process.env[name] = rawValue.trim().replace(/^(['"])(.*)\1$/, "$2");
  }
}

loadMissingLocalEnv(rootEnvPath);

const developmentEnv = Object.fromEntries(Object.entries({
  NODE_ENV: "development",
  PORT: process.env.PORT || localApiPort,
  DATABASE_URL: process.env.DATABASE_URL,
  ADMIN_API_KEY: process.env.ADMIN_API_KEY,
  TRUST_PROXY: process.env.TRUST_PROXY,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
}).filter(([, value]) => value !== undefined));

function run(command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    env: { ...process.env, ...extraEnv },
    cwd: import.meta.dirname,
    shell: false,
    windowsHide: true,
    stdio: "inherit",
  });

  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited with ${code}`));
    });
  });
}

await run(process.execPath, ["./build.mjs"], developmentEnv);
await run(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
  ...developmentEnv,
});
