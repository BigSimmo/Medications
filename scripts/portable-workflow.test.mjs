import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  assertCheckout,
  canonicalRemote,
  config,
  identityReply,
  isWithin,
  previewIdentity,
  requestJson,
  root,
  rootId,
  validateReply,
} from "./portable-workflow.mjs";

// All writes use disposable synthetic fixtures. No app, install, real home or provider starts.
function fixture(t, cleanup = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "repo-workflow-"));
  if (cleanup) t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet", dir]);
  execFileSync("git", [
    "-C",
    dir,
    "remote",
    "add",
    "origin",
    "https://github.com/" + config.repository + ".git",
  ]);
  // A synthetic detached object ID is sufficient for rev-parse; no staging/committing.
  fs.writeFileSync(path.join(dir, ".git", "HEAD"), "1".repeat(40) + "\n");
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: config.packageName, packageManager: "pnpm@11.1.1" }),
  );
  fs.writeFileSync(
    path.join(dir, "pnpm-lock.yaml"),
    "lockfileVersion: '9.0'\n",
  );
  if (config.identityFile)
    fs.writeFileSync(
      path.join(dir, config.identityFile),
      JSON.stringify({
        projectId: config.projectId,
        packageName: config.packageName,
        localIdentity: { expectedDrugCount: 3 },
        devServer: {
          host: "127.0.0.1",
          port: config.port,
          url: config.url,
          strictPort: true,
        },
      }),
    );
  return dir;
}

test("exact approved origin parsing rejects substring and credential tricks", () => {
  for (const url of [
    "https://github.com/BigSimmo/Yarn.git",
    "git@github.com:BigSimmo/Yarn.git",
    "ssh://git@github.com/BigSimmo/Yarn.git",
  ])
    assert.equal(canonicalRemote(url), "bigsimmo/yarn");
  for (const url of [
    "https://evil.example/BigSimmo/Yarn",
    "https://github.com.evil/BigSimmo/Yarn",
    "https://github.com/BigSimmo/Yarn-extra",
    "https://token@github.com/BigSimmo/Yarn",
  ])
    assert.notEqual(canonicalRemote(url), "bigsimmo/yarn");
});

test("real checkout identity permits a renamed Cloud clone and detached revision", (t) => {
  const dir = fixture(t);
  const result = assertCheckout({ repo: dir, cwd: dir });
  assert.equal(result.root, fs.realpathSync(dir));
  assert.equal(result.revision, "1".repeat(40));
  assert.equal(result.branch, "(detached)");
  fs.mkdirSync(path.join(dir, "nested"));
  assert.doesNotThrow(() =>
    assertCheckout({ repo: dir, cwd: path.join(dir, "nested") }),
  );
});

test("checkout rejects wrong remote, package, manager, lockfile and cwd", (t) => {
  const dir = fixture(t);
  assert.throws(
    () => assertCheckout({ repo: dir, cwd: path.dirname(dir) }),
    /inside this repository/,
  );
  execFileSync("git", [
    "-C",
    dir,
    "remote",
    "set-url",
    "origin",
    "https://github.com/" + config.repository + "-impostor.git",
  ]);
  assert.throws(
    () => assertCheckout({ repo: dir, cwd: dir }),
    /approved repository/,
  );
  execFileSync("git", [
    "-C",
    dir,
    "remote",
    "set-url",
    "origin",
    "https://github.com/" + config.repository + ".git",
  ]);
  for (const pkg of [
    { name: "foreign", packageManager: "pnpm@11.1.1" },
    { name: config.packageName, packageManager: "npm@11.1.1" },
  ]) {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
    assert.throws(() => assertCheckout({ repo: dir, cwd: dir }), /Package/);
  }
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: config.packageName, packageManager: "pnpm@11.1.1" }),
  );
  fs.unlinkSync(path.join(dir, "pnpm-lock.yaml"));
  assert.throws(() => assertCheckout({ repo: dir, cwd: dir }), /Package/);
});

