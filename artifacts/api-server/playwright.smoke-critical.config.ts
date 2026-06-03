import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureBaseUrl, fixtureWebServer } = require('./playwright.local-config.cjs');
const smokePort = LOCAL_DEV_CONFIG.fixturePorts.smoke;
const baseURL = fixtureBaseUrl(LOCAL_DEV_CONFIG.fixtureUrls.smoke);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/smoke-critical.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 1,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-smoke-critical' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL,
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
  webServer: fixtureWebServer(smokePort, { FIXTURE_MODE: '1' }),
});
