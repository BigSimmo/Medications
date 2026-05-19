import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureCommand, fixtureEnv } = require('./playwright.local-config.cjs');
const smokePort = LOCAL_DEV_CONFIG.fixturePorts.smoke;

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
    baseURL: LOCAL_DEV_CONFIG.fixtureUrls.smoke,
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
  webServer: {
    // Fixture HTML + API server. This is the default Playwright path so local
    // smoke tests do not require DATABASE_URL.
    command: fixtureCommand(smokePort),
    port: smokePort,
    reuseExistingServer: false,
    env: fixtureEnv(smokePort, {
      FIXTURE_MODE: '1',
    }),
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
