import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guideServerScript = path.join(__dirname, 'tests/serve-drug-guide.mjs');
const chromium = devices['Desktop Chrome'];
const parsedWorkers = Number(process.env.ALL_DRUG_WORKERS ?? 4);
const workers = Number.isFinite(parsedWorkers) && parsedWorkers > 0 ? Math.floor(parsedWorkers) : 4;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/all-drugs-layout.spec.ts',
  fullyParallel: true,
  workers,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-all-drugs' }],
  ],
  use: {
    baseURL: 'http://localhost:19559',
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
    command: `"${process.execPath}" "${guideServerScript}"`,
    port: 19559,
    reuseExistingServer: false,
    env: {
      PORT: '19559',
      FIXTURE_MODE: '1',
    },
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
