import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { captureBrowserErrors, expectNoUnexpectedBrowserErrors } from './browser-error-helpers';

const pageErrors = new WeakMap<Page, ReturnType<typeof captureBrowserErrors>>();

async function loadDrug(page: Page, slug: string): Promise<void> {
  await page.goto(`/#${slug}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-drug-guide-ready', 'true', { timeout: 15_000 });
  await expect(page.locator('.hero-name')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
}

async function expectNoOverflow(page: Page, context: string): Promise<void> {
  const state = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const fixed = Array.from(
      document.querySelectorAll<HTMLElement>(
        '#palette.open #palettePanel, #patientPanel.open #patientPanelContent, #compareView.open, .compare-bar.visible',
      ),
    ).map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        selector: el.id ? `#${el.id}` : `.${Array.from(el.classList).join('.')}`,
      };
    });
    return {
      bodyWidth: document.body.scrollWidth,
      documentWidth: document.documentElement.scrollWidth,
      fixed,
      mainWidth: document.getElementById('main')?.scrollWidth ?? 0,
      viewportWidth,
    };
  });

  expect(state.documentWidth, `${context}: document overflow`).toBeLessThanOrEqual(state.viewportWidth + 1);
  expect(state.bodyWidth, `${context}: body overflow`).toBeLessThanOrEqual(state.viewportWidth + 1);
  expect(state.mainWidth, `${context}: main overflow`).toBeLessThanOrEqual(state.viewportWidth + 1);
  for (const box of state.fixed) {
    expect(box.left, `${context}: ${box.selector} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${box.selector} right edge`).toBeLessThanOrEqual(state.viewportWidth + 1);
  }
}

async function expectStickyReadable(page: Page, context: string): Promise<void> {
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 520;
  });
  await page.waitForFunction(() => document.getElementById('stickyHeader')?.classList.contains('scrolled'));
  const state = await page.evaluate(() => {
    const read = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const alpha = Number(getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1);
      return { alpha, height: Math.round(rect.height), left: Math.round(rect.left), right: Math.round(rect.right) };
    };
    return {
      hero: read('.sticky-header.scrolled .hero'),
      nav: read('.section-nav-wrap.scrolled'),
      dock: read('#mobileClinicalDock'),
      viewportWidth: window.innerWidth,
    };
  });

  const surfaces = state.viewportWidth <= 768 ? { hero: state.hero, dock: state.dock } : { hero: state.hero, nav: state.nav };
  for (const [label, box] of Object.entries(surfaces)) {
    expect(box, `${context}: ${label} sticky surface exists`).not.toBeNull();
    if (!box) continue;
    if (label !== 'dock') {
      expect(box.alpha, `${context}: ${label} background should be near-solid`).toBeGreaterThanOrEqual(0.96);
    }
    expect(box.height, `${context}: ${label} height`).toBeGreaterThan(0);
    expect(box.left, `${context}: ${label} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${label} right edge`).toBeLessThanOrEqual(state.viewportWidth + 1);
  }
}

async function expectStickyHeaderHeightStable(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(async () => {
    const main = document.getElementById('main');
    const header = document.getElementById('stickyHeader');
    const hero = document.querySelector<HTMLElement>('.hero');
    const name = document.querySelector<HTMLElement>('.hero-name');
    const eyebrow = document.querySelector<HTMLElement>('.hero-eyebrow');
    if (!main || !header || !hero || !name || !eyebrow) {
      return { missing: true, samples: [], transitions: null };
    }
    const readSample = (targetY: number) => ({
      compact: header.classList.contains('scrolled'),
      height: Math.round(header.getBoundingClientRect().height * 100) / 100,
      scrollTop: Math.round(main.scrollTop),
      targetY,
    });
    const samples = [];
    for (const y of [0, 1, 5, 10, 50, 100, 250]) {
      main.scrollTop = y;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      samples.push(readSample(y));
    }
    return {
      missing: false,
      samples,
      transitions: {
        eyebrow: getComputedStyle(eyebrow).transition,
        hero: getComputedStyle(hero).transition,
        name: getComputedStyle(name).transition,
      },
    };
  });

  expect(result.missing, `${context}: sticky header elements exist`).toBe(false);
  const heights = result.samples.map((sample) => sample.height);
  expect(
    Math.max(...heights) - Math.min(...heights),
    `${context}: sticky header height should not resize while scrolling (${JSON.stringify(result.samples)})`,
  ).toBeLessThanOrEqual(2);
  expect(result.samples.some((sample) => sample.compact), `${context}: sticky compact state still activates`).toBe(true);
  expect(result.transitions?.hero, `${context}: hero should not transition padding`).not.toMatch(/padding/i);
  expect(result.transitions?.name, `${context}: title should not transition font sizing`).not.toMatch(/font-size|margin/i);
  expect(result.transitions?.eyebrow, `${context}: eyebrow should not transition font sizing`).not.toMatch(/font-size|margin/i);
}

