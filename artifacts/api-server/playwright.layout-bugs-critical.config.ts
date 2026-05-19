import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const layoutBugsPort = LOCAL_DEV_CONFIG.fixturePorts.layoutBugs;
const chromium = devices['Desktop Chrome'];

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
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.layoutBugs,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: 'mobile-landscape-812', use: { ...chromium, viewport: { width: 812, height: 375 } } },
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
