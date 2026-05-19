import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const layoutBugsPort = LOCAL_DEV_CONFIG.fixturePorts.layoutBugs;
const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/layout-bugs.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-layout-bugs' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-320', use: { ...chromium, viewport: { width: 320, height: 568 } } },
    { name: 'mobile-375', use: { ...chromium, viewport: { width: 375, height: 812 } } },
    { name: 'mobile-390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: 'mobile-430', use: { ...chromium, viewport: { width: 430, height: 844 } } },
    { name: 'tablet-768', use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: fixtureCommand(layoutBugsPort),
    port: layoutBugsPort,
    reuseExistingServer: false,
    env: fixtureEnv(layoutBugsPort, {
      FIXTURE_MODE: '1',
    }),
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
