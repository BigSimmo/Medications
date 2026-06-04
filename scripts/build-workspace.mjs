import { spawnSync } from "node:child_process";

const isWindows = process.platform === "win32";
const pnpm = isWindows ? "pnpm.cmd" : "pnpm";

function run(args) {
  const command = isWindows ? process.env.ComSpec ?? "cmd.exe" : pnpm;
  const commandArgs = isWindows ? ["/d", "/c", pnpm, ...args] : args;
  const result = spawnSync(command, commandArgs, {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
    shell: false,
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if ((result.status ?? 0) !== 0) process.exit(result.status ?? 1);
}

if (process.env.LOCAL_CHECK_TYPECHECK_DONE === "1") {
  console.log("[build] Skipping workspace typecheck because LOCAL_CHECK_TYPECHECK_DONE=1.");
} else {
  run(["run", "typecheck"]);
}

run(["run", "build:compile"]);