async function expectCopyIconsDoNotOverlapValues(page: Page, context: string): Promise<void> {
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  });
  await page.locator('.sec-cell').first().scrollIntoViewIfNeeded();
  const state = await page.locator('.sec-cell').first().evaluate((cell) => {
    const copy = cell.querySelector<HTMLElement>('.cell-copy')?.getBoundingClientRect();
    const label = cell.querySelector<HTMLElement>('.sec-cell-label')?.getBoundingClientRect();
    const value = cell.querySelector<HTMLElement>('.sec-cell-value')?.getBoundingClientRect();
    return copy && label && value
      ? {
          copyBottom: Math.round(copy.bottom),
          copyLeft: Math.round(copy.left),
          copyTop: Math.round(copy.top),
          labelBottom: Math.round(label.bottom),
          labelRight: Math.round(label.right),
          valueLeft: Math.round(value.left),
          valueTop: Math.round(value.top),
        }
      : null;
  });
  expect(state, `${context}: section copy geometry exists`).not.toBeNull();
  if (!state) return;
  expect(state.copyTop, `${context}: copy hit target starts in label region`).toBeLessThanOrEqual(state.valueTop);
  expect(state.copyBottom, `${context}: transparent copy hit target should not deeply cover value`).toBeLessThanOrEqual(state.valueTop + 12);
  expect(state.copyLeft, `${context}: copy icon sits near row right edge`).toBeGreaterThan(state.valueLeft);
  expect(state.copyLeft, `${context}: copy icon stays inside label band`).toBeLessThanOrEqual(state.labelRight);
}

async function waitForPanelFit(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((panelSelector) => {
    const el = document.querySelector(panelSelector);
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.width > 0 && rect.height > 0;
  }, selector);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.clear());
  pageErrors.set(page, captureBrowserErrors(page));
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  await expectNoOverflow(page, `${testInfo.project.name} ${testInfo.title}`);
  expectNoUnexpectedBrowserErrors(pageErrors.get(page)!, testInfo.project.name);
});

test('fast daily layout guard covers core page, overlays, navigation, and copy geometry', async ({ page }, testInfo) => {
  const context = testInfo.project.name;
  await loadDrug(page, 'acamprosate');
  await expectNoOverflow(page, `${context} initial`);
  await expectStickyReadable(page, `${context} sticky`);
  await expectStickyHeaderHeightStable(page, `${context} sticky stability`);
  await expectCopyIconsDoNotOverlapValues(page, `${context} copy`);

  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth <= 768) {
    await expect(page.locator('.section-nav-wrap')).toBeHidden();
    await page.locator('#mobileFabButton').click();
    await expect(page.locator('#mobileFabMenu')).toHaveAttribute('aria-hidden', 'false');
    const doseDockItem = page.locator('#mobileFabMenu [data-dock-key="dosing"]');
    await expect(doseDockItem).toBeVisible();
    await doseDockItem.click();
    await expect(page.locator('#mobileClinicalDock [data-dock-key="dosing"]').first()).toHaveAttribute('aria-current', 'page');
  } else {
    const doseChip = page.locator('.sec-nav-chip[data-sec-type="dose"]').first();
    const doseId = await doseChip.getAttribute('data-sec-id');
    expect(doseId, `${context}: dose section target exists`).toBeTruthy();
    await doseChip.click();
    await expect(page.locator(`#${doseId}`)).not.toHaveAttribute('data-collapsed', { timeout: 2_000 });
  }

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expectNoOverflow(page, `${context} palette`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await waitForPanelFit(page, '#patientPanelContent');
  await expectNoOverflow(page, `${context} patient`);
  await page.keyboard.press('Escape');

  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expect(page.locator('#compareTable')).toContainText('Acamprosate');
  await expectNoOverflow(page, `${context} compare`);
});