test("nested foreign Git repository cannot supply working-directory identity", (t) => {
  const dir = fixture(t);
  const nested = path.join(dir, "foreign");
  fs.mkdirSync(nested);
  execFileSync("git", ["init", "--quiet", nested]);
  assert.throws(
    () => assertCheckout({ repo: dir, cwd: nested }),
    /same checkout/,
  );
});

test("path boundary distinguishes sibling prefixes", () => {
  assert.equal(isWithin(path.join(root, "scripts"), root), true);
  assert.equal(isWithin(root + "-foreign", root), false);
});

test("challenge binds token, PID, exact checkout, project and strict port; replay fails", () => {
  const challenge = randomBytes(32).toString("hex");
  const state = {
    token: randomBytes(32).toString("hex"),
    projectId: config.projectId,
    rootId,
    pid: process.pid,
    port: config.port,
  };
  const reply = identityReply(challenge, state.token);
  assert.doesNotThrow(() => validateReply(reply, state, challenge));
  for (const changed of [
    { pid: process.pid + 1 },
    { rootId: "foreign" },
    { projectId: "foreign" },
    { port: config.port + 1 },
    { proof: "a".repeat(64) },
  ])
    assert.throws(() =>
      validateReply({ ...reply, ...changed }, state, challenge),
    );
  assert.throws(() =>
    validateReply(reply, state, randomBytes(32).toString("hex")),
  );
  assert.throws(
    () => validateReply(reply, { ...state, token: "b".repeat(64) }, challenge),
    /prove ownership/,
  );
});

