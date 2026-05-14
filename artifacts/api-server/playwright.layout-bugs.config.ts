import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guideServerScript = path.join(__dirname, 'tests/serve-drug-guide.mjs');
const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/layout-bugs.spec.ts',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 20_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-layout-bugs' }],
  ],
  use: {
    baseURL: 'http://localhost:19561',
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
    command: `"${process.execPath}" "${guideServerScript}"`,
    port: 19561,
    reuseExistingServer: false,
    env: {
      PORT: '19561',
      FIXTURE_MODE: '1',
    },
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
