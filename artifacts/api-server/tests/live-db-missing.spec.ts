import { test } from '@playwright/test';

test('live database E2E skipped because DATABASE_URL is not set', () => {
  test.skip(true, 'Set DATABASE_URL to run live API/database Playwright tests.');
});
