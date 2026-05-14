import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guideServerScript = path.join(__dirname, 'tests/serve-drug-guide.mjs');

export default defineConfig({
  testDir: './tests',
  testMatch: '**/smoke.spec.ts',
  testIgnore: '**/live-db-missing.spec.ts',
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
    baseURL: 'http://localhost:19558',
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
    command: `"${process.execPath}" "${guideServerScript}"`,
    port: 19558,
    reuseExistingServer: false,
    env: {
      PORT: '19558',
      FIXTURE_MODE: '1',
    },
    timeout: 15_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
