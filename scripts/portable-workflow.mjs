// Repository-owned preview guard. Uses only Node built-ins; never reads .env.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const root = fs.realpathSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
);
export const config = {
  identityFile: ".project-identity.json",
  projectId: "medications",
  packageName: "medications",
  repository: "BigSimmo/Medications",
  port: 8081,
  url: "http://127.0.0.1:8081/",
  expectedDrugCount: null,
  server: [
    "artifacts/api-server/tests/serve-drug-guide.mjs",
    "--port",
    "8081",
    "--fixture",
  ],
  verify: [
    ["run", "check:identity"],
    ["run", "check:cross-project-refs"],
    ["run", "test:workflow"],
    ["run", "lint"],
    ["run", "test"],
    ["run", "build"],
  ],
};
export const rootId = createHash("sha256").update(root).digest("hex");
export function git(args, cwd = root) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
export function canonicalRemote(value) {
  const match = String(value)
    .trim()
    .match(
      /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
    );
  return match?.[1].toLowerCase() ?? "";
}
export function isWithin(child, parent) {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (!relative.split(path.sep).includes("..") && !path.isAbsolute(relative))
  );
}
export function assertCheckout({
  repo = root,
  cwd = process.cwd(),
  expected = config,
} = {}) {
  const realRoot = fs.realpathSync(repo);
  if (!isWithin(fs.realpathSync(cwd), realRoot))
    throw new Error("Run from inside this repository checkout.");
  if (
    fs.realpathSync(git(["rev-parse", "--show-toplevel"], repo)) !== realRoot ||
    fs.realpathSync(git(["rev-parse", "--show-toplevel"], cwd)) !== realRoot
  )
    throw new Error(
      "Script, working directory and Git root must identify the same checkout.",
    );
  const pkg = JSON.parse(
    fs.readFileSync(path.join(repo, "package.json"), "utf8"),
  );
  if (
    pkg.name !== expected.packageName ||
    pkg.packageManager !== "pnpm@11.1.1" ||
    !fs.existsSync(path.join(repo, "pnpm-lock.yaml"))
  )
    throw new Error("Package or package-manager identity mismatch.");
  if (expected.identityFile) {
    const identity = JSON.parse(
      fs.readFileSync(path.join(repo, expected.identityFile), "utf8"),
    );
    if (
      identity.projectId !== expected.projectId ||
      identity.packageName !== expected.packageName ||
      identity.devServer?.host !== "127.0.0.1" ||
      identity.devServer?.port !== expected.port ||
      identity.devServer?.url !== expected.url ||
      identity.devServer?.strictPort !== true ||
      !Number.isInteger(identity.localIdentity?.expectedDrugCount) ||
      identity.localIdentity.expectedDrugCount <= 0
    )
      throw new Error(
        "Committed preview identity/host/port configuration drift.",
      );
    config.expectedDrugCount = identity.localIdentity.expectedDrugCount;
  }
  // Read only the checkout's config files. In particular, do not let global
  // or system config manufacture an origin for an otherwise unconfigured
  // clone. A linked worktree may have an additional worktree-local config.
  const configFiles = [
    path.resolve(repo, git(["rev-parse", "--git-path", "config"], repo)),
    path.resolve(
      repo,
      git(["rev-parse", "--git-path", "config.worktree"], repo),
    ),
  ].filter(
    (file, index, files) =>
      fs.existsSync(file) && files.indexOf(file) === index,
  );
  const urls = [];
  for (const file of configFiles) {
    try {
      urls.push(
        ...git(
          ["config", "--file", file, "--get-all", "remote.origin.url"],
          repo,
        ).split(/\r?\n/),
      );
    } catch {
      // A missing origin in either local scope is handled below.
    }
  }
  if (
    urls.length === 0 ||
    urls.some(
      (url) => canonicalRemote(url) !== expected.repository.toLowerCase(),
    )
  )
    throw new Error(
      "Every checkout-local origin URL must match the approved repository; at least one is required.",
    );
  // A linked worktree has its own real root. Its common Git directory need not be below it.
  return {
    root: realRoot,
    revision: git(["rev-parse", "HEAD"], repo),
    branch: git(["branch", "--show-current"], repo) || "(detached)",
  };
}
function entry(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}
function localDir(create = false) {
  const dir = path.join(root, ".local");
  const stats = entry(dir);
  if (stats && (!stats.isDirectory() || stats.isSymbolicLink()))
    throw new Error("Refusing linked/non-directory .local state.");
  if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
function statePath() {
  return path.join(localDir(), "portable-preview.json");
}
function readState() {
  const file = statePath();
  const stats = entry(file);
  if (!stats)
    throw new Error(
      "No managed preview state; run workflow:run. An existing listener is never adopted.",
    );
  if (!stats.isFile() || stats.isSymbolicLink())
    throw new Error("Refusing linked/non-file preview state.");
  const state = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    state.rootId !== rootId ||
    state.projectId !== config.projectId ||
    state.port !== config.port ||
    !Number.isInteger(state.pid) ||
    state.pid <= 0 ||
    !/^[a-f0-9]{64}$/.test(state.token)
  )
    throw new Error("Preview state does not belong to this checkout.");
  return state;
}
function proof(token, data) {
  return createHmac("sha256", token)
    .update(
      JSON.stringify([
        data.projectId,
        data.rootId,
        data.pid,
        data.port,
        data.challenge,
      ]),
    )
    .digest("hex");
}
export function identityReply(
  challenge,
  token,
  {
    projectId = config.projectId,
    checkoutId = rootId,
    pid = process.pid,
    port = config.port,
  } = {},
) {
  if (!/^[a-f0-9]{64}$/.test(challenge) || !/^[a-f0-9]{64}$/.test(token))
    throw new Error("Invalid preview challenge/token.");
  const data = { projectId, rootId: checkoutId, pid, port, challenge };
  return { ...data, proof: proof(token, data) };
}
export function validateReply(reply, state, challenge) {
  if (
    reply.projectId !== state.projectId ||
    reply.rootId !== state.rootId ||
    reply.pid !== state.pid ||
    reply.port !== state.port ||
    reply.challenge !== challenge ||
    !/^[a-f0-9]{64}$/.test(reply.proof)
  )
    throw new Error("Listener identity/checkout/PID/port mismatch.");
  if (
    !timingSafeEqual(
      Buffer.from(reply.proof, "hex"),
      Buffer.from(proof(state.token, reply), "hex"),
    )
  )
    throw new Error(
      "Listener could not prove ownership of this managed preview.",
    );
}
export function previewIdentity(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname !== "/__portable-preview.json") return false;
  const token = process.env.REPO_PREVIEW_TOKEN ?? "";
  const challenge = url.searchParams.get("challenge") ?? "";
  if (!/^[a-f0-9]{64}$/.test(token) || !/^[a-f0-9]{64}$/.test(challenge)) {
    res.writeHead(403, { "cache-control": "no-store" });
    res.end();
    return true;
  }
  res.writeHead(200, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(identityReply(challenge, token)));
  return true;
}
export function requestJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    let deadline;
    const finish = (fn, value) => {
      clearTimeout(deadline);
      fn(value);
    };
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
        if (body.length > 16_000_000)
          req.destroy(new Error("Oversized preview response."));
      });
      res.on("end", () => {
        try {
          if (res.statusCode !== 200)
            throw new Error("Preview HTTP status " + res.statusCode);
          finish(resolve, JSON.parse(body));
        } catch (error) {
          finish(reject, error);
        }
      });
      res.on("error", (error) => finish(reject, error));
    });
    deadline = setTimeout(
      () => req.destroy(new Error("Preview exceeded total time limit.")),
      timeoutMs,
    );
    req.on("timeout", () => req.destroy(new Error("Preview timed out.")));
    req.on("error", (error) => finish(reject, error));
  });
}
export async function verifyPreview(state = readState()) {
  try {
    process.kill(state.pid, 0);
  } catch (error) {
    if (error?.code === "ESRCH")
      throw new Error(
        "The managed preview process is no longer running. Inspect port " +
          config.port +
          ", then remove .local/portable-preview.json and any stale .local/portable-preview-start.lock before retrying.",
      );
    throw new Error(
      "Could not verify the managed preview process: " + error.message,
    );
  }
  const challenge = randomBytes(32).toString("hex");
  validateReply(
    await requestJson(
      `${config.url}__portable-preview.json?challenge=${challenge}`,
    ),
    state,
    challenge,
  );
  if (config.projectId === "medications") {
    const health = await requestJson(`${config.url}api/healthz`);
    const identity = await requestJson(`${config.url}__app-identity.json`);
    const drugs = await requestJson(`${config.url}api/drugs`);
    if (
      health.status !== "ok" ||
      health.source !== "fixture" ||
      identity.projectId !== "medications" ||
      identity.packageName !== "medications" ||
      identity.port !== config.port ||
      identity.source !== "fixture" ||
      !Array.isArray(drugs) ||
      drugs.length !== config.expectedDrugCount
    )
      throw new Error("Fixture identity, health or drug count mismatch.");
  }
  return state;
}
export async function checkPortOwnership() {
  assertCheckout();
  const probe = net.createServer();
  const free = await new Promise((resolve, reject) => {
    probe.once("error", (error) =>
      error.code === "EADDRINUSE" ? resolve(false) : reject(error),
    );
    probe.listen(
      { host: "127.0.0.1", port: config.port, exclusive: true },
      () => probe.close(() => resolve(true)),
    );
  });
  if (!free) await verifyPreview();
  return free ? "free at check time" : "managed listener verified";
}
export async function runPreview() {
  assertCheckout();
  const file = statePath();
  if (entry(file)) {
    await verifyPreview();
    return; // Fail closed on stale state; never adopt or stop a different listener.
  }
  const lock = path.join(localDir(true), "portable-preview-start.lock");
  const lockFd = fs.openSync(lock, "wx", 0o600);
  let child;
  try {
    if (entry(file))
      throw new Error("Preview state appeared during startup; rerun guard.");
    const token = randomBytes(32).toString("hex");
    // Avoid inherited live-service and injection settings in the offline preview child.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) =>
          !/^(DATABASE_URL|ADMIN_API_KEY|API_UPSTREAM|PORT|HOST|BASE_PATH|NODE_OPTIONS|NODE_PATH|NODE_COMPILE_CACHE|REPL_ID|REPLIT_.*|DOTENV_CONFIG_PATH|REPO_PREVIEW_TOKEN)$/i.test(
            name,
          ),
      ),
    );
    env.REPO_PREVIEW_TOKEN = token;
    env.FIXTURE_MODE = "1";
    const log = path.join(localDir(), "portable-preview.log");
    const logStats = entry(log);
    if (logStats && (!logStats.isFile() || logStats.isSymbolicLink()))
      throw new Error("Refusing linked/non-file preview log.");
    const logFd = fs.openSync(log, "a", 0o600);
    try {
      child = spawn(process.execPath, config.server, {
        cwd: root,
        env,
        detached: true,
        stdio: ["ignore", logFd, logFd],
        windowsHide: true,
      });
      await new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
    } finally {
      fs.closeSync(logFd);
    }
    const state = {
      projectId: config.projectId,
      rootId,
      port: config.port,
      pid: child.pid,
      token,
    };
    fs.writeFileSync(file, JSON.stringify(state) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    const deadline = Date.now() + 12_000;
    let lastError;
    do {
      if (child.exitCode !== null)
        throw new Error(
          "Preview child exited; inspect .local/portable-preview.log.",
        );
      try {
        await verifyPreview(state);
        child.unref();
        return;
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    } while (Date.now() < deadline);
    throw new Error(
      "Managed preview failed verification: " + lastError.message,
    );
  } catch (error) {
    // Only the exact child created by this call may be stopped here.
    if (child?.pid && child.exitCode === null) child.kill();
    if (child?.pid && fs.existsSync(file)) {
      try {
        if (readState().pid === child.pid) fs.unlinkSync(file);
      } catch {
        /* Preserve ambiguous state. */
      }
    }
    throw error;
  } finally {
    fs.closeSync(lockFd);
    fs.unlinkSync(lock);
  }
}
export function runPnpm(args) {
  if (!fs.existsSync(path.join(root, "node_modules")))
    throw new Error(
      "Dependencies are not installed. Install explicitly before workflow:verify; no automatic bootstrap is allowed.",
    );
  // Never execute an arbitrary PATH shim: some hosted shims install dependencies on run.
  const cliInput = process.env.REPO_PNPM_CLI || process.env.npm_execpath || "";
  const cli = path.resolve(process.cwd(), cliInput);
  if (!/[/\\]pnpm\.[cm]?js$/i.test(cli) || !fs.existsSync(cli))
    throw new Error(
      "Use preinstalled pnpm 11.1.1 to run workflow:verify, or set REPO_PNPM_CLI to its JS entry point.",
    );
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(path.dirname(cli), "../package.json"), "utf8"),
  );
  if (manifest.name !== "pnpm" || manifest.version !== "11.1.1")
    throw new Error(
      "Verification requires the preinstalled pinned pnpm 11.1.1 package; Corepack/download shims are not invoked.",
    );
  // Keep nested package scripts on that same approved CLI instead of a host fallback.
  const bin = path.join(localDir(true), "portable-pnpm-bin");
  const binStats = entry(bin);
  if (binStats && (!binStats.isDirectory() || binStats.isSymbolicLink()))
    throw new Error("Refusing linked package-manager shim directory.");
  fs.mkdirSync(bin, { recursive: true, mode: 0o700 });
  const shim = path.join(
    bin,
    process.platform === "win32" ? "pnpm.cmd" : "pnpm",
  );
  const shimStats = entry(shim);
  if (shimStats && (!shimStats.isFile() || shimStats.isSymbolicLink()))
    throw new Error("Refusing linked/non-file package-manager shim.");
  if (process.platform === "win32" && /[\r\n%"]/.test(process.execPath + cli))
    throw new Error("Unsupported Windows pnpm path quoting.");
  const wrapper =
    process.platform === "win32"
      ? `@"${process.execPath}" "${cli}" --config.verify-deps-before-run=error %*\r\n`
      : `#!/usr/bin/env node\nconst {spawnSync}=require('node:child_process');const r=spawnSync(${JSON.stringify(process.execPath)},[${JSON.stringify(cli)},"--config.verify-deps-before-run=error",...process.argv.slice(2)],{stdio:'inherit',env:process.env});if(r.error)console.error(r.error.message);process.exit(r.status??1);\n`;
  fs.writeFileSync(shim, wrapper, { mode: 0o700 });
  fs.chmodSync(shim, 0o700);
  const env = {
    ...process.env,
    PATH: bin + path.delimiter + (process.env.PATH ?? ""),
    COREPACK_ENABLE_NETWORK: "0",
    npm_config_manage_package_manager_versions: "false",
    npm_config_verify_deps_before_run: "error",
    pnpm_config_verify_deps_before_run: "error",
  };
  const result = spawnSync(
    process.execPath,
    [cli, "--config.verify-deps-before-run=error", ...args],
    {
      cwd: root,
      env,
      stdio: "inherit",
      shell: false,
    },
  );
  if (result.error || result.status !== 0)
    throw new Error(
      "pnpm check failed: " +
        args.join(" ") +
        (result.error ? " (" + result.error.message + ")" : ""),
    );
}
export async function workflow(command, args = []) {
  const context = assertCheckout();
  if (command === "owner") {
    console.log("Port ownership: " + (await checkPortOwnership()));
    return;
  }
  if (command === "identity" || command === "audit") {
    console.log(
      JSON.stringify(
        {
          ...context,
          projectId: config.projectId,
          port: config.port,
          scope: "this checkout only; no sibling registry audit",
        },
        null,
        2,
      ),
    );
    return;
  }
  if (command === "run" || command === "guard") {
    let slug = "";
    if (args.length) {
      if (
        config.projectId !== "medications" ||
        args.length !== 2 ||
        !["--slug", "-Slug"].includes(args[0]) ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args[1])
      )
        throw new Error("Expected --slug medicine-slug.");
      slug = args[1];
    }
    if (command === "run") await runPreview();
    else await verifyPreview();
    // Local address is emitted only after ownership and app validation.
    console.log(
      "Verified managed preview: " +
        config.url +
        (slug ? "#" + encodeURIComponent(slug) : ""),
    );
    return;
  }
  if (args.length) throw new Error("Unexpected workflow arguments.");
  if (command === "status" || command === "handoff") {
    console.log(
      JSON.stringify({ ...context, projectId: config.projectId }, null, 2),
    );
    console.log(git(["status", "--short"]) || "Worktree clean.");
    try {
      await verifyPreview();
      console.log("Preview ownership verified: " + config.url);
    } catch {
      console.log("Preview not verified; no preview URL is supplied.");
    }
    return;
  }
  if (command === "deps") {
    console.log(
      "Declared direct dependencies only; no install, update or remote query.",
    );
    const files = git([
      "ls-files",
      "--",
      "package.json",
      ":(glob)**/package.json",
    ])
      .split("\n")
      .filter(Boolean);
    for (const file of files) {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
      console.log(
        JSON.stringify({
          file,
          name: pkg.name,
          dependencies: pkg.dependencies ?? {},
          devDependencies: pkg.devDependencies ?? {},
        }),
      );
    }
    return;
  }
  if (command === "clean-state") {
    if (git(["status", "--porcelain"]))
      throw new Error("Worktree is dirty; no files were changed or cleaned.");
    console.log("Worktree clean; no cleanup performed.");
    return;
  }
  if (command === "verify") {
    for (const args of config.verify) runPnpm(args);
    return;
  }
  if (command === "export") {
    // Deliberately export metadata only. Source bundles require separate content review.
    console.log(
      JSON.stringify(
        {
          format: "repository-manifest-v1",
          ...context,
          projectId: config.projectId,
          files: git(["ls-files"])
            .split("\n")
            .filter(
              (file) =>
                file &&
                !/(^|\/)(\.env[^/]*|[^/]*\.(pem|key|db|sqlite|dump))$/i.test(
                  file,
                ),
            ),
        },
        null,
        2,
      ),
    );
    return;
  }
  throw new Error("Unknown workflow: " + command);
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await workflow(process.argv[2], process.argv.slice(3));
  } catch (error) {
    console.error("[portable-workflow] " + error.message);
    process.exitCode = 1;
  }
}
