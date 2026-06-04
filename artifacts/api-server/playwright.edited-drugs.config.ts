import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureBaseUrl, fixtureWebServer } = require('./playwright.local-config.cjs');
const editedDrugsPort = LOCAL_DEV_CONFIG.fixturePorts.editedDrugs;
const chromium = devices['Desktop Chrome'];
const baseURL = fixtureBaseUrl(LOCAL_DEV_CONFIG.fixtureUrls.editedDrugs);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/edited-drugs-layout.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-edited-drugs' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: 'tablet-768', use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
  ],
  webServer: fixtureWebServer(editedDrugsPort, { FIXTURE_MODE: '1' }),
});
