import { expect, test, type Page, type TestInfo } from '@playwright/test';

const pageErrors = new WeakMap<Page, string[]>();

interface RectInfo {
  bottom: number;
  height: number;
  left: number;
  right: number;
  top: number;
  width: number;
}

async function loadDrug(page: Page, slug: string): Promise<void> {
  await page.goto(`/#${slug}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-drug-guide-ready', 'true', { timeout: 15_000 });
  await expect(page.locator('.hero-name')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  });
}

async function expectNoPageOverflow(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const visibleFixed = Array.from(
      document.querySelectorAll<HTMLElement>(
        '#palette.open #palettePanel, #patientPanel.open #patientPanelContent, #compareView.open, .compare-bar.visible',
      ),
    ).map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        selector: el.id ? `#${el.id}` : `.${Array.from(el.classList).join('.')}`,
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
      };
    });

    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      mainWidth: document.getElementById('main')?.scrollWidth ?? 0,
      visibleFixed,
    };
  });

  expect(result.documentWidth, `${context}: document overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.bodyWidth, `${context}: body overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.mainWidth, `${context}: main overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  for (const box of result.visibleFixed) {
    expect(box.left, `${context}: ${box.selector} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${box.selector} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
    expect(box.width, `${context}: ${box.selector} width`).toBeGreaterThan(0);
  }
}

async function expectCoreSurfacesSane(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const rectOf = (selector: string): (RectInfo & { selector: string }) | { selector: string; missing: true } => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return { selector, missing: true };
      const rect = el.getBoundingClientRect();
      return {
        selector,
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    };

    const viewportWidth = window.innerWidth;
    const surfaces = [
      rectOf('.hero'),
      rectOf('.hero-name'),
      rectOf(viewportWidth <= 768 ? '#mobileClinicalDock' : '.section-nav-wrap'),
      rectOf('.stats-bar'),
      rectOf(viewportWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief'),
      rectOf('.sections'),
      rectOf('.quick-prescribing-launch'),
    ];

    return {
      viewportWidth,
      surfaces,
    };
  });

  for (const surface of result.surfaces) {
    expect('missing' in surface, `${context}: ${surface.selector} exists`).toBe(false);
    if ('missing' in surface) continue;
    expect(surface.width, `${context}: ${surface.selector} has width`).toBeGreaterThan(0);
    expect(surface.height, `${context}: ${surface.selector} has height`).toBeGreaterThan(0);
    expect(surface.left, `${context}: ${surface.selector} left edge`).toBeLessThanOrEqual(result.viewportWidth);
    expect(surface.right, `${context}: ${surface.selector} right edge`).toBeGreaterThanOrEqual(0);
  }
}

