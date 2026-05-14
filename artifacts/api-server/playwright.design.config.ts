import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guideServerScript = path.join(__dirname, 'tests/serve-drug-guide.mjs');

const chromium = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/design.spec.ts',
  fullyParallel: true,
  workers: 2,
  retries: 1,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-design' }],
  ],
  use: {
    baseURL: 'http://localhost:19560',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: '320', use: { ...chromium, viewport: { width: 320, height: 568 } } },
    { name: '375', use: { ...chromium, viewport: { width: 375, height: 812 } } },
    { name: '390', use: { ...chromium, viewport: { width: 390, height: 844 } } },
    { name: '768', use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: '834', use: { ...chromium, viewport: { width: 834, height: 1112 } } },
    { name: '1024', use: { ...chromium, viewport: { width: 1024, height: 768 } } },
    { name: '1280', use: { ...chromium, viewport: { width: 1280, height: 800 } } },
    { name: '1440', use: { ...chromium, viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `"${process.execPath}" "${guideServerScript}"`,
    port: 19560,
    reuseExistingServer: false,
    env: {
      PORT: '19560',
      FIXTURE_MODE: '1',
    },
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
