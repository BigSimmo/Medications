import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function expectNoAxeViolations(page: Page, label: string, include?: string): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 4),
  }));
  expect(violations, `${label}: axe violations`).toEqual([]);
}

async function expectNoPageOverflow(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    mainWidth: document.getElementById('main')?.scrollWidth ?? 0,
    viewportWidth: window.innerWidth,
  }));
  expect(result.documentWidth, `${label}: document overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.bodyWidth, `${label}: body overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.mainWidth, `${label}: main overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
}

async function expectDialogOpenAndFocused(page: Page, dialogSelector: string, label: string): Promise<void> {
  await expect(page.locator(dialogSelector)).toHaveAttribute('aria-hidden', 'false');
  let focusInside = await page.evaluate((selector) => {
    const dialog = document.querySelector(selector);
    return !!dialog && dialog.contains(document.activeElement);
  }, dialogSelector);
  if (!focusInside) {
    await page.keyboard.press('Tab');
    focusInside = await page.evaluate((selector) => {
      const dialog = document.querySelector(selector);
      return !!dialog && dialog.contains(document.activeElement);
    }, dialogSelector);
  }
  expect(focusInside, `${label}: focus remains inside dialog after keyboard navigation`).toBe(true);
}

async function expectFocusReturnsAfterClose(
  page: Page,
  launcherSelector: string,
  dialogSelector: string,
  close: () => Promise<void>,
  label: string,
): Promise<void> {
  await close();
  await expect(page.locator(dialogSelector)).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator(launcherSelector).first(), `${label}: focus returns to launcher`).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.clear());
});

test('medication page and command palette pass axe and dialog focus checks', async ({ page }, testInfo) => {
  const label = testInfo.project.name;
  await page.goto('/#acamprosate');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');
  await expectNoPageOverflow(page, `${label} medication page`);
  await expectNoAxeViolations(page, `${label} medication page`);

  await page.locator('#paletteBtn').click();
  await expectDialogOpenAndFocused(page, '#palette', `${label} palette`);
  await expectNoPageOverflow(page, `${label} palette`);
  await expectNoAxeViolations(page, `${label} palette`, '#palette');
  await expectFocusReturnsAfterClose(page, '#paletteBtn', '#palette', async () => {
    await page.keyboard.press('Escape');
  }, `${label} palette`);
});

test('clinical overlays pass axe, stay contained, and return focus', async ({ page }, testInfo) => {
  const label = testInfo.project.name;
  await page.goto('/#acamprosate');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');

  await page.locator('#patientBtn').click();
  await expectDialogOpenAndFocused(page, '#patientPanel', `${label} patient panel`);
  await expectNoPageOverflow(page, `${label} patient panel`);
  await expectNoAxeViolations(page, `${label} patient panel`, '#patientPanel');
  await expectFocusReturnsAfterClose(page, '#patientBtn', '#patientPanel', async () => {
    await page.keyboard.press('Escape');
  }, `${label} patient panel`);

  await page.locator('#favouritesBtn').click();
  await expectDialogOpenAndFocused(page, '#favouritesPanel', `${label} favourites`);
  await expectNoPageOverflow(page, `${label} favourites`);
  await expectNoAxeViolations(page, `${label} favourites`, '#favouritesPanel');
  await expectFocusReturnsAfterClose(page, '#favouritesBtn', '#favouritesPanel', async () => {
    await page.locator('#favouritesBackdrop').click({ position: { x: 4, y: 4 } });
  }, `${label} favourites`);

  const quickPrescribingLauncher = '[data-action="open-quick-prescribing"]';
  await expect(page.locator(quickPrescribingLauncher).first()).toBeVisible({ timeout: 15_000 });
  await page.locator(quickPrescribingLauncher).first().click();
  await expectDialogOpenAndFocused(page, '#quickPrescribingPanel', `${label} quick prescribing`);
  await expectNoPageOverflow(page, `${label} quick prescribing`);
  await expectNoAxeViolations(page, `${label} quick prescribing`, '#quickPrescribingPanel');
  await expectFocusReturnsAfterClose(page, quickPrescribingLauncher, '#quickPrescribingPanel', async () => {
    await page.locator('#quickPrescribingBackdrop').click({ position: { x: 4, y: 4 } });
  }, `${label} quick prescribing`);

  await page.locator('[data-action="open-user-guide"]').last().click();
  await expectDialogOpenAndFocused(page, '#userGuidePanel', `${label} user guide`);
  await expectNoPageOverflow(page, `${label} user guide`);
  await expectNoAxeViolations(page, `${label} user guide`, '#userGuidePanel');
  await expectFocusReturnsAfterClose(page, '[data-action="open-user-guide"]', '#userGuidePanel', async () => {
    await page.locator('#userGuideClose').click();
  }, `${label} user guide`);
});

test('compare overlay and converter quick reference pass accessibility checks', async ({ page }, testInfo) => {
  const label = testInfo.project.name;
  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expect(page.locator('#compareTable')).toContainText('Acamprosate');
  await expectNoPageOverflow(page, `${label} compare`);
  await expectNoAxeViolations(page, `${label} compare`, '#compareView');
  await page.locator('#compareClose').click();
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');

  await page.goto('/api/converter-quickref');
  await expect(page.locator('main')).toContainText('Converter quick reference');
  await expectNoPageOverflow(page, `${label} converter quick reference`);
  await expectNoAxeViolations(page, `${label} converter quick reference`);
});
