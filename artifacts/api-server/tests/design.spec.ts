import { expect, test, type Page, type TestInfo } from '@playwright/test';

const pageErrors = new WeakMap<Page, string[]>();

async function loadDrug(page: Page, slug = 'acamprosate'): Promise<void> {
  await page.goto(`/#${slug}`);
  await expect(page.locator('.hero-name')).toContainText(slug.replace(/-/g, ' '), {
    ignoreCase: true,
    timeout: 15_000,
  });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
}

async function openPalette(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });
  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
}

async function expectNoPageOverflow(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const docWidth = document.documentElement.scrollWidth;
    const bodyWidth = document.body.scrollWidth;
    const main = document.getElementById('main') as HTMLElement | null;
    const mainWidth = main?.scrollWidth ?? 0;
    const visibleFixed = Array.from(document.querySelectorAll<HTMLElement>('#palette.open #palettePanel, #patientPanel.open #patientPanelContent, #compareView.open, .compare-bar.visible'))
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          selector: el.id ? `#${el.id}` : `.${Array.from(el.classList).join('.')}`,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
        };
      });
    return { viewportWidth, docWidth, bodyWidth, mainWidth, visibleFixed };
  });

  expect(result.docWidth, `${context}: document width`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.bodyWidth, `${context}: body width`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.mainWidth, `${context}: main width`).toBeLessThanOrEqual(result.viewportWidth + 1);
  for (const box of result.visibleFixed) {
    expect(box.left, `${context}: ${box.selector} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${box.selector} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
  }
}

async function expectVisibleSurfaceIntegrity(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const selectors = [
      '.hero',
      '.hero-name',
      '.hero-right',
      '.stats-inner',
      '.section-nav-wrap',
      '.sections',
      '.section',
      '.quick-card',
    ];
    return selectors.map((selector) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return { selector, found: false, width: 0, height: 0 };
      const rect = el.getBoundingClientRect();
      return {
        selector,
        found: true,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
  });

  for (const item of result) {
    expect(item.found, `${item.selector} exists`).toBe(true);
    expect(item.width, `${item.selector} has width`).toBeGreaterThan(0);
    expect(item.height, `${item.selector} has height`).toBeGreaterThan(0);
  }
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  pageErrors.set(page, errors);
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  const errors = pageErrors.get(page) ?? [];
  await expectNoPageOverflow(page, `${testInfo.project.name} after ${testInfo.title}`);
  expect(errors, `${testInfo.project.name}: browser console/page errors`).toEqual([]);
});

test('app loads, command palette searches, selects, and closes cleanly', async ({ page }) => {
  await openPalette(page);
  await page.locator('#paletteInput').fill('acamprosate');
  await expect(page.locator('#paletteFooterCount')).toContainText(' of ');
  await page.locator('#paletteList .cat-group .nav-item:visible').first().click();

  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');
  await expectVisibleSurfaceIntegrity(page);
  await expectNoPageOverflow(page, 'palette workflow');
});

test('patient panel opens, fits the viewport, traps Tab, and closes', async ({ page }) => {
  await loadDrug(page);
  await page.locator('#patientBtn').click();

  const panel = page.locator('#patientPanel');
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#patientPanelContent')).toBeVisible();
  await page.waitForFunction(() => {
    const el = document.getElementById('patientPanelContent');
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= window.innerWidth + 1;
  });

  const fit = await page.locator('#patientPanelContent').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  });
  expect(fit.left).toBeGreaterThanOrEqual(-1);
  expect(fit.right).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.top).toBeGreaterThanOrEqual(-1);
  expect(fit.bottom).toBeLessThanOrEqual(fit.viewportHeight + 1);

  await page.keyboard.press('Tab');
  const focusInside = await page.evaluate(() => document.getElementById('patientPanel')?.contains(document.activeElement));
  expect(focusInside).toBe(true);

  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
});

test('patient context validates inputs, applies chips, and highlights from structured metadata', async ({ page }) => {
  await page.goto('/#acamprosate');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');

  await page.locator('#patientBtn').click();
  await page.locator('#ppAge').fill('999');
  await expect(page.locator('#ppValidation')).toBeVisible();
  await expect(page.locator('#ppApply')).toBeDisabled();

  await page.locator('#ppAge').fill('72');
  await page.locator('#ppScr').fill('121');
  await page.locator('#ppApply').click();

  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientBtn')).toHaveClass(/has-context/);
  const alertBanner = page.locator('#patientAlertBanner');
  await expect(alertBanner).toBeVisible();
  await expect(alertBanner.locator('.pa-marker')).toBeVisible();
  await expect(alertBanner.locator('.pa-summary-item').first()).toBeVisible();
  await expect(alertBanner.locator('.pa-section-link').first()).toBeVisible();
  const alertFit = await alertBanner.evaluate((el) => {
    const banner = el.getBoundingClientRect();
    const region = document.getElementById('patientAlertRegion')?.getBoundingClientRect();
    const nav = document.querySelector('.section-nav-wrap')?.getBoundingClientRect();
    const action = el.querySelector('.pa-section-link')?.getBoundingClientRect();
    const mainContent = el.querySelector('.pa-main')?.getBoundingClientRect();
    const main = document.getElementById('main')?.getBoundingClientRect();
    const stats = document.querySelector('.stats-inner')?.getBoundingClientRect();
    const statsBar = document.querySelector('.stats-bar')?.getBoundingClientRect();
    const legacyCount = document.querySelectorAll('.pa-icon, .pa-body, .pa-list, .pa-links').length;
    const gapNavToAlert = nav ? banner.top - nav.bottom : null;
    const gapAlertToStats = statsBar ? statsBar.top - banner.bottom : null;
    return {
      bannerLeft: Math.round(banner.left),
      bannerRight: Math.round(banner.right),
      bannerWidth: Math.round(banner.width),
      bannerCenter: Math.round(banner.left + banner.width / 2),
      regionTop: region ? Math.round(region.top) : null,
      regionBottom: region ? Math.round(region.bottom) : null,
      navBottom: nav ? Math.round(nav.bottom) : null,
      statsBarTop: statsBar ? Math.round(statsBar.top) : null,
      gapNavToAlert: gapNavToAlert == null ? null : Math.round(gapNavToAlert),
      gapAlertToStats: gapAlertToStats == null ? null : Math.round(gapAlertToStats),
      mainCenter: main ? Math.round(main.left + main.width / 2) : null,
      statsLeft: stats ? Math.round(stats.left) : null,
      mainContentRight: mainContent ? Math.round(mainContent.right) : null,
      actionLeft: action ? Math.round(action.left) : null,
      actionRight: action ? Math.round(action.right) : null,
      legacyCount,
      viewportWidth: window.innerWidth,
    };
  });
  expect(alertFit.legacyCount, 'patient alert should not render legacy list/card markup').toBe(0);
  expect(alertFit.bannerLeft, 'patient alert left edge').toBeGreaterThanOrEqual(-1);
  expect(alertFit.bannerRight, 'patient alert right edge').toBeLessThanOrEqual(alertFit.viewportWidth + 1);
  expect(alertFit.bannerWidth, 'patient alert should read as a content strip, not a narrow centered card').toBeGreaterThanOrEqual(Math.min(alertFit.viewportWidth - 36, 860));
  expect(alertFit.gapNavToAlert, 'patient alert should not attach to section nav').toBeGreaterThan(0);
  expect(alertFit.gapAlertToStats, 'patient alert should not attach to stats row').toBeGreaterThan(0);
  expect(
    Math.abs((alertFit.gapNavToAlert ?? 0) - (alertFit.gapAlertToStats ?? 0)),
    'patient alert top and bottom spacing should be balanced',
  ).toBeLessThanOrEqual(3);
  if (alertFit.statsBarTop != null) {
    expect(alertFit.statsBarTop, 'stats row should sit after patient alert region').toBeGreaterThanOrEqual(alertFit.regionBottom ?? 0);
  }
  if (alertFit.mainCenter != null) {
    expect(Math.abs(alertFit.bannerCenter - alertFit.mainCenter), 'patient alert centered within main content').toBeLessThanOrEqual(3);
  }
  if (alertFit.statsLeft != null && alertFit.viewportWidth >= 700) {
    expect(Math.abs(alertFit.bannerLeft - alertFit.statsLeft), 'patient alert should align with stats/content strip').toBeLessThanOrEqual(24);
  }
  expect(alertFit.actionLeft, 'patient alert action left edge').toBeGreaterThanOrEqual(alertFit.bannerLeft - 1);
  expect(alertFit.actionRight, 'patient alert action right edge').toBeLessThanOrEqual(alertFit.bannerRight + 1);
  if (alertFit.actionLeft != null && alertFit.mainContentRight != null && alertFit.viewportWidth >= 700) {
    expect(alertFit.actionLeft - alertFit.mainContentRight, 'patient alert action should not detach from the clinical summary').toBeLessThanOrEqual(360);
  }
  await expect(page.locator('.pc-row-egfr').first()).toBeAttached();

  await page.locator('#patientBtn').click();
  await expect(page.locator('#ppActiveChips')).toContainText('72 years');
  await expect(page.locator('#ppActiveChips')).toContainText('SCr 121');
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
});

test('drug detail layout keeps hero, stats, sections, and section nav usable', async ({ page }) => {
  await loadDrug(page);
  await expectVisibleSurfaceIntegrity(page);

  const strip = page.locator('.sec-nav-strip');
  await strip.waitFor({ state: 'visible', timeout: 10_000 });
  await expect(strip.locator('.sec-nav-chip').first()).toBeVisible();

  const nav = await strip.evaluate((el) => ({
    flexWrap: getComputedStyle(el).flexWrap,
    scrollWidth: (el as HTMLElement).scrollWidth,
    clientWidth: (el as HTMLElement).clientWidth,
    overflowX: getComputedStyle(el).overflowX,
    distinctTops: [...new Set(Array.from(el.querySelectorAll('.sec-nav-chip')).map((chip) => Math.round(chip.getBoundingClientRect().top)))],
  }));
  expect(nav.flexWrap).toBe('nowrap');
  expect(nav.scrollWidth).toBeGreaterThanOrEqual(nav.clientWidth);
  expect(['auto', 'scroll']).toContain(nav.overflowX);
  expect(nav.distinctTops.length).toBe(1);
});

test('compare bar and compare modal work on mobile and desktop layouts', async ({ page }) => {
  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expect(page.locator('#compareTable')).toContainText('Acamprosate');
  await expect(page.locator('#compareTable')).toContainText('Bupropion SR');

  const width = page.viewportSize()?.width ?? 1280;
  const compareClassName = await page.locator('#compareView').evaluate((el) => el.className);
  expect(compareClassName).not.toContain('cv-mobile-tabs');

  if (width <= 600) {
    await expect(page.locator('#compareTable .cv-mobile-tabs')).toBeVisible();
    await expect(page.locator('.cv-mobile-tabs')).toHaveCount(1);
    const tabs = page.locator('#compareTable .cv-mobile-tab');
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toBeVisible();
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#compareTable .cv-drug-header:visible')).toHaveCount(1);
  } else {
    await expect(page.locator('.cv-drug-header')).toHaveCount(2);
    const desktopLayout = await page.evaluate(() => ({
      compareClasses: document.getElementById('compareView')?.className ?? '',
      headerColumns: getComputedStyle(document.querySelector('.cv-drug-headers') as HTMLElement).gridTemplateColumns
        .trim()
        .split(/\s+/)
        .filter(Boolean).length,
      statColumns: getComputedStyle(document.querySelector('.cv-stat-row') as HTMLElement).gridTemplateColumns
        .trim()
        .split(/\s+/)
        .filter(Boolean).length,
    }));
    expect(desktopLayout.compareClasses).not.toContain('cv-stacked');
    expect(desktopLayout.compareClasses).not.toContain('cv-mobile-tab-mode');
    expect(desktopLayout.headerColumns).toBe(2);
    expect(desktopLayout.statColumns).toBe(3);
  }

  await page.locator('#compareClose').click();
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#compareBar')).toHaveClass(/visible/);
});