test("synthetic HTTP responder rejects missing token/challenge and authenticates ownership", async (t) => {
  const old = process.env.REPO_PREVIEW_TOKEN;
  const token = randomBytes(32).toString("hex");
  process.env.REPO_PREVIEW_TOKEN = token;
  t.after(() => {
    if (old === undefined) delete process.env.REPO_PREVIEW_TOKEN;
    else process.env.REPO_PREVIEW_TOKEN = old;
  });
  const server = http.createServer((req, res) => {
    if (!previewIdentity(req, res)) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/__portable-preview.json`;
  await assert.rejects(requestJson(url), /403/);
  const challenge = randomBytes(32).toString("hex");
  const reply = await requestJson(url + "?challenge=" + challenge);
  assert.doesNotThrow(() =>
    validateReply(
      reply,
      {
        token,
        projectId: config.projectId,
        rootId,
        pid: process.pid,
        port: config.port,
      },
      challenge,
    ),
  );
  delete process.env.REPO_PREVIEW_TOKEN;
  await assert.rejects(requestJson(url + "?challenge=" + challenge), /403/);
});

test("guard without managed state fails without emitting an app URL", () => {
  // Test in this fresh checkout only: do not reuse a user's existing managed preview.
  if (fs.existsSync(path.join(root, ".local/portable-preview.json"))) return;
  const result = spawnSync(
    process.execPath,
    ["scripts/portable-workflow.mjs", "guard"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /https?:\/\//);
  assert.match(result.stderr, /No managed preview state/);
});

test("advertised workflows remain repository-owned and native adapters point to AGENTS", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  for (const [name, command] of Object.entries(pkg.scripts))
    if (
      name.startsWith("workflow:") ||
      ["app:guard", "app:guard:timing", "audit:local-apps"].includes(name)
    )
      assert.doesNotMatch(command, /\.\.\/[.]local-dev/);
  for (const file of ["CLAUDE.md", "GEMINI.md"])
    assert.match(fs.readFileSync(path.join(root, file), "utf8"), /AGENTS\.md/);
});

async function syntheticPreview(t, port) {
  const dir = fixture(t, false);
  fs.mkdirSync(path.join(dir, "scripts"));
  const synthetic = {
    ...config,
    projectId: "synthetic-preview",
    port,
    url: `http://127.0.0.1:${port}/`,
    server: ["scripts/synthetic-server.mjs"],
  };
  if (config.identityFile)
    fs.writeFileSync(
      path.join(dir, config.identityFile),
      JSON.stringify({
        projectId: synthetic.projectId,
        packageName: synthetic.packageName,
        localIdentity: { expectedDrugCount: 3 },
        devServer: {
          host: "127.0.0.1",
          port,
          url: synthetic.url,
          strictPort: true,
        },
      }),
    );
  const source = fs
    .readFileSync(path.join(root, "scripts/portable-workflow.mjs"), "utf8")
    .replace(
      "export const rootId =",
      "Object.assign(config, " +
        JSON.stringify(synthetic) +
        ");\nexport const rootId =",
    );
  fs.writeFileSync(path.join(dir, "scripts/portable-workflow.mjs"), source);
  fs.writeFileSync(
    path.join(dir, "scripts/synthetic-server.mjs"),
    `import http from 'node:http';
import { config, previewIdentity } from './portable-workflow.mjs';
const server = http.createServer((req, res) => { if (!previewIdentity(req, res)) { res.writeHead(404); res.end(); } });
server.listen(config.port, '127.0.0.1');
process.on('SIGTERM', () => server.close(() => process.exit(0)));
`,
  );
  t.after(async () => {
    const file = path.join(dir, ".local/portable-preview.json");
    try {
      if (fs.existsSync(file)) {
        const state = JSON.parse(fs.readFileSync(file, "utf8"));
        const challenge = randomBytes(32).toString("hex");
        try {
          validateReply(
            await requestJson(
              synthetic.url + "__portable-preview.json?challenge=" + challenge,
            ),
            state,
            challenge,
          );
          process.kill(state.pid, "SIGTERM"); // Only the authenticated synthetic child from this fixture.
          await new Promise((resolve) => setTimeout(resolve, 100));
        } catch {
          /* A dead/conflicting process is never stopped. */
        }
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  return {
    dir,
    synthetic,
    command: (name, extraEnv = {}) =>
      spawnSync(process.execPath, ["scripts/portable-workflow.mjs", name], {
        cwd: dir,
        encoding: "utf8",
        timeout: 20_000,
        env: { ...process.env, ...extraEnv },
      }),
  };
}

test("synthetic managed child starts, authenticates, reuses, and guards without application launch", async (t) => {
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const f = await syntheticPreview(t, port);
  const free = f.command("owner");
  assert.equal(free.status, 0, free.stderr);
  assert.match(free.stdout, /free at check time/);
  const started = f.command("run");
  assert.equal(started.status, 0, started.stderr);
  assert.match(started.stdout, /Verified managed preview:/);
  const first = JSON.parse(
    fs.readFileSync(path.join(f.dir, ".local/portable-preview.json"), "utf8"),
  );
  const reused = f.command("run");
  assert.equal(reused.status, 0, reused.stderr);
  const second = JSON.parse(
    fs.readFileSync(path.join(f.dir, ".local/portable-preview.json"), "utf8"),
  );
  assert.equal(first.pid, second.pid);
  assert.equal(first.token, second.token);
  assert.equal(f.command("guard").status, 0);
  const owner = f.command("owner");
  assert.equal(owner.status, 0, owner.stderr);
  assert.match(owner.stdout, /managed listener verified/);
});

test("a foreign occupied port survives failed synthetic startup and yields no link", async (t) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"foreign":true}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const f = await syntheticPreview(t, port);
  // Keep the test's foreign responder responsive while a separate CLI probes it.
  const result = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["scripts/portable-workflow.mjs", "run"],
      { cwd: f.dir, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("exit", (status) => resolve({ status, stdout, stderr }));
  });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /https?:\/\//);
  assert.equal((await requestJson(f.synthetic.url)).foreign, true);
  assert.equal(
    fs.existsSync(path.join(f.dir, ".local/portable-preview.json")),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(f.dir, ".local/portable-preview-start.lock")),
    false,
  );
});

test("startup refuses linked state directories before writing outside the synthetic checkout", async (t) => {
  const f = await syntheticPreview(t, config.port);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "preview-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(
    outside,
    path.join(f.dir, ".local"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const result = f.command("run");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Refusing linked/);
  assert.deepEqual(fs.readdirSync(outside), []);
  // Remove before fixture cleanup, which must not mistake this for managed state.
  fs.unlinkSync(path.join(f.dir, ".local"));
});

test("verification refuses missing dependencies before invoking any package-manager shim", async (t) => {
  const f = await syntheticPreview(t, config.port);
  const result = f.command("verify");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Dependencies are not installed/);
  assert.equal(
    fs.existsSync(path.join(f.dir, ".local/portable-pnpm-bin")),
    false,
  );
});

test("portable route leaves exact-root Windows boundary and original PowerShell guards intact", () => {
  const boundary = JSON.parse(
    fs.readFileSync(path.join(root, ".project-boundary.json"), "utf8"),
  );
  assert.equal(boundary.rootPolicy, "exact");
  assert.equal(boundary.expectedRoot, String.raw`C:\Dev\Apps\Medications`);
  assert.match(
    fs.readFileSync(path.join(root, "scripts/preview-route.mjs"), "utf8"),
    /process.platform !== "win32"/,
  );
  assert.match(
    fs.readFileSync(
      path.join(root, "scripts/assert-project-boundary.ps1"),
      "utf8",
    ),
    /ScriptRoot -ne \$ExpectedRoot/,
  );
  assert.match(
    fs.readFileSync(path.join(root, "scripts/start-project-dev.ps1"), "utf8"),
    /Get-NetTCPConnection/,
  );
});

test("dangling preview log link cannot create a file outside the synthetic checkout", async (t) => {
  const f = await syntheticPreview(t, config.port);
  const outside = fs.mkdtempSync(
    path.join(os.tmpdir(), "preview-dangling-log-"),
  );
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(f.dir, ".local"));
  const target = path.join(outside, "must-not-create.log");
  fs.symlinkSync(target, path.join(f.dir, ".local/portable-preview.log"));
  const result = f.command("run");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Refusing linked\/non-file preview log/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(
    fs.existsSync(path.join(f.dir, ".local/portable-preview-start.lock")),
    false,
  );
});

