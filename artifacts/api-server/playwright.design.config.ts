import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const designPort = LOCAL_DEV_CONFIG.fixturePorts.design;

const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/design.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 1,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-design' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.design,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: '320', use: { ...chromium, viewport: { width: 320, height: 568 } } },
    { name: '375', use: { ...chromium, viewport: { width: 375, height: 812 } } },
    { name: '390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: '414', use: { ...chromium, viewport: { width: 414, height: 896 } } },
    { name: '430', use: { ...chromium, viewport: { width: 430, height: 844 } } },
    { name: '600', use: { ...chromium, viewport: { width: 600, height: 900 } } },
    { name: '768', use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: '834', use: { ...chromium, viewport: { width: 834, height: 1112 } } },
    { name: '1024', use: { ...chromium, viewport: { width: 1024, height: 768 } } },
    { name: '1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
    { name: '1440', use: { ...chromium, viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: fixtureCommand(designPort),
    port: designPort,
    reuseExistingServer: false,
    env: fixtureEnv(designPort, {
      FIXTURE_MODE: '1',
    }),
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