async function expectHeroTextAndControlsFit(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const rect = (selector: string): (RectInfo & {
      clientWidth: number;
      scrollWidth: number;
      selector: string;
      text: string;
    }) | null => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return {
        selector,
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        left: Math.round(box.left),
        right: Math.round(box.right),
        width: Math.round(box.width),
        height: Math.round(box.height),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        text: el.textContent?.trim() ?? '',
      };
    };
    const intersects = (a: RectInfo | null, b: RectInfo | null): boolean => {
      if (!a || !b) return false;
      return !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
    };
    const heroLeft = rect('.hero-left');
    const heroName = rect('.hero-name');
    const heroEyebrow = rect('.hero-eyebrow');
    const heroClass = rect('.hero-class');
    const heroRight = rect('.hero-right');
    const heroBadge = rect('.hero-badge');
    const heroSchedule = rect('.hero-schedule');
    const compareButton = rect('.hero-compare-btn');
    const favButton = rect('.fav-btn');
    const currentDrugChip = rect('#currentDrugChip');
    const topActions = rect('.top-actions');

    return {
      currentDrugChip,
      heroClass,
      heroEyebrow,
      heroLeft,
      heroName,
      intersections: {
        nameBadge: intersects(heroName, heroBadge),
        nameCompare: intersects(heroName, compareButton),
        nameFav: intersects(heroName, favButton),
        nameRight: intersects(heroName, heroRight),
        nameSchedule: intersects(heroName, heroSchedule),
        topbarChipActions: intersects(currentDrugChip, topActions),
      },
      viewportWidth: window.innerWidth,
    };
  });

  for (const target of [result.heroLeft, result.heroName, result.heroEyebrow, result.heroClass]) {
    expect(target, `${context}: ${target?.selector ?? 'hero text'} exists`).not.toBeNull();
    if (!target) continue;
    expect(target.scrollWidth, `${context}: ${target.selector} has no internal overflow (${target.text})`).toBeLessThanOrEqual(target.clientWidth + 1);
    expect(target.left, `${context}: ${target.selector} left edge`).toBeGreaterThanOrEqual(-1);
    expect(target.right, `${context}: ${target.selector} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
  }

  expect(result.intersections.nameRight, `${context}: hero title must not intersect hero controls`).toBe(false);
  expect(result.intersections.nameBadge, `${context}: hero title must not intersect hero tag`).toBe(false);
  expect(result.intersections.nameSchedule, `${context}: hero title must not intersect schedule`).toBe(false);
  expect(result.intersections.nameCompare, `${context}: hero title must not intersect compare button`).toBe(false);
  expect(result.intersections.nameFav, `${context}: hero title must not intersect favourite button`).toBe(false);
  expect(result.intersections.topbarChipActions, `${context}: topbar current-drug chip must not intersect actions`).toBe(false);
}

async function waitForPanelFit(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((panelSelector) => {
    const el = document.querySelector(panelSelector);
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.width > 0 && rect.height > 0;
  }, selector);
}

async function applyPatientScr(page: Page, scr: string): Promise<void> {
  await page.locator('#patientBtn').click();
  await page.locator('#ppScr').fill(scr);
  await page.locator('#ppApply').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientAlertBanner')).toBeVisible();
}

async function expectPatientAlertGeometry(page: Page, context: string): Promise<void> {
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  });
  const geometry = await page.locator('#patientAlertBanner').evaluate((el) => {
    const px = (value: number): number => Math.round(value * 100) / 100;
    const rect = (node: Element | null): RectInfo | null => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return {
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        left: Math.round(box.left),
        right: Math.round(box.right),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    };
    const banner = rect(el);
    const region = rect(document.getElementById('patientAlertRegion'));
    const decisionPanel = rect(document.querySelector('.decision-panel'));
    const previousSurface = rect(document.querySelector(window.innerWidth <= 768 ? '.quick-prescribing-launch' : '.drug-stats-strip'));
    const sections = rect(document.querySelector('.sections'));
    const action = rect(el.querySelector('.pa-section-link'));
    const styles = getComputedStyle(el);
    const legacyCount = document.querySelectorAll('.pa-icon, .pa-body, .pa-list, .pa-links').length;
    const alertInDecisionPanel = Boolean(document.querySelector('.decision-panel #patientAlertRegion'));

    return {
      action,
      alertInDecisionPanel,
      banner,
      decisionPanel,
      gapAlertToSections: banner && sections ? px(sections.top - banner.bottom) : null,
      gapPreviousToAlert: banner && previousSurface ? px(banner.top - previousSurface.bottom) : null,
      legacyCount,
      marginBottom: styles.marginBottom,
      marginTop: styles.marginTop,
      region,
      viewportWidth: window.innerWidth,
    };
  });

  expect(geometry.legacyCount, `${context}: no legacy patient alert markup`).toBe(0);
  expect(geometry.banner, `${context}: alert banner exists`).not.toBeNull();
  expect(geometry.region, `${context}: alert region exists`).not.toBeNull();
  expect(geometry.marginTop, `${context}: banner should not own outer top spacing`).toBe('0px');
  expect(geometry.marginBottom, `${context}: banner should not own outer bottom spacing`).toBe('0px');
  if (geometry.alertInDecisionPanel) {
    expect(geometry.decisionPanel, `${context}: alert lives inside decision panel`).not.toBeNull();
    if (geometry.banner && geometry.decisionPanel) {
      expect(geometry.banner.left, `${context}: alert stays inside decision panel left edge`).toBeGreaterThanOrEqual(geometry.decisionPanel.left - 1);
      expect(geometry.banner.right, `${context}: alert stays inside decision panel right edge`).toBeLessThanOrEqual(geometry.decisionPanel.right + 1);
    }
  } else {
    expect(geometry.gapPreviousToAlert, `${context}: alert should not attach to preceding clinical control`).toBeGreaterThan(0);
    expect(geometry.gapAlertToSections, `${context}: alert should not attach to clinical sections`).toBeGreaterThan(0);
    expect(geometry.gapPreviousToAlert, `${context}: alert should not drift away from preceding clinical control`).toBeLessThanOrEqual(
      geometry.viewportWidth >= 1024 ? 72 : 44,
    );
    expect(geometry.gapAlertToSections, `${context}: alert should stay connected to clinical sections`).toBeLessThanOrEqual(32);
    expect(
      Math.abs((geometry.gapPreviousToAlert ?? 0) - (geometry.gapAlertToSections ?? 0)),
      `${context}: alert spacing should stay visually related`,
    ).toBeLessThanOrEqual(geometry.viewportWidth >= 1024 ? 48 : 18);
  }

  if (geometry.banner && geometry.action) {
    expect(geometry.action.left, `${context}: action stays inside alert left edge`).toBeGreaterThanOrEqual(geometry.banner.left - 1);
    expect(geometry.action.right, `${context}: action stays inside alert right edge`).toBeLessThanOrEqual(geometry.banner.right + 1);
  }
  if (geometry.banner && geometry.viewportWidth <= 430) {
    expect(geometry.banner.width, `${context}: mobile alert remains viewport-contained`).toBeLessThanOrEqual(geometry.viewportWidth - 20);
  }
}

async function expectSectionJumpOpen(page: Page, context: string, targetId: string, trigger: () => Promise<void>): Promise<void> {
  await trigger();
  await page.waitForFunction((id) => {
    const section = document.getElementById(id);
    const head = section?.querySelector<HTMLElement>('.section-head');
    const body = section?.querySelector<HTMLElement>('.section-body');
    const activeChip = document.querySelector<HTMLElement>('.sec-nav-chip[aria-current="true"]');
    return !!section
      && !section.hasAttribute('data-collapsed')
      && head?.getAttribute('aria-expanded') === 'true'
      && (body?.getBoundingClientRect().height ?? 0) > 20
      && activeChip?.dataset.secId === id;
  }, targetId, { timeout: 2_000 });

  const state = await page.evaluate((id) => {
    const collapseAll = document.getElementById('collapseAllBtn');
    const activeChip = document.querySelector<HTMLElement>('.sec-nav-chip[aria-current="true"]');
    return {
      activeCount: document.querySelectorAll('.sec-nav-chip[aria-current="true"]').length,
      activeId: activeChip?.dataset.secId ?? null,
      collapseVisible: collapseAll?.classList.contains('visible') ?? null,
      isSummary: document.getElementById(id)?.classList.contains('summary') ?? false,
    };
  }, targetId);

  expect(state.activeCount, `${context}: one active nav chip`).toBe(1);
  expect(state.activeId, `${context}: active nav chip is target`).toBe(targetId);
  if (!state.isSummary) {
    expect(state.collapseVisible, `${context}: collapse-all visible after section jump`).toBe(true);
  }
}

async function expectStickySurfacesReadable(page: Page, context: string): Promise<void> {
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 520;
  });
  await page.waitForFunction(() => document.getElementById('stickyHeader')?.classList.contains('scrolled'));
  const result = await page.evaluate(() => {
    const surface = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const background = style.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
      const alpha = background.length >= 4 ? background[3] : 1;
      return {
        alpha,
        bottom: Math.round(rect.bottom),
        height: Math.round(rect.height),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
      };
    };
    const appBar = surface('#appBar');
    const header = surface('#stickyHeader');
    const hero = surface('.sticky-header.scrolled .hero');
    const nav = surface(window.innerWidth <= 768 ? '#mobileClinicalDock' : '.section-nav-wrap.scrolled');
    return {
      appBar,
      header,
      hero,
      nav,
      viewportWidth: window.innerWidth,
    };
  });

  for (const [label, box] of Object.entries({
    appBar: result.appBar,
    header: result.header,
    hero: result.hero,
    nav: result.nav,
  })) {
    expect(box, `${context}: ${label} exists in scrolled state`).not.toBeNull();
    if (!box) continue;
    expect(box.left, `${context}: ${label} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${label} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
    expect(box.height, `${context}: ${label} has usable height`).toBeGreaterThan(0);
    if (!(label === 'nav' && result.viewportWidth <= 768)) {
      expect(box.alpha, `${context}: ${label} background should be near-solid`).toBeGreaterThanOrEqual(0.96);
    }
  }

}