test("dangling package-manager shim cannot overwrite an outside target", async (t) => {
  const f = await syntheticPreview(t, config.port);
  const outside = fs.mkdtempSync(
    path.join(os.tmpdir(), "preview-dangling-shim-"),
  );
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(f.dir, "node_modules"));
  fs.mkdirSync(path.join(f.dir, "synthetic-pnpm/bin"), { recursive: true });
  fs.writeFileSync(
    path.join(f.dir, "synthetic-pnpm/package.json"),
    JSON.stringify({ name: "pnpm", version: "11.1.1" }),
  );
  const cli = path.join(f.dir, "synthetic-pnpm/bin/pnpm.cjs");
  fs.writeFileSync(
    cli,
    'throw new Error("Synthetic package manager must not execute");',
  );
  const bin = path.join(f.dir, ".local/portable-pnpm-bin");
  fs.mkdirSync(bin, { recursive: true });
  const target = path.join(outside, "must-not-create");
  fs.symlinkSync(
    target,
    path.join(bin, process.platform === "win32" ? "pnpm.cmd" : "pnpm"),
  );
  const result = f.command("verify", { REPO_PNPM_CLI: cli });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Refusing linked\/non-file package-manager shim/);
  assert.equal(fs.existsSync(target), false);
});

test("real pinned pnpm fails closed on stale dependency state without installing", async (t) => {
  const cli =
    process.env.REPO_TEST_PNPM_CLI ||
    process.env.REPO_PNPM_CLI ||
    process.env.npm_execpath ||
    "";
  if (!/[/\\]pnpm\.[cm]?js$/i.test(cli) || !fs.existsSync(cli)) {
    t.skip(
      "Run via pinned pnpm or set REPO_TEST_PNPM_CLI for the real package-manager contract.",
    );
    return;
  }
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(path.dirname(cli), "../package.json"), "utf8"),
  );
  assert.equal(manifest.name, "pnpm");
  assert.equal(manifest.version, "11.1.1");
  const f = await syntheticPreview(t, config.port);
  fs.mkdirSync(path.join(f.dir, "node_modules"));
  fs.writeFileSync(
    path.join(f.dir, "pnpm-workspace.yaml"),
    "packages: []\nverifyDepsBeforeRun: install\n",
  );
  const pkgPath = path.join(f.dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  pkg.dependencies = { "synthetic-must-not-install": "0.0.0" };
  fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  const result = f.command("verify", {
    REPO_PNPM_CLI: path.relative(f.dir, cli),
    pnpm_config_verify_deps_before_run: "install",
    npm_config_offline: "true",
    npm_config_registry: "https://registry.synthetic.invalid",
    XDG_CACHE_HOME: path.join(f.dir, ".cache"),
    XDG_STATE_HOME: path.join(f.dir, ".state"),
    XDG_DATA_HOME: path.join(f.dir, ".data"),
  });
  assert.equal(result.status, 1);
  assert.match(
    result.stdout + result.stderr,
    /ERR_PNPM_VERIFY_DEPS_BEFORE_RUN/,
  );
  assert.deepEqual(fs.readdirSync(path.join(f.dir, "node_modules")), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(pkgPath, "utf8")), pkg);
});

