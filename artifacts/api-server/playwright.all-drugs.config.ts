import { defineConfig, devices } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, fixtureBaseUrl, fixtureWebServer } = require('./playwright.local-config.cjs');
const allDrugsPort = LOCAL_DEV_CONFIG.fixturePorts.allDrugs;
const chromium = devices['Desktop Chrome'];
const parsedWorkers = Number(process.env.ALL_DRUG_WORKERS ?? 2);
const workers = Number.isFinite(parsedWorkers) && parsedWorkers > 0 ? Math.floor(parsedWorkers) : 2;
const includeTablet = ['1', 'true', 'yes', 'all'].includes((process.env.ALL_DRUG_EXHAUSTIVE_PROJECTS ?? '').trim().toLowerCase());
const baseURL = fixtureBaseUrl(LOCAL_DEV_CONFIG.fixtureUrls.allDrugs);
const projects = [
  { name: 'mobile-390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
  ...(includeTablet ? [{ name: 'tablet-768', use: { ...chromium, viewport: { width: 768, height: 1024 } } }] : []),
  { name: 'desktop-1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/all-drugs-layout.spec.ts',
  globalSetup: './tests/assert-fixture-identity.mjs',
  fullyParallel: true,
  workers,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-all-drugs' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects,
  webServer: fixtureWebServer(allDrugsPort, { FIXTURE_MODE: '1' }),
});