async function expectScrollTopSafe(page: Page, context: string): Promise<void> {
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = main.scrollHeight;
  });
  await expect(page.locator('#scrollTopBtn')).toBeVisible();
  const result = await page.evaluate(() => {
    const button = document.getElementById('scrollTopBtn')?.getBoundingClientRect();
    const guide = document.querySelector<HTMLElement>('[data-action="open-user-guide"]')?.getBoundingClientRect();
    const footer = document.querySelector<HTMLElement>('.clinical-footer')?.getBoundingClientRect();
    const compare = document.getElementById('compareBar')?.getBoundingClientRect();
    const overlaps = (a?: DOMRect, b?: DOMRect) =>
      !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      button: button
        ? {
            bottom: Math.round(button.bottom),
            left: Math.round(button.left),
            right: Math.round(button.right),
            top: Math.round(button.top),
          }
        : null,
      overlapsCompare: overlaps(button, compare),
      overlapsFooterGuide: overlaps(button, guide),
      overlapsFooter: overlaps(button, footer),
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    };
  });

  expect(result.button, `${context}: scroll-to-top button exists`).not.toBeNull();
  if (!result.button) return;
  expect(result.button.right, `${context}: scroll-to-top right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.button.bottom, `${context}: scroll-to-top bottom edge`).toBeLessThanOrEqual(result.viewportHeight + 1);
  expect(result.overlapsCompare, `${context}: scroll-to-top should not overlap compare tray`).toBe(false);
  expect(result.overlapsFooterGuide, `${context}: scroll-to-top should not overlap user guide button`).toBe(false);
  if (result.viewportWidth >= 1024) {
    expect(result.overlapsFooter, `${context}: desktop scroll-to-top should not cover footer text`).toBe(false);
  }
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  await page.addInitScript(() => window.localStorage.clear());
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  pageErrors.set(page, errors);
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  await expectNoPageOverflow(page, `${testInfo.project.name} ${testInfo.title}`);
  expect(pageErrors.get(page) ?? [], `${testInfo.project.name}: browser console/page errors`).toEqual([]);
});

test('critical drug page surfaces and patient alert remain stable', async ({ page }, testInfo) => {
  const context = testInfo.project.name;

  await loadDrug(page, 'acamprosate');
  await expectCoreSurfacesSane(page, `${context} acamprosate`);
  await expectStickySurfacesReadable(page, `${context} sticky surfaces`);

  await applyPatientScr(page, '121');
  await expectPatientAlertGeometry(page, `${context} patient alert`);
  await page.locator('.pa-section-link').first().click();
  await expect(page.locator('.section').filter({ hasText: 'Contraindications' }).first()).toBeVisible();
});

test('critical overlays stay viewport-contained', async ({ page }, testInfo) => {
  const context = testInfo.project.name;
  await loadDrug(page, 'acamprosate');

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#paletteTaskChips .palette-task-chip')).toHaveCount(6);
  await expect(page.locator('#paletteTaskChips .palette-task-chip.active')).toContainText('All');
  await expect(page.locator('#palette .clinical-task-chip')).toHaveCount(0);
  await expectNoPageOverflow(page, `${context} palette open`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await waitForPanelFit(page, '#patientPanelContent');
  await expectNoPageOverflow(page, `${context} patient panel open`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');

  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expectNoPageOverflow(page, `${context} compare open`);
  await expect(page.locator('#compareClose')).toBeVisible();
  await page.locator('#compareClose').click();
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');
});

test('critical navigation and long-name hero controls remain usable', async ({ page }, testInfo) => {
  const context = testInfo.project.name;

  await loadDrug(page, 'acamprosate');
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
    const targetChip = page.locator('.sec-nav-chip[data-sec-type="dose"]').first();
    await targetChip.waitFor({ state: 'visible', timeout: 5_000 });
    const targetId = await targetChip.getAttribute('data-sec-id');
    expect(targetId, `${context}: dose navigator target exists`).toBeTruthy();
    await expectSectionJumpOpen(page, `${context}: section nav chip`, targetId as string, async () => {
      await targetChip.click();
    });
  }

  await loadDrug(page, 'buprenorphine-naloxone');
  await expectHeroTextAndControlsFit(page, `${context} buprenorphine-naloxone`);
  await expectScrollTopSafe(page, `${context} scroll top`);
});
