import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const editedDrugsPort = LOCAL_DEV_CONFIG.fixturePorts.editedDrugs;
const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/edited-drugs-layout.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-edited-drugs' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.editedDrugs,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: 'tablet-768', use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: fixtureCommand(editedDrugsPort),
    port: editedDrugsPort,
    reuseExistingServer: false,
    env: fixtureEnv(editedDrugsPort, {
      FIXTURE_MODE: '1',
    }),
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
