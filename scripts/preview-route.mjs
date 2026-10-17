// Keep the exact-root Windows workstation guard; isolated clones use the portable route.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { assertCheckout, workflow, root } from "./portable-workflow.mjs";
const command = process.argv[2];
const args = process.argv.slice(3);
try {
  if (process.platform !== "win32") {
    if (command === "preflight") {
      assertCheckout();
      const check = spawnSync(
        process.execPath,
        [path.join(root, "scripts", "check-cross-project-refs.cjs")],
        { cwd: process.cwd(), stdio: "inherit", shell: false },
      );
      if (check.error || check.status !== 0)
        throw new Error("Cross-project reference check failed.");
    } else await workflow(command, args);
  } else {
    if (command === "preflight") {
      for (const name of [
        "assert-project-identity.cjs",
        "check-dev-server-ownership.cjs",
        "check-cross-project-refs.cjs",
      ]) {
        const check = spawnSync(
          process.execPath,
          [path.join(root, "scripts", name)],
          { cwd: process.cwd(), stdio: "inherit", shell: false },
        );
        if (check.error || check.status !== 0)
          throw new Error(
            "Windows predev identity/ownership/reference check failed.",
          );
      }
    }
    const scripts = {
      run: "run-app-link.ps1",
      guard: "show-app-link.ps1",
      preflight: "assert-project-boundary.ps1",
    };
    if (!scripts[command])
      throw new Error("Unknown workstation preview command.");
    const result = spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(root, "scripts", scripts[command]),
        ...args,
      ],
      { cwd: process.cwd(), stdio: "inherit", shell: false },
    );
    if (result.error || result.status !== 0)
      throw new Error("Windows workstation guard failed.");
  }
} catch (error) {
  console.error("[preview-route] " + error.message);
  process.exitCode = 1;
}
