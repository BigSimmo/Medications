const path = require("node:path");
const { LOCAL_DEV_CONFIG } = require("../../scripts/local-dev-config.cjs");

const apiDir = __dirname;
const guideServerScript = path.join(apiDir, "tests", "serve-drug-guide.mjs");

function quote(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

function fixtureCommand(port, options = {}) {
  const args = [quote(process.execPath), quote(guideServerScript), "--port", String(port)];
  if (options.fixture !== false) args.push("--fixture");
  if (options.apiUpstream) args.push("--api-upstream", quote(options.apiUpstream));
  return args.join(" ");
}

function fixtureEnv(port, values = {}) {
  return {
    PORT: String(port),
    ...values,
  };
}

function sharedFixtureBaseUrl() {
  for (const name of ["PLAYWRIGHT_BASE_URL", "PLAYWRIGHT_SHARED_FIXTURE_BASE_URL"]) {
    const value = process.env[name];
    if (value && value.trim()) return value.trim();
  }
  return "";
}

function fixtureBaseUrl(fallback) {
  return sharedFixtureBaseUrl() || fallback;
}

function readPositiveIntEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function fixtureWebServer(port, values = {}, options = {}) {
  if (process.env.PLAYWRIGHT_SKIP_WEB_SERVER === "1" || sharedFixtureBaseUrl()) return undefined;
  return {
    command: fixtureCommand(port, options),
    port,
    reuseExistingServer: false,
    env: fixtureEnv(port, values),
    timeout: readPositiveIntEnv('PLAYWRIGHT_FIXTURE_SERVER_TIMEOUT_MS', 15_000),
    stdout: 'pipe',
    stderr: 'pipe',
  };
}

module.exports = {
  LOCAL_DEV_CONFIG,
  fixtureBaseUrl,
  fixtureCommand,
  fixtureEnv,
  fixtureWebServer,
  guideServerScript,
};
