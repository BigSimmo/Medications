import { expect, test } from '@playwright/test';
import { ensurePaletteOpen, goHome, loadDrug, loadDrugBySearch } from './smoke-helpers';

test.describe('Critical smoke', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('app identity, palette, first drug load, and search load work', async ({ page }) => {
    await goHome(page);

    await page.locator('#paletteBtn').click();
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
    const items = page.locator('#paletteList .nav-item');
    await items.first().waitFor({ state: 'visible', timeout: 15_000 });
    expect(await items.count()).toBeGreaterThan(0);

    await items.first().click();
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('.stat-item').first()).toBeVisible();

    await loadDrugBySearch(page, 'acamprosate');
    await expect(page.locator('.hero-name')).toContainText(/acamprosate/i);
  });

  test('malformed hash fragments do not crash initial rendering', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/#%E0%A4%A');

    await page.locator('.hero-name').waitFor({ state: 'visible', timeout: 15_000 });
    await expect(page.locator('.stat-item').first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('patient renal context highlights rows without persisting patient-like data', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    await page.locator('#patientBtn').click();
    await page.locator('#ppScr').fill('121');
    await page.locator('#ppApply').click();

    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#patientBtnText')).toContainText('SCr 121');
    await expect(page.locator('.pc-row-egfr').first()).toBeAttached();
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx'))).toBeNull();
  });

  test('comparison opens for two medicines and renders content', async ({ page }) => {
    await goHome(page);

    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();
    await loadDrugBySearch(page, 'bupropion');
    await page.locator('#compareToggleBtn').click();

    const compareBtn = page.locator('#compareViewBtn');
    await expect(compareBtn).not.toBeDisabled();
    await compareBtn.click();

    await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#cvCount')).toContainText('2');
    await expect(page.locator('#compareTable')).not.toBeEmpty();
  });

  test('palette can still be opened directly for search results', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);
    await page.locator('#paletteInput').fill('acamprosate');
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');
    await expect(page.locator('#paletteList .cat-group .nav-item:visible').first()).toBeVisible();
  });
});
