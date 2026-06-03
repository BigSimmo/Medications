import { request } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require('../../../scripts/local-dev-config.cjs');

function fail(message, details = []) {
  throw new Error([
    `[playwright-identity] ${message}`,
    ...details.map((detail) => `  - ${detail}`),
  ].join('\n'));
}

function getBaseUrl(config) {
  for (const project of config.projects ?? []) {
    const baseURL = project.use?.baseURL;
    if (typeof baseURL === 'string' && baseURL.trim()) return baseURL;
  }
  return '';
}

export default async function assertFixtureIdentity(config) {
  const baseURL = getBaseUrl(config);
  if (!baseURL) {
    fail('Playwright baseURL is missing; refusing to run browser tests against an unknown local app.');
  }

  const url = new URL(baseURL);
  const servedPort = Number(url.port);
  if (!LOCAL_DEV_CONFIG.allowedLocalPorts.includes(servedPort)) {
    fail('Playwright baseURL uses an unregistered local port.', [
      `baseURL: ${baseURL}`,
      `allowed ports: ${LOCAL_DEV_CONFIG.allowedLocalPorts.join(', ')}`,
    ]);
  }

  const timeout = Number(process.env.PLAYWRIGHT_IDENTITY_TIMEOUT_MS ?? 5_000);
  const context = await request.newContext({ baseURL, timeout });
  try {
    const identityResponse = await context.get(`${LOCAL_DEV_CONFIG.identityEndpointPath}?identityCheck=${Date.now()}`);
    if (!identityResponse.ok()) {
      fail('Project identity endpoint did not respond successfully.', [
        `url: ${baseURL}${LOCAL_DEV_CONFIG.identityEndpointPath}`,
        `status: ${identityResponse.status()}`,
      ]);
    }
    const identity = await identityResponse.json();
    if (identity.projectId !== LOCAL_DEV_CONFIG.projectId || identity.packageName !== LOCAL_DEV_CONFIG.packageName) {
      fail('Project identity endpoint belongs to a different app.', [
        `served: ${identity.projectId ?? '(missing)'}/${identity.packageName ?? '(missing)'}`,
        `expected: ${LOCAL_DEV_CONFIG.projectId}/${LOCAL_DEV_CONFIG.packageName}`,
      ]);
    }
    if (identity.port !== servedPort) {
      fail('Project identity endpoint port does not match Playwright baseURL.', [
        `served identity port: ${identity.port ?? '(missing)'}`,
        `baseURL port: ${servedPort}`,
      ]);
    }

    const healthResponse = await context.get(`/api/healthz?identityCheck=${Date.now()}`);
    if (!healthResponse.ok()) {
      fail('Health endpoint did not respond successfully.', [
        `url: ${baseURL}/api/healthz`,
        `status: ${healthResponse.status()}`,
      ]);
    }
    const health = await healthResponse.json();
    if (health.status !== LOCAL_DEV_CONFIG.expectedHealthStatus || health.projectId !== LOCAL_DEV_CONFIG.projectId) {
      fail('Health endpoint identity does not match this project.', [
        `status: ${health.status ?? '(missing)'}`,
        `projectId: ${health.projectId ?? '(missing)'}`,
        `expected projectId: ${LOCAL_DEV_CONFIG.projectId}`,
      ]);
    }

    const htmlResponse = await context.get(`/?identityCheck=${Date.now()}`);
    if (!htmlResponse.ok()) {
      fail('App shell did not respond successfully.', [
        `url: ${baseURL}/`,
        `status: ${htmlResponse.status()}`,
      ]);
    }
    const html = await htmlResponse.text();
    if (!html.includes(`data-project-id="${LOCAL_DEV_CONFIG.projectId}"`) || !html.includes(LOCAL_DEV_CONFIG.displayName)) {
      fail('App shell identity marker does not match this project.', [
        `expected projectId: ${LOCAL_DEV_CONFIG.projectId}`,
        `expected displayName: ${LOCAL_DEV_CONFIG.displayName}`,
      ]);
    }

    console.log(`[playwright-identity] verified ${LOCAL_DEV_CONFIG.projectId} at ${baseURL}`);
  } finally {
    await context.dispose();
  }
}
