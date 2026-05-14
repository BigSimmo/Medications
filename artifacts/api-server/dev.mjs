import { spawn } from "node:child_process";

function run(command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    env: { ...process.env, ...extraEnv },
    shell: process.platform === "win32",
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

await run(process.execPath, ["./build.mjs"], { NODE_ENV: "development" });
await run(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
  NODE_ENV: "development",
});
