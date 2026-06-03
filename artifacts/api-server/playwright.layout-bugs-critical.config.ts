import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureBaseUrl, fixtureWebServer } = require('./playwright.local-config.cjs');
const layoutBugsPort = LOCAL_DEV_CONFIG.fixturePorts.layoutBugs;
const chromium = devices['Desktop Chrome'];
const baseURL = fixtureBaseUrl(LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/layout-bugs-critical.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-layout-bugs-critical' }],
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
    { name: 'mobile-landscape-812', use: { ...chromium, viewport: { width: 812, height: 375 } } },
    { name: 'desktop-1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
  ],
  webServer: fixtureWebServer(layoutBugsPort, { FIXTURE_MODE: '1' }),
});
