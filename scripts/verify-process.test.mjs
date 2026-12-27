import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("only clean verified pushed commits pass the local guard", {skip: process.platform === "win32"}, t => {
  const cwd = mkdtempSync(join(tmpdir(), "verification-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "scripts"));
  for (const name of ["verify-ci.mjs", "verify-ci-config.cjs", "git-pre-push-guard.cjs"]) {
    copyFileSync(new URL(name, import.meta.url), join(cwd, "scripts", name));
  }
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "test");
  git("add", "scripts");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  const head = git("rev-parse", "HEAD");
  const env = { ...process.env, PATH: cwd + ":" + process.env.PATH };
  const run = (name, oid = head) => spawnSync(process.execPath, ["scripts/" + name], {
    cwd, env, input: "refs/heads/test " + oid + " refs/heads/test " + "0".repeat(40) + "\n"
  }).status;
  const npm = command => writeFileSync(join(cwd, "npm"), "#!/bin/sh\n" + command + "\n", {mode: 0o755});
  npm("kill -TERM $$");
  assert.equal(run("verify-ci.mjs"), 1);
  assert.equal(existsSync(join(cwd, ".local/verify-ci-stamp.json")), false);
  npm("exit 0");
  assert.equal(run("git-pre-push-guard.cjs"), 1);
  assert.equal(run("verify-ci.mjs"), 0);
  assert.equal(run("git-pre-push-guard.cjs"), 0);
  assert.equal(run("git-pre-push-guard.cjs", "a".repeat(40)), 1);
  writeFileSync(join(cwd, "scripts/verify-ci.mjs"), "// changed");
  assert.equal(run("git-pre-push-guard.cjs"), 1);
});