test("outer pinned pnpm applies the production workspace policy before running a stale-dependency script", (t) => {
  const cli =
    process.env.REPO_TEST_PNPM_CLI ||
    process.env.REPO_PNPM_CLI ||
    process.env.npm_execpath ||
    "";
  if (!/[/\\]pnpm\.[cm]?js$/i.test(cli) || !fs.existsSync(cli)) {
    t.skip(
      "Run via pinned pnpm or set REPO_TEST_PNPM_CLI for the outer package-manager contract.",
    );
    return;
  }
  const manager = JSON.parse(
    fs.readFileSync(path.resolve(path.dirname(cli), "../package.json"), "utf8"),
  );
  assert.equal(manager.name, "pnpm");
  assert.equal(manager.version, "11.1.1");
  const workspace = fs.readFileSync(
    path.join(root, "pnpm-workspace.yaml"),
    "utf8",
  );
  const policy = workspace.match(
    /^verifyDepsBeforeRun:[ \t]*error[ \t]*$/m,
  )?.[0];
  assert.ok(
    policy,
    "The production workspace must reject implicit dependency setup.",
  );
  const dir = fixture(t);
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.writeFileSync(
    path.join(dir, "pnpm-workspace.yaml"),
    "packages: []\n" + policy + "\n",
  );
  const pkgPath = path.join(dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  pkg.dependencies = { "synthetic-must-not-install": "0.0.0" };
  pkg.scripts = { "workflow:deps": "node scripts/outer-marker.cjs" };
  fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  fs.writeFileSync(
    path.join(dir, "scripts/outer-marker.cjs"),
    'require("node:fs").writeFileSync("script-ran", "unexpected");',
  );
  const lockPath = path.join(dir, "pnpm-lock.yaml");
  const lockBefore = fs.readFileSync(lockPath, "utf8");
  // Test the checked-in workspace default. The direct Node entry avoids this
  // package-manager boundary when a caller forces a different inherited policy.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        !/^(?:pnpm|npm)_config_verify[-_]deps[-_]before[-_]run$/i.test(name),
    ),
  );
  Object.assign(env, {
    COREPACK_ENABLE_NETWORK: "0",
    npm_config_manage_package_manager_versions: "false",
    npm_config_offline: "true",
    npm_config_registry: "https://registry.synthetic.invalid",
    XDG_CACHE_HOME: path.join(dir, ".cache"),
    XDG_STATE_HOME: path.join(dir, ".state"),
    XDG_DATA_HOME: path.join(dir, ".data"),
  });
  const result = spawnSync(
    process.execPath,
    [path.resolve(cli), "run", "workflow:deps"],
    { cwd: dir, env, encoding: "utf8", timeout: 10_000 },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(
    result.stdout + result.stderr,
    /ERR_PNPM_VERIFY_DEPS_BEFORE_RUN/,
  );
  assert.equal(fs.existsSync(path.join(dir, "script-ran")), false);
  assert.deepEqual(fs.readdirSync(path.join(dir, "node_modules")), []);
  assert.equal(fs.readFileSync(lockPath, "utf8"), lockBefore);
  assert.deepEqual(JSON.parse(fs.readFileSync(pkgPath, "utf8")), pkg);

  // npm ci is Medications' explicit CI install route. It has modules but no
  // pnpm workspace-state cache; apply the actual scoped CI policy to prove
  // typecheck/test scripts run without attempting a second package install.
  const ci = fs.readFileSync(
    path.join(root, ".github/workflows/ci.yml"),
    "utf8",
  );
  const verifyStep = ci.match(
    /- name: Run verify:ci\n([\s\S]*?)(?=\n      - name:|$)/,
  )?.[1];
  assert.ok(verifyStep);
  assert.match(verifyStep, /run: npm run verify:ci/);
  const ciPolicy = verifyStep.match(
    /pnpm_config_verify_deps_before_run:[ \t]*["']?(false)["']?/,
  )?.[1];
  assert.equal(ciPolicy, "false");
  const installed = path.join(dir, "node_modules/synthetic-must-not-install");
  fs.mkdirSync(installed);
  fs.writeFileSync(
    path.join(installed, "package.json"),
    JSON.stringify({
      name: "synthetic-must-not-install",
      version: "0.0.0",
      main: "index.cjs",
    }),
  );
  fs.writeFileSync(
    path.join(installed, "index.cjs"),
    'module.exports = "already-installed";',
  );
  fs.writeFileSync(
    path.join(dir, "scripts/outer-marker.cjs"),
    'const fs=require("node:fs"); const value=require("synthetic-must-not-install"); fs.appendFileSync("script-ran", process.argv[2]+":"+value+"\\n");',
  );
  pkg.scripts = {
    typecheck: "node scripts/outer-marker.cjs typecheck",
    test: "node scripts/outer-marker.cjs test",
  };
  fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  const installedBefore = fs
    .readdirSync(installed)
    .map((file) => [file, fs.readFileSync(path.join(installed, file), "utf8")]);
  for (const script of ["typecheck", "test"]) {
    const checked = spawnSync(
      process.execPath,
      [path.resolve(cli), "run", script],
      {
        cwd: dir,
        env: { ...env, pnpm_config_verify_deps_before_run: ciPolicy },
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.doesNotMatch(
      checked.stdout + checked.stderr,
      /Packages:|Progress:|Installing/,
    );
  }
  assert.equal(
    fs.readFileSync(path.join(dir, "script-ran"), "utf8"),
    "typecheck:already-installed\ntest:already-installed\n",
  );
  assert.deepEqual(fs.readdirSync(path.join(dir, "node_modules")), [
    "synthetic-must-not-install",
  ]);
  assert.deepEqual(
    fs
      .readdirSync(installed)
      .map((file) => [
        file,
        fs.readFileSync(path.join(installed, file), "utf8"),
      ]),
    installedBefore,
  );
  assert.equal(
    fs.existsSync(path.join(dir, "node_modules/.pnpm-workspace-state-v1.json")),
    false,
  );
  assert.equal(fs.readFileSync(lockPath, "utf8"), lockBefore);
  assert.deepEqual(JSON.parse(fs.readFileSync(pkgPath, "utf8")), pkg);
});

test("preview JSON requests enforce a wall-clock limit despite trickled response activity", async (t) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write('{"pending":');
    const timer = setInterval(() => res.write(" "), 5);
    res.on("close", () => clearInterval(timer));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await assert.rejects(
    requestJson(`http://127.0.0.1:${server.address().port}/`, 50),
    /total time limit/,
  );
});

test("fixture snapshot cache refreshes same-count edits and refuses invalid replacements", async (t) => {
  const { createJsonSnapshotCache } =
    await import("./fixture-snapshot-cache.mjs");
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "fixture-snapshot-refresh-"),
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "synthetic-snapshot.json");
  fs.writeFileSync(file, JSON.stringify([{ name: "synthetic-old" }]));
  const load = createJsonSnapshotCache(file, (values) =>
    values.map((value) => ({ ...value, transformed: true })),
  );
  const first = load();
  assert.equal(load(), first);
  fs.writeFileSync(file, JSON.stringify([{ name: "synthetic-new" }]));
  assert.deepEqual(load(), [{ name: "synthetic-new", transformed: true }]);
  fs.writeFileSync(file, "not valid JSON");
  assert.throws(load, SyntaxError);
  fs.writeFileSync(file, "[]");
  assert.throws(load, /No fixture drug data/);
});

