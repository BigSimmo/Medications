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

function round(value: number): number {
  return Math.round(value * 100) / 100;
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

    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      surfaces: [
        rectOf('.hero'),
        rectOf('.hero-name'),
        rectOf(window.innerWidth <= 768 ? '#mobileClinicalDock' : '.section-nav-wrap'),
        rectOf('.decision-panel'),
        rectOf(window.innerWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief'),
        rectOf('.quick-prescribing-launch'),
        rectOf('.drug-stats-strip'),
        rectOf('.sections'),
      ],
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
      heroBadge,
      heroClass,
      heroEyebrow,
      heroLeft,
      heroName,
      heroRight,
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

async function applyPatientEgfr(page: Page, egfr: string): Promise<void> {
  await page.locator('#patientBtn').click();
  await page.locator('#ppEgfr').fill(egfr);
  await page.locator('#ppApply').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientAlertBanner')).toBeVisible();
}

async function applyPatientScr(page: Page, scr: string): Promise<void> {
  await page.locator('#patientBtn').click();
  await page.locator('#ppScr').fill(scr);
  await page.locator('#ppApply').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientAlertBanner')).toBeVisible();
}

async function expectStableSectionNavigation(
  page: Page,
  context: string,
  targetId: string,
  trigger: () => Promise<void>,
): Promise<void> {
  await trigger();
  await page.waitForFunction((id) => {
    const section = document.getElementById(id);
    const head = section?.querySelector<HTMLElement>('.section-head');
    const body = section?.querySelector<HTMLElement>('.section-body');
    return !!section
      && !section.hasAttribute('data-collapsed')
      && head?.getAttribute('aria-expanded') === 'true'
      && (body?.getBoundingClientRect().height ?? 0) > 20;
  }, targetId, { timeout: 1_500 });

  const samples = [];
  for (let i = 0; i < 8; i += 1) {
    samples.push(await page.evaluate((id) => {
      const section = document.getElementById(id);
      const head = section?.querySelector<HTMLElement>('.section-head');
      const body = section?.querySelector<HTMLElement>('.section-body');
      const collapseAll = document.getElementById('collapseAllBtn');
      const activeChip = document.querySelector<HTMLElement>('.sec-nav-chip[aria-current="true"]');
      return {
        exists: !!section,
        collapsed: section?.hasAttribute('data-collapsed') ?? null,
        expanded: head?.getAttribute('aria-expanded') ?? null,
        bodyHeight: body ? Math.round(body.getBoundingClientRect().height) : null,
        activeId: activeChip?.dataset.secId ?? null,
        activeCount: document.querySelectorAll('.sec-nav-chip[aria-current="true"]').length,
        collapseVisible: collapseAll?.classList.contains('visible') ?? null,
        isSummary: section?.classList.contains('summary') ?? false,
      };
    }, targetId));
    await page.waitForTimeout(190);
  }

  for (const [index, sample] of samples.entries()) {
    expect(sample.exists, `${context}: sample ${index} target exists`).toBe(true);
    expect(sample.collapsed, `${context}: sample ${index} target must not collapse during navigation`).toBe(false);
    expect(sample.expanded, `${context}: sample ${index} target aria-expanded remains true`).toBe('true');
    expect(sample.bodyHeight ?? 0, `${context}: sample ${index} target body remains open`).toBeGreaterThan(20);
    expect(sample.activeCount, `${context}: sample ${index} has one active nav chip`).toBe(1);
    expect(sample.activeId, `${context}: sample ${index} active nav chip remains on target`).toBe(targetId);
    if (!sample.isSummary) {
      expect(sample.collapseVisible, `${context}: sample ${index} collapse-all remains visible`).toBe(true);
    }
  }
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
    const surfaces = Array.from(
      document.querySelectorAll(
        '.drug-stats-strip, .stats-bar, .quick-prescribing-launch, .sections, .clinical-brief, .section, .drug-support-stack-bottom',
      ),
    )
      .map((surface) => rect(surface))
      .filter((surface): surface is RectInfo => Boolean(surface) && surface.height > 0);
    const previousSurface = banner
      ? surfaces.filter((surface) => surface.bottom <= banner.top + 1).sort((a, b) => b.bottom - a.bottom)[0] ?? null
      : null;
    const nextSurface = banner
      ? surfaces.filter((surface) => surface.top >= banner.bottom - 1).sort((a, b) => a.top - b.top)[0] ?? null
      : null;
    const action = rect(el.querySelector('.pa-section-link'));
    const main = rect(el.querySelector('.pa-main'));
    const styles = getComputedStyle(el);
    const regionStyles = getComputedStyle(document.getElementById('patientAlertRegion') as HTMLElement);
    const legacyCount = document.querySelectorAll('.pa-icon, .pa-body, .pa-list, .pa-links').length;

    return {
      action,
      banner,
      gapAlertToNext: banner && nextSurface ? px(nextSurface.top - banner.bottom) : null,
      gapPreviousToAlert: banner && previousSurface ? px(banner.top - previousSurface.bottom) : null,
      legacyCount,
      main,
      marginBottom: styles.marginBottom,
      marginTop: styles.marginTop,
      region,
      regionPaddingBottom: regionStyles.paddingBottom,
      regionPaddingTop: regionStyles.paddingTop,
      nextSurface,
      previousSurface,
      viewportWidth: window.innerWidth,
    };
  });

  expect(geometry.legacyCount, `${context}: no legacy patient alert markup`).toBe(0);
  expect(geometry.banner, `${context}: alert banner exists`).not.toBeNull();
  expect(geometry.region, `${context}: alert region exists`).not.toBeNull();
  expect(geometry.marginTop, `${context}: banner should not own outer top spacing`).toBe('0px');
  expect(geometry.marginBottom, `${context}: banner should not own outer bottom spacing`).toBe('0px');
  expect(geometry.gapPreviousToAlert, `${context}: alert should not attach to preceding clinical control`).toBeGreaterThan(0);
  expect(geometry.gapAlertToNext, `${context}: alert should not attach to clinical sections`).toBeGreaterThan(0);
  expect(geometry.gapPreviousToAlert, `${context}: alert should not drift away from preceding clinical control`).toBeLessThanOrEqual(
    geometry.viewportWidth >= 1024 ? 72 : 44,
  );
  expect(geometry.gapAlertToNext, `${context}: alert should stay connected to clinical sections`).toBeLessThanOrEqual(32);
  expect(
    Math.abs((geometry.gapPreviousToAlert ?? 0) - (geometry.gapAlertToNext ?? 0)),
    `${context}: patient alert top and bottom spacing should stay visually related`,
  ).toBeLessThanOrEqual(geometry.viewportWidth >= 1024 ? 48 : 18);
  expect(geometry.regionPaddingTop, `${context}: alert region delegates spacing to layout gap`).toBe('0px');
  expect(geometry.regionPaddingBottom, `${context}: alert region delegates spacing to layout gap`).toBe('0px');

  if (geometry.banner && geometry.action) {
    expect(geometry.action.left, `${context}: action stays inside alert left edge`).toBeGreaterThanOrEqual(geometry.banner.left - 1);
    expect(geometry.action.right, `${context}: action stays inside alert right edge`).toBeLessThanOrEqual(geometry.banner.right + 1);
  }
  if (geometry.banner && geometry.viewportWidth <= 430) {
    expect(geometry.banner.left, `${context}: mobile alert remains inside left viewport edge`).toBeGreaterThanOrEqual(0);
    expect(geometry.banner.right, `${context}: mobile alert remains inside right viewport edge`).toBeLessThanOrEqual(
      geometry.viewportWidth,
    );
  }
  if (geometry.main && geometry.action && geometry.viewportWidth >= 700) {
    expect(geometry.action.left - geometry.main.right, `${context}: action should not detach from alert text`).toBeLessThanOrEqual(360);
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

test('patient alert keeps balanced spacing and attached controls', async ({ page }, testInfo) => {
  const cases = [
    { kind: 'egfr', value: '3', slug: 'hydrochlorothiazide' },
    { kind: 'scr', value: '121', slug: 'acamprosate' },
  ];

  for (const testCase of cases) {
    await test.step(testCase.slug, async () => {
      await loadDrug(page, testCase.slug);
      if (testCase.kind === 'scr') await applyPatientScr(page, testCase.value);
      else await applyPatientEgfr(page, testCase.value);
      await expectPatientAlertGeometry(page, `${testInfo.project.name} ${testCase.slug}`);
      const alertLink = page.locator('#patientAlertBanner .pa-section-link').first();
      const targetId = `sec-${await alertLink.getAttribute('data-sec-type')}-${await alertLink.getAttribute('data-sec-idx')}`;
      await alertLink.click();
      await expect(page.locator(`#${targetId}`)).toBeVisible();
    });
  }
});

test('hidden and visible surfaces do not reserve stale space', async ({ page }, testInfo) => {
  await loadDrug(page, 'hydrochlorothiazide');
  const hiddenState = await page.evaluate(() => {
    const region = document.getElementById('patientAlertRegion')?.getBoundingClientRect();
    const banner = document.getElementById('patientAlertBanner')?.getBoundingClientRect();
    const sections = document.querySelector('.sections')?.getBoundingClientRect();
    const previousSurface = Array.from(
      document.querySelectorAll('.drug-stats-strip, .stats-bar, .quick-prescribing-launch, .clinical-brief, .drug-support-stack-bottom'),
    )
      .map((surface) => surface.getBoundingClientRect())
      .filter((surface) => sections && surface.height > 0 && surface.bottom <= sections.top + 1)
      .sort((a, b) => b.bottom - a.bottom)[0];
    return {
      bannerHeight: banner?.height ?? 0,
      gapControlToSections: previousSurface && sections ? Math.round(sections.top - previousSurface.bottom) : null,
      regionHeight: region?.height ?? 0,
    };
  });
  expect(hiddenState.regionHeight, `${testInfo.project.name}: hidden alert region height`).toBe(0);
  expect(hiddenState.bannerHeight, `${testInfo.project.name}: hidden alert banner height`).toBe(0);
  expect(hiddenState.gapControlToSections, `${testInfo.project.name}: hidden alert leaves only normal layout gap`).toBeGreaterThan(0);
  expect(hiddenState.gapControlToSections, `${testInfo.project.name}: hidden alert leaves no stale spacer`).toBeLessThanOrEqual(32);

  await applyPatientEgfr(page, '3');
  await expectPatientAlertGeometry(page, `${testInfo.project.name} visible alert`);
});

test('palette, patient panel, and compare surfaces remain viewport-contained', async ({ page }, testInfo) => {
  await loadDrug(page, 'acamprosate');

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expectNoPageOverflow(page, `${testInfo.project.name} palette open`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await waitForPanelFit(page, '#patientPanelContent');
  await expectNoPageOverflow(page, `${testInfo.project.name} patient panel open`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');

  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expectNoPageOverflow(page, `${testInfo.project.name} compare open`);
  const compareGeometry = await page.evaluate(() => {
    const view = document.getElementById('compareView');
    const tabBar = document.querySelector<HTMLElement>('#compareTable .cv-mobile-tabs');
    const firstUnscopedTabBar = document.querySelector<HTMLElement>('.cv-mobile-tabs');
    const close = document.getElementById('compareClose')?.getBoundingClientRect();
    const header = document.querySelector('#compareView .cv-header')?.getBoundingClientRect();
    const activeHeaders = Array.from(document.querySelectorAll<HTMLElement>('#compareTable .cv-drug-header'))
      .filter((el) => getComputedStyle(el).display !== 'none').length;
    return {
      closeInsideHeader: !!close && !!header && close.left >= header.left && close.right <= header.right && close.top >= header.top && close.bottom <= header.bottom,
      firstTabIsScoped: !firstUnscopedTabBar || firstUnscopedTabBar === tabBar,
      hasAmbiguousClass: view?.classList.contains('cv-mobile-tabs') ?? false,
      hasMobileMode: view?.classList.contains('cv-mobile-tab-mode') ?? false,
      activeHeaders,
      width: window.innerWidth,
    };
  });
  expect(compareGeometry.hasAmbiguousClass, `${testInfo.project.name}: #compareView must not use tab-bar class`).toBe(false);
  expect(compareGeometry.closeInsideHeader, `${testInfo.project.name}: compare close button remains inside header`).toBe(true);
  if (compareGeometry.width <= 600) {
    expect(compareGeometry.firstTabIsScoped, `${testInfo.project.name}: only scoped compare tab bar should use .cv-mobile-tabs`).toBe(true);
    expect(compareGeometry.hasMobileMode, `${testInfo.project.name}: mobile tab state class applied`).toBe(true);
    expect(compareGeometry.activeHeaders, `${testInfo.project.name}: mobile compare shows one active drug card`).toBe(1);
  } else {
    expect(compareGeometry.hasMobileMode, `${testInfo.project.name}: desktop compare has no stale mobile state`).toBe(false);
  }
  await page.locator('#compareClose').click();
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');
});

test('core drug page surfaces have sane placement after navigation', async ({ page }, testInfo) => {
  for (const slug of ['hydrochlorothiazide', 'acamprosate', 'nicotine-inhalator']) {
    await test.step(slug, async () => {
      await loadDrug(page, slug);
      await expectCoreSurfacesSane(page, `${testInfo.project.name} ${slug}`);
      await expectNoPageOverflow(page, `${testInfo.project.name} ${slug}`);
    });
  }
});

test('section navigator keeps the selected chip visible during smooth jumps', async ({ page }, testInfo) => {
  await loadDrug(page, 'acamprosate');
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth <= 768) {
    await expect(page.locator('.section-nav-wrap')).toBeHidden();
    await page.locator('#mobileFabButton').click();
    await expect(page.locator('#mobileFabMenu')).toHaveAttribute('aria-hidden', 'false');
    const dockItem = page.locator('#mobileFabMenu [data-dock-key="dosing"]');
    await expect(dockItem).toBeVisible();
    const targetId = await dockItem.getAttribute('data-sec-id');
    expect(targetId, `${testInfo.project.name}: dose dock target exists`).toBeTruthy();
    await expectStableSectionNavigation(page, `${testInfo.project.name}: mobile dock item`, targetId as string, async () => {
      await dockItem.click();
    });
  } else {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });
    const targetChip = strip.locator('.sec-nav-chip[data-sec-type="dose"]').first();
    await targetChip.waitFor({ state: 'visible', timeout: 5_000 });
    const targetId = await targetChip.getAttribute('data-sec-id');
    expect(targetId, `${testInfo.project.name}: dose navigator target exists`).toBeTruthy();
    await expectStableSectionNavigation(page, `${testInfo.project.name}: section nav chip`, targetId as string, async () => {
      await targetChip.click();
    });
  }
});

test('clinical section jumps stay open from available navigation surfaces', async ({ page }, testInfo) => {
  testInfo.setTimeout(45_000);
  const context = testInfo.project.name;
  const viewportWidth = page.viewportSize()?.width ?? 1280;

  await loadDrug(page, 'acamprosate');
  const briefTarget = await page.evaluate(() => {
    const candidates = Array.from(
      document.querySelectorAll(
        '.clinical-brief-item[data-sec-type="dose"], .clinical-brief-item[data-sec-type="risk"], .clinical-brief-item[data-sec-type="mon"]',
      ),
    );
    const visibleItem = candidates.find((item) => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    });
    if (!visibleItem) return null;
    return {
      secType: visibleItem.getAttribute('data-sec-type'),
      secIdx: visibleItem.getAttribute('data-sec-idx'),
    };
  });

  if (briefTarget?.secType && briefTarget.secIdx !== null) {
    const briefItem = page.locator(`.clinical-brief-item[data-sec-type="${briefTarget.secType}"][data-sec-idx="${briefTarget.secIdx}"]`);
    const briefTargetId = `sec-${briefTarget.secType}-${briefTarget.secIdx}`;
    await expectStableSectionNavigation(page, `${context}: clinical brief item`, briefTargetId, async () => {
      await briefItem.click();
    });
  } else if (viewportWidth <= 768) {
    await page.locator('#mobileFabButton').click();
    await expect(page.locator('#mobileFabMenu')).toHaveAttribute('aria-hidden', 'false');
    const dockItem = page.locator('#mobileFabMenu [data-dock-key="dosing"]');
    await expect(dockItem).toBeVisible();
    const targetId = await dockItem.getAttribute('data-sec-id');
    expect(targetId, `${context}: dose dock fallback target exists`).toBeTruthy();
    await expectStableSectionNavigation(page, `${context}: mobile dock fallback`, targetId as string, async () => {
      await dockItem.click();
    });
  } else {
    test.fail(true, 'No visible clinical brief items found for desktop viewport');
  }

  await loadDrug(page, 'acamprosate');
  await applyPatientScr(page, '121');
  const alertLink = page.locator('.pa-section-link').first();
  const alertTarget = `sec-${await alertLink.getAttribute('data-sec-type')}-${await alertLink.getAttribute('data-sec-idx')}`;
  await expectStableSectionNavigation(page, `${context}: patient alert link`, alertTarget, async () => {
    await alertLink.click();
  });

  await loadDrug(page, 'acamprosate');
  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#paletteTaskChips .palette-task-chip')).toHaveCount(6);
  await expect(page.locator('#paletteTaskChips .palette-task-chip.active')).toContainText('All');
  await expect(page.locator('#palette .clinical-task-chip')).toHaveCount(0);
});

test('hero titles and controls do not collide on representative long-name drugs', async ({ page }, testInfo) => {
  for (const slug of [
    'hydrochlorothiazide',
    'diphenhydramine',
    'adrenaline-epinephrine',
    'lignocaine-lidocaine-sc',
    'nicotine-sublingual-tablet',
    'buprenorphine-naloxone',
  ]) {
    await test.step(slug, async () => {
      await loadDrug(page, slug);
      await expectHeroTextAndControlsFit(page, `${testInfo.project.name} ${slug}`);
    });
  }
});
