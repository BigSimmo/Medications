const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const identityPath = path.join(repoRoot, ".project-identity.json");
const boundaryPath = path.join(repoRoot, ".project-boundary.json");
const packagePath = path.join(repoRoot, "package.json");

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Unable to read ${label} at ${filePath}: ${error.message}`);
  }
}

function uniqueNumbers(values) {
  return [...new Set(values.map(Number).filter((value) => Number.isInteger(value) && value > 0))];
}

function localUrl(host, port, pathname = "/") {
  const pathPart = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `http://${host}:${port}${pathPart}`;
}

const identity = readJson(identityPath, ".project-identity.json");
const boundary = fs.existsSync(boundaryPath) ? readJson(boundaryPath, ".project-boundary.json") : {};
const packageJson = readJson(packagePath, "package.json");

const localPorts = identity.localPorts ?? {};
const fixturePorts = localPorts.playwrightFixtures ?? {};
const host = identity.devServer?.host ?? boundary.expectedDevHost ?? "127.0.0.1";
const devPort = Number(identity.devServer?.port ?? boundary.expectedDevPort);
const apiPort = Number(localPorts.api ?? 8080);
const identityEndpointPath = identity.browserIdentityPath || "/__app-identity.json";
const healthPath = identity.localIdentity?.healthPath || "/api/healthz";
const drugsPath = identity.localIdentity?.drugsPath || "/api/drugs";
const fixturePortMap = {
  liveProxy: Number(fixturePorts.liveProxy ?? 19556),
  smoke: Number(fixturePorts.smoke ?? 19558),
  allDrugs: Number(fixturePorts.allDrugs ?? 19559),
  design: Number(fixturePorts.design ?? 19560),
  layoutBugs: Number(fixturePorts.layoutBugs ?? 19561),
  editedDrugs: Number(fixturePorts.editedDrugs ?? fixturePorts.layoutBugs ?? 19561),
  diagnostic: Number(fixturePorts.diagnostic ?? 19562),
};

if (!Number.isInteger(devPort) || devPort <= 0) {
  throw new Error(".project-identity.json must define devServer.port as a positive integer.");
}

const LOCAL_DEV_CONFIG = {
  repoRoot,
  projectId: identity.projectId,
  packageName: identity.packageName,
  packageVersion: packageJson.version ?? "0.0.0",
  displayName: identity.displayName,
  expectedPackageManager: identity.expectedPackageManager,
  expectedFramework: identity.expectedFramework,
  host,
  devPort,
  devUrl: identity.devServer?.url ?? localUrl(host, devPort, "/"),
  strictPort: identity.devServer?.strictPort === true,
  apiPort,
  apiUrl: localUrl(host, apiPort, "/api/"),
  healthPath,
  healthUrl: localUrl(host, devPort, healthPath),
  drugsPath,
  drugsUrl: localUrl(host, devPort, drugsPath),
  identityEndpointPath,
  identityUrl: localUrl(host, devPort, identityEndpointPath),
  expectedDrugCount: Number(boundary.expectedDrugCount ?? identity.localIdentity?.expectedDrugCount ?? 0),
  expectedHealthStatus: boundary.expectedHealthStatus ?? identity.localIdentity?.expectedHealthStatus ?? "ok",
  expectedHealthSource: boundary.expectedHealthSource ?? identity.localIdentity?.expectedHealthSource ?? "fixture",
  localPorts,
  fixturePorts: fixturePortMap,
  fixtureUrls: {
    liveProxy: localUrl(host, fixturePortMap.liveProxy, "/"),
    smoke: localUrl(host, fixturePortMap.smoke, "/"),
    allDrugs: localUrl(host, fixturePortMap.allDrugs, "/"),
    design: localUrl(host, fixturePortMap.design, "/"),
    layoutBugs: localUrl(host, fixturePortMap.layoutBugs, "/"),
    editedDrugs: localUrl(host, fixturePortMap.editedDrugs, "/"),
    diagnostic: localUrl(host, fixturePortMap.diagnostic, "/"),
  },
  requiredFreePorts: uniqueNumbers(Object.values(fixturePortMap)),
  ownedHttpPorts: uniqueNumbers([devPort, apiPort]),
  allowedLocalPorts: uniqueNumbers([
    devPort,
    apiPort,
    localPorts.http,
    localPorts.database,
    localPorts.postgresDefaultExample,
    ...Object.values(fixturePortMap),
    ...(identity.allowedLocalPorts ?? []),
  ]),
  commonDefaultPorts: identity.commonDefaultPorts ?? [3000, 4173, 5000, 5001, 5173, 5174, 8000],
  safeLocalUrlExceptions: identity.safeLocalUrlExceptions ?? [],
};

function identityPayload({ source = "local", port = devPort } = {}) {
  return {
    projectId: LOCAL_DEV_CONFIG.projectId,
    packageName: LOCAL_DEV_CONFIG.packageName,
    displayName: LOCAL_DEV_CONFIG.displayName,
    appTitle: LOCAL_DEV_CONFIG.displayName,
    version: LOCAL_DEV_CONFIG.packageVersion,
    host: LOCAL_DEV_CONFIG.host,
    port,
    expectedDevPort: LOCAL_DEV_CONFIG.devPort,
    source,
  };
}

function getLocalDevConfig() {
  return LOCAL_DEV_CONFIG;
}

module.exports = {
  LOCAL_DEV_CONFIG,
  getLocalDevConfig,
  identityPayload,
  localUrl,
};
