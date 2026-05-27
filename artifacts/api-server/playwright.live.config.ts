import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
const apiPort = LOCAL_DEV_CONFIG.apiPort;
const liveProxyPort = LOCAL_DEV_CONFIG.fixturePorts.liveProxy;
const apiUpstream = `http://${LOCAL_DEV_CONFIG.host}:${apiPort}`;

export default defineConfig({
  testDir: './tests',
  testMatch: hasDatabaseUrl ? '**/smoke-full.spec.ts' : '**/live-db-missing.spec.ts',
  globalSetup: hasDatabaseUrl ? './tests/assert-fixture-identity.mjs' : undefined,
  fullyParallel: true,
  workers: 2,
  retries: 1,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-live' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.liveProxy,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: hasDatabaseUrl
    ? [
        {
          // Live API server, used only when DATABASE_URL is explicitly set.
          command: `"${process.execPath}" "${path.join(__dirname, 'dev.mjs')}"`,
          port: apiPort,
          reuseExistingServer: false,
          env: { PORT: String(apiPort) },
          timeout: 30_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
        {
          command: fixtureCommand(liveProxyPort, { fixture: false, apiUpstream }),
          port: liveProxyPort,
          reuseExistingServer: false,
          env: fixtureEnv(liveProxyPort, {
            API_UPSTREAM: apiUpstream,
          }),
          timeout: 15_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
      ]
    : undefined,
});
