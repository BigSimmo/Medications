import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guideServerScript = path.join(__dirname, 'tests/serve-drug-guide.mjs');
const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());

export default defineConfig({
  testDir: './tests',
  testMatch: hasDatabaseUrl ? '**/smoke.spec.ts' : '**/live-db-missing.spec.ts',
  fullyParallel: true,
  workers: 2,
  retries: 1,
  timeout: 30_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-live' }],
  ],
  reportSlowTests: { max: 5, threshold: 3_000 },
  use: {
    baseURL: 'http://localhost:19556',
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
  webServer: hasDatabaseUrl
    ? [
        {
          // Live API server, used only when DATABASE_URL is explicitly set.
          command: `"${process.execPath}" "${path.join(__dirname, 'dev.mjs')}"`,
          port: 8080,
          reuseExistingServer: false,
          env: { PORT: '8080' },
          timeout: 30_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
        {
          command: `"${process.execPath}" "${guideServerScript}"`,
          port: 19556,
          reuseExistingServer: false,
          env: {
            PORT: '19556',
            API_UPSTREAM: 'http://localhost:8080',
          },
          timeout: 15_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
      ]
    : undefined,
});
