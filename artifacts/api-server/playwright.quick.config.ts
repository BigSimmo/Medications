import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const quickPort = LOCAL_DEV_CONFIG.fixturePorts.smoke;
const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers: 1,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-quick' }],
  ],
  reportSlowTests: { max: 6, threshold: 3_000 },
  use: {
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.smoke,
    headless: true,
    launchOptions: {
      timeout: 45_000,
    },
    actionTimeout: 30_000,
    navigationTimeout: 45_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'smoke-critical-desktop',
      testMatch: '**/smoke-critical.spec.ts',
      retries: 1,
      use: { ...chromium, viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'layout-mobile-390',
      testMatch: '**/layout-bugs-fast.spec.ts',
      retries: 0,
      use: { ...chromium, viewport: { width: 390, height: 844 } },
    },
    {
      name: 'layout-desktop-1280',
      testMatch: '**/layout-bugs-fast.spec.ts',
      retries: 0,
      use: { ...chromium, viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: fixtureCommand(quickPort),
    port: quickPort,
    reuseExistingServer: false,
    env: fixtureEnv(quickPort, {
      FIXTURE_MODE: '1',
    }),
    timeout: 30_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
