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

module.exports = {
  LOCAL_DEV_CONFIG,
  fixtureCommand,
  fixtureEnv,
  guideServerScript,
};
