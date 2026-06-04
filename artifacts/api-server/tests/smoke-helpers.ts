import { expect, type Page } from '@playwright/test';

export async function waitForGuideReady(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-drug-guide-ready', 'true', { timeout: 30_000 });
}

export async function openCompareFromHash(page: Page, hash: string, expectedDrugCount: number): Promise<void> {
  await page.goto(hash, { waitUntil: 'domcontentloaded' });
  await waitForGuideReady(page);
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expect(page.locator('#compareTable .cv-drug-header')).toHaveCount(expectedDrugCount, { timeout: 15_000 });
}

/** Navigate to root and wait for the palette button to be ready. */
export async function goHome(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Clinical Drug Guide/);
  await expect(page.locator('html')).toHaveAttribute('data-project-id', 'medications');
  await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });
  await waitForGuideReady(page);
}

export async function openPalette(page: Page): Promise<void> {
  await waitForGuideReady(page);
  const palette = page.locator('#palette');
  if ((await palette.getAttribute('aria-hidden')) !== 'false') {
    await page.locator('#paletteBtn').click();
  }
  await expect(palette).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Open the command palette and wait for drug list to load.
 * Handles the case where the palette is already open.
 */
export async function ensurePaletteOpen(page: Page): Promise<void> {
  await openPalette(page);
}

/**
 * Load the drug at `index` from the unfiltered palette list on a fresh page.
 * For subsequent loads on the same page use `loadDrugBySearch`.
 */
export async function loadDrug(page: Page, index: number): Promise<void> {
  await ensurePaletteOpen(page);
  const item = page.locator('#paletteList .nav-item').nth(index);
  await item.waitFor({ state: 'visible', timeout: 10_000 });
  await item.click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  await page.locator('.section-head').first().waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Search for a drug by name and click the first visible category result.
 */
export async function loadDrugBySearch(page: Page, searchTerm: string): Promise<void> {
  await ensurePaletteOpen(page);
  await page.locator('#paletteInput').fill(searchTerm);
  await expect(page.locator('#paletteFooterCount')).toContainText(' of ');
  const first = page.locator('#paletteList .cat-group .nav-item:visible').first();
  await first.waitFor({ state: 'visible', timeout: 10_000 });
  await first.click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.hero-name')).toContainText(searchTerm, {
    ignoreCase: true,
    timeout: 15_000,
  });
}