test("linked worktree accepts repeated approved local origins and rejects conflicts or absence", (t) => {
  const dir = fixture(t);
  // Borrow only existing Git objects read-only. No source checkout, index,
  // staging or commit is created in this disposable synthetic repository.
  const objects = path.resolve(
    root,
    execFileSync("git", ["rev-parse", "--git-path", "objects"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
  );
  fs.mkdirSync(path.join(dir, ".git/objects/info"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".git/objects/info/alternates"),
    objects + "\n",
  );
  fs.writeFileSync(
    path.join(dir, ".git/HEAD"),
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }),
  );
  execFileSync("git", [
    "-C",
    dir,
    "config",
    "extensions.worktreeConfig",
    "true",
  ]);
  const linked = path.join(dir, "linked");
  execFileSync("git", [
    "-C",
    dir,
    "worktree",
    "add",
    "--quiet",
    "--detach",
    "--no-checkout",
    linked,
    "HEAD",
  ]);
  for (const file of [
    "package.json",
    "pnpm-lock.yaml",
    config.identityFile,
  ].filter(Boolean))
    fs.copyFileSync(path.join(dir, file), path.join(linked, file));
  const local = (...args) =>
    execFileSync("git", ["-C", linked, "config", "--worktree", ...args]);
  local("remote.origin.url", "git@github.com:" + config.repository + ".git");
  assert.equal(
    assertCheckout({ repo: linked, cwd: linked }).root,
    fs.realpathSync(linked),
  );
  local(
    "--add",
    "remote.origin.url",
    "https://github.com/" + config.repository + ".git",
  );
  assert.doesNotThrow(() => assertCheckout({ repo: linked, cwd: linked }));
  local(
    "--add",
    "remote.origin.url",
    "https://github.com/other/repository.git",
  );
  assert.throws(
    () => assertCheckout({ repo: linked, cwd: linked }),
    /approved repository/,
  );
  local("--unset-all", "remote.origin.url");
  assert.doesNotThrow(() => assertCheckout({ repo: linked, cwd: linked }));
  execFileSync("git", [
    "-C",
    dir,
    "config",
    "--local",
    "--unset-all",
    "remote.origin.url",
  ]);
  assert.throws(
    () => assertCheckout({ repo: linked, cwd: linked }),
    /approved repository/,
  );
  const globalConfig = path.join(dir, "synthetic-global.gitconfig");
  fs.writeFileSync(
    globalConfig,
    '[remote "origin"]\n  url = https://github.com/' +
      config.repository +
      ".git\n",
  );
  const oldGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  try {
    assert.throws(
      () => assertCheckout({ repo: linked, cwd: linked }),
      /approved repository/,
    );
  } finally {
    if (oldGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = oldGlobal;
  }
});

test("checkout rejects an approved origin inherited from global config", (t) => {
  const dir = fixture(t);
  execFileSync("git", ["-C", dir, "remote", "remove", "origin"]);
  const globalConfig = path.join(dir, "global.gitconfig");
  execFileSync("git", [
    "config",
    "--file",
    globalConfig,
    "remote.origin.url",
    "https://github.com/" + config.repository + ".git",
  ]);
  const oldGlobal = process.env.GIT_CONFIG_GLOBAL;
  const oldNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  t.after(() => {
    if (oldGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = oldGlobal;
    if (oldNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    else process.env.GIT_CONFIG_NOSYSTEM = oldNoSystem;
  });
  assert.throws(
    () => assertCheckout({ repo: dir, cwd: dir }),
    /approved repository/,
  );
});
