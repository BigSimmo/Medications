#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require("./local-dev-config.cjs");

const defaultPublishPort = Number(LOCAL_DEV_CONFIG?.apiPort ?? 8080);
const defaultHost = String(LOCAL_DEV_CONFIG?.host ?? "127.0.0.1");
const rootUrl = process.env.PUBLISH_READINESS_URL ?? `http://${defaultHost}:${defaultPublishPort}`;
const runCiGate = process.argv.includes("--with-ci") || process.argv.includes("--full") || process.env.PUBLISH_READINESS_WITH_CI === "1";
const skipWorkspaceAudit = process.argv.includes("--skip-workspace-audit") || process.env.PUBLISH_READINESS_SKIP_WORKSPACE_AUDIT === "1";
const skipRuntime = process.env.PUBLISH_READINESS_SKIP_RUNTIME === "1" || process.argv.includes("--skip-runtime");
const adminApiKey = process.env.PUBLISH_READINESS_ADMIN_API_KEY ?? process.env.ADMIN_API_KEY ?? "";

function runCommand(label, command, args, options = {}) {
  const executable = command === "npm" && process.env.npm_execpath ? process.execPath : command;
  const executableArgs = command === "npm" && process.env.npm_execpath
    ? [process.env.npm_execpath, ...args]
    : args;
  const result = spawnSync(executable, executableArgs, {
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, ...options.env },
    stdio: "inherit",
    shell: false,
  });

  if (result.error) {
    throw new Error(`${label} failed to start: ${result.error.message}`);
  }

  if (result.signal) {
    throw new Error(`${label} terminated by signal ${result.signal}.`);
  }

  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}.`);
  }

  console.log(`PASS ${label}`);
}

async function checkJson(url, expectations = {}, headers = {}) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status} ${response.statusText}: ${body.slice(0, 500)}`);
  }

  const payload = JSON.parse(body);
  for (const [key, value] of Object.entries(expectations)) {
    if (payload[key] !== value) {
      throw new Error(`GET ${url} expected ${key}="${value}" but got "${payload[key]}"`);
    }
  }

  return payload;
}

async function runRuntimeChecks() {
  const endpoints = [
    `${rootUrl}/__app-identity.json`,
    `${rootUrl}/api/healthz?source=publish-readiness`,
    `${rootUrl}/api/readyz?source=publish-readiness`,
    `${rootUrl}/api/metrics?source=publish-readiness`,
  ];

  console.log(`\n[publish-readiness] probing runtime at ${rootUrl}`);

  const identity = await checkJson(endpoints[0], { projectId: "medications" });
  console.log(`[publish-readiness] identity projectId: ${identity.projectId}`);

  const health = await checkJson(endpoints[1]);
  if (health.status !== "ok") {
    throw new Error(`health endpoint returned unexpected status: ${health.status}`);
  }

  const readiness = await checkJson(endpoints[2]);
  if (readiness.status !== "ready") {
    throw new Error(`readyz endpoint returned unexpected status: ${readiness.status}`);
  }

  await checkJson(
    endpoints[3],
    {},
    adminApiKey ? { Authorization: `Bearer ${adminApiKey}` } : {},
  );
  console.log("[publish-readiness] runtime endpoints returned expected responses");
}

async function main() {
  try {
    console.log("[publish-readiness] local environment checks");
    runCommand("check:env", "npm", ["run", "check:env"]);
    runCommand("check:identity", "npm", ["run", "check:identity"]);
    if (!skipWorkspaceAudit) {
      runCommand("audit:workspace", "npm", ["run", "audit:workspace"]);
    } else {
      console.log("[publish-readiness] workspace audit skipped by environment/flag override.");
    }

    if (!skipRuntime) {
      await runRuntimeChecks();
    } else {
      console.log("[publish-readiness] runtime checks skipped by environment flag.");
    }

    if (runCiGate) {
      runCommand("verify:ci", "npm", ["run", "verify:ci"]);
    } else {
      console.log("[publish-readiness] CI gate skipped. Re-run with --with-ci for full verify:ci run.");
    }

    console.log("\n[publish-readiness] READY");
  } catch (error) {
    console.error("[publish-readiness] NOT READY:");
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

void main();
