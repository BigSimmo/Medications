import { expect, test } from '@playwright/test';
import { ensurePaletteOpen, goHome, loadDrug, loadDrugBySearch, openPalette } from './smoke-helpers';

test.describe('Critical smoke', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('app identity, palette, first drug load, and search load work', async ({ page }) => {
    await goHome(page);

    await openPalette(page);
    const items = page.locator('#paletteList .nav-item');
    await items.first().waitFor({ state: 'visible', timeout: 15_000 });
    expect(await items.count()).toBeGreaterThan(0);

    await items.first().click();
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('.stat-item').first()).toBeVisible();

    await loadDrugBySearch(page, 'acamprosate');
    await expect(page.locator('.hero-name')).toContainText(/acamprosate/i);
  });

  test('medication data load failure shows production-safe reload state', async ({ page }) => {
    await page.route('**/api/drugs/categories', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Fixture medication index unavailable' }),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('.app-state--error')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.app-state-title')).toHaveText('Medication data unavailable');
    await expect(page.locator('.app-state-message')).toHaveText(
      'The medication database could not be loaded. Check your connection and try again.',
    );
    await expect(page.locator('#reloadMedicationData')).toHaveText('Reload');
    await expect(page.locator('html')).toHaveAttribute('data-drug-guide-ready', 'false');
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
    await expect(page.locator('#ppClear')).toHaveAttribute('type', 'button');
    await expect(page.locator('#ppApply')).toHaveAttribute('type', 'button');
    await page.locator('#ppScr').fill('121');
    await page.locator('#ppApply').click();

    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#patientBtnText')).toContainText('SCr 121');
    await expect(page.locator('.pc-row-egfr').first()).toBeAttached();
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx'))).toBeNull();
  });

  test('source badges, patient why-matched text, prescribing check copy, and recent dedupe render', async ({ page }) => {
    await goHome(page);
    await loadDrugBySearch(page, 'bupropion');
    await loadDrugBySearch(page, 'acamprosate');

    await expect(page.locator('.source-status-card')).toContainText('Source-reviewed entry');

    await ensurePaletteOpen(page);
    await expect(page.locator('#recentGroup .recent-items')).toContainText(/bupropion/i);
    await expect(page.locator('#recentGroup .recent-items')).not.toContainText(/acamprosate/i);
    await page.locator('#paletteInput').fill('acamprosate');
    const acamprosateResult = page.locator('#paletteList .cat-group .nav-item:visible').filter({ hasText: /acamprosate/i }).first();
    await expect(acamprosateResult.locator('.nav-source-badge')).toContainText('High confidence');
    await acamprosateResult.click();
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

    await page.locator('#patientBtn').click();
    await page.locator('#ppScr').fill('121');
    await page.locator('#ppApply').click();
    await expect(page.locator('#patientAlertBanner')).toBeVisible();
    await expect(page.locator('#patientAlertBanner .pa-why').first()).toContainText('Why matched');
    await expect(page.locator('#patientAlertBanner .pa-row-ref').first()).toContainText('Source row:');

    await expect(page.locator('.quick-prescribing-launch')).toContainText('Quick prescribing');
    await page.locator('.quick-prescribing-launch [data-action="open-quick-prescribing"]').click();
    await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'false');
    const payload = await page.locator('#quickPrescribingHeader .quick-prescribing-copy-card').getAttribute('data-copy-text');
    expect(payload).toContain('Acamprosate - Prescribing check');
    expect(payload).toContain('Source status: Source-reviewed entry');
    expect(payload).toContain('Patient-context matches:');
    expect(payload).toContain('Review full sections before prescribing.');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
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
