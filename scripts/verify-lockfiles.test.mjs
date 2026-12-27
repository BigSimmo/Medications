import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("direct dependencies must match the importer in both directions", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "lock-check-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./verify-lockfiles.mjs", import.meta.url));
  writeFileSync(join(cwd, "pnpm-lock.yaml"), "importers:\n  .:\n    dependencies:\n      '@demo/item':\n        specifier: ^1\n        version: 1.0.1\n");
  const run = (dependencies) => {
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ dependencies }));
    return spawnSync(process.execPath, [script], { cwd, encoding: "utf8" });
  };
  assert.equal(run({ "@demo/item": "^1" }).status, 0);
  assert.equal(run({ "@demo/item": "^2" }).status, 1);
  const stale = run({});
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /unexpected @demo\/item/);
});
