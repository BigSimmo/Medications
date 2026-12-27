import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Never let the caller's Git environment or config reach the fixture repositories.
for (const name of Object.keys(process.env)) if (name.startsWith("GIT_")) delete process.env[name];
process.env.GIT_CONFIG_GLOBAL = process.platform === "win32" ? "NUL" : "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";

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

test("drift check sees staged, unstaged and committed OpenAPI changes from the nested workspace", t => {
  const root = mkdtempSync(join(tmpdir(), "contract-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "lib", "api-spec");
  mkdirSync(cwd, { recursive: true });
  const contract = join(cwd, "openapi.yaml");
  const script = join(cwd, "codegen.mjs");
  copyFileSync(new URL("../lib/api-spec/codegen.mjs", import.meta.url), script);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const commit = () => git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  git("init", "-q", root);
  writeFileSync(contract, "openapi: 3.0.0\n");
  git("add", "openapi.yaml");
  commit();
  const base = git("rev-parse", "HEAD");
  const check = (...args) => spawnSync(process.execPath, [script, "--check-only", "--base", base, ...args], { cwd }).status;
  assert.equal(check(), 0);
  assert.equal(check("--base", "missing"), 0);
  assert.equal(check("--base", "missing", "--strict-missing-refs"), 1);
  writeFileSync(contract, "openapi: 3.1.0\n");
  assert.equal(check(), 1);
  git("add", "openapi.yaml");
  assert.equal(check(), 1);
  commit();
  assert.equal(check(), 1);
  assert.equal(check("--base", "HEAD"), 0);
});
