import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureBaseUrl, fixtureWebServer } = require('./playwright.local-config.cjs');
const smokePort = LOCAL_DEV_CONFIG.fixturePorts.smoke;
const baseURL = fixtureBaseUrl(LOCAL_DEV_CONFIG.fixtureUrls.smoke);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/smoke-full.spec.ts',
  testIgnore: '**/live-db-missing.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 2,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-smoke' }],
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
  // Fixture HTML + API server. Standalone Playwright starts it; run-local-checks
  // passes a verified shared fixture baseURL to avoid repeated server startup.
  webServer: fixtureWebServer(smokePort, { FIXTURE_MODE: '1' }),
});
