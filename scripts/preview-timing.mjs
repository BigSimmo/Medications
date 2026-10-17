import { spawnSync } from "node:child_process";
import path from "node:path";
import { root } from "./portable-workflow.mjs";
const start = performance.now();
const result = spawnSync(
  process.execPath,
  [path.join(root, "scripts/preview-route.mjs"), "guard"],
  { stdio: "inherit", timeout: 5000 },
);
if (result.error || result.status !== 0 || performance.now() - start > 5000)
  process.exitCode = 1;
else console.log("Preview guard completed within 5000 ms.");
