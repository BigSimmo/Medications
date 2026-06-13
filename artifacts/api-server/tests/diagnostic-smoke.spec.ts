import { expect, test, type Page, type TestInfo } from '@playwright/test';

const pageErrors = new WeakMap<Page, string[]>();

type DiagnosticIssue = {
  code: string;
  detail: string;
  likelyCause: string;
  selector?: string;
};

type Rect = {
  bottom: number;
  height: number;
  left: number;
  right: number;
  top: number;
  width: number;
};

async function loadDrug(page: Page, slug: string): Promise<void> {
  await page.goto(`/#${slug}`);
  await expect(page.locator('.hero-name')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  });
}

async function openPalette(page: Page): Promise<void> {
  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#paletteList .nav-item').first()).toBeVisible({ timeout: 15_000 });
}

async function applyPatientEgfr(page: Page, value: string): Promise<void> {
  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#ppEgfr').fill(value);
  await page.locator('#ppApply').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
}

function patientAlertTargetSection(page: Page): Promise<string> {
  return page.locator('#patientAlertBanner .pa-section-link').first().evaluate((link) => {
    const secType = link.getAttribute('data-sec-type');
    const secIdx = Number(link.getAttribute('data-sec-idx'));
    if (!secType || Number.isNaN(secIdx) || secIdx < 0) return '';
    return `sec-${secType}-${secIdx}`;
  });
}

async function expectPatientAlertJumpTargetActive(page: Page, testInfo: TestInfo, targetSectionId: string): Promise<void> {
  await page.waitForFunction((id) => {
    const section = document.getElementById(id);
    if (!section) return false;
    const activeChip = document.querySelector<HTMLElement>(`.sec-nav-chip[data-sec-id="${id}"]`);
    if (!activeChip || activeChip.getAttribute('aria-current') !== 'true') return false;
    const head = section.querySelector<HTMLElement>('.section-head');
    const body = section.querySelector<HTMLElement>('.section-body');
    if (!head || !body) return false;
    if (head.getAttribute('aria-expanded') !== 'true') return false;
    if (body.getBoundingClientRect().height <= 0) return false;
    if (section.getBoundingClientRect().height <= 0) return false;
    if (document.querySelectorAll('.sec-nav-chip[aria-current="true"]').length !== 1) return false;
    const nav = window.innerWidth > 900 ? document.querySelector<HTMLElement>('.section-nav-wrap') : null;
    if (nav) {
      const navRect = nav.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      if (sectionRect.top < navRect.bottom - 1) return false;
    }
    return true;
  }, targetSectionId, { timeout: 3_000 });
  const activeChipCount = await page.locator('.sec-nav-chip[aria-current="true"]').count();
  expect(activeChipCount, `${testInfo.project.name} patient alert jump should leave only one chip active`).toBe(1);
}

async function collectDiagnostics(page: Page, label: string): Promise<DiagnosticIssue[]> {
  return page.evaluate((contextLabel) => {
    type Box = Rect & {
      clientWidth: number;
      display: string;
      id: string;
      opacity: string;
      overflowX: string;
      pointerEvents: string;
      position: string;
      scrollWidth: number;
      selector: string;
      text: string;
      visibility: string;
    };

    const issues: DiagnosticIssue[] = [];
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const main = document.getElementById('main');
    const mainScrollTop = Math.max(
      main?.scrollTop ?? 0,
      window.scrollY,
      document.documentElement.scrollTop,
      document.body.scrollTop,
    );
    const documentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, main?.scrollWidth ?? 0);

    const box = (selector: string): Box | null => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        bottom: Math.round(rect.bottom),
        clientWidth: el.clientWidth,
        display: style.display,
        height: Math.round(rect.height),
        id: el.id,
        left: Math.round(rect.left),
        opacity: style.opacity,
        overflowX: style.overflowX,
        pointerEvents: style.pointerEvents,
        position: style.position,
        right: Math.round(rect.right),
        scrollWidth: el.scrollWidth,
        selector,
        text: el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120) ?? '',
        top: Math.round(rect.top),
        visibility: style.visibility,
        width: Math.round(rect.width),
      };
    };

    const intersects = (a: Rect | null, b: Rect | null): boolean => {
      if (!a || !b || a.width <= 0 || b.width <= 0 || a.height <= 0 || b.height <= 0) return false;
      return !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
    };

    const add = (issue: DiagnosticIssue): void => {
      issues.push({ ...issue, detail: `${contextLabel}: ${issue.detail}` });
    };

    if (documentWidth > viewportWidth + 1) {
      add({
        code: 'PAGE_HORIZONTAL_OVERFLOW',
        detail: `page width ${documentWidth}px exceeds viewport ${viewportWidth}px`,
        likelyCause: 'A fixed-width child, overlay, or unwrapped text is forcing the layout wider than the viewport.',
      });
    }

    const duplicateIds = Array.from(document.querySelectorAll<HTMLElement>('[id]'))
      .map((el) => el.id)
      .filter((id, index, ids) => ids.indexOf(id) !== index);
    for (const id of Array.from(new Set(duplicateIds))) {
      add({
        code: 'DUPLICATE_ID',
        detail: `duplicate id "${id}"`,
        likelyCause: 'Rendered markup has repeated IDs, which can break labels, aria-controls, click delegation, or query selectors.',
        selector: `#${id}`,
      });
    }

    const criticalBriefSelector = viewportWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief';
    const requiredSurfaces = ['.hero', '.hero-name', '.stats-bar', criticalBriefSelector, '.sections', '.quick-prescribing-launch'];
    requiredSurfaces.push(viewportWidth <= 900 ? '#mobileClinicalDock' : '.section-nav-wrap');
    for (const selector of requiredSurfaces) {
      const target = box(selector);
      if (!target || target.width <= 0 || target.height <= 0) {
        add({
          code: 'MISSING_OR_COLLAPSED_SURFACE',
          detail: `${selector} is missing or collapsed`,
          likelyCause: 'A render path failed, a selector changed, or a hidden-state class is still applied.',
          selector,
        });
      }
    }

    for (const selector of ['.hero-name', '.hero-eyebrow', '.hero-class']) {
      const target = box(selector);
      if (target && target.scrollWidth > target.clientWidth + 1) {
        add({
          code: 'TEXT_INTERNAL_OVERFLOW',
          detail: `${selector} scrollWidth ${target.scrollWidth}px exceeds clientWidth ${target.clientWidth}px (${target.text})`,
          likelyCause: 'Text is not allowed to wrap, or a sibling control is stealing width from the content column.',
          selector,
        });
      }
    }

    const heroName = box('.hero-name');
    for (const selector of ['.hero-right', '.hero-badge', '.hero-schedule', '.hero-compare-btn', '.fav-btn']) {
      const target = box(selector);
      if (intersects(heroName, target)) {
        add({
          code: 'HERO_CONTROL_COLLISION',
          detail: `.hero-name intersects ${selector}`,
          likelyCause: 'The hero content and controls are sharing a row that is too narrow, or text is painting outside its own box.',
          selector,
        });
      }
    }

    const currentDrugChip = box('#currentDrugChip');
    const topActions = box('.top-actions');
    if (intersects(currentDrugChip, topActions)) {
      add({
        code: 'TOPBAR_CONTROL_COLLISION',
        detail: '#currentDrugChip intersects .top-actions',
        likelyCause: 'The topbar chip is not truncating before the fixed action controls.',
        selector: '#currentDrugChip',
      });
    }

    const nav = viewportWidth <= 900 ? null : box('.section-nav-wrap');
    const stats = box('.stats-bar');
    const alertRegion = box('#patientAlertRegion');
    const alertBanner = box('#patientAlertBanner');
    const alertInDecisionPanel = Boolean(document.querySelector('.decision-panel #patientAlertRegion'));
    const alertIsTheCurrentTopSurface =
      mainScrollTop <= 2 &&
      !alertInDecisionPanel &&
      alertRegion &&
      alertRegion.display !== 'none' &&
      alertBanner &&
      alertBanner.height > 0 &&
      nav &&
      stats &&
      alertRegion.top >= nav.bottom - 1 &&
      stats.top >= alertRegion.bottom - 1;
    if (alertIsTheCurrentTopSurface) {
      const topGap = alertBanner.top - nav.bottom;
      const bottomGap = stats.top - alertBanner.bottom;
      if (topGap <= 0 || bottomGap <= 0 || Math.abs(topGap - bottomGap) > 4) {
        add({
          code: 'ALERT_SPACING_DRIFT',
          detail: `patient alert gaps are top=${topGap}px bottom=${bottomGap}px`,
          likelyCause: 'Spacing is owned by only one side of the alert, or the alert is inserted without a wrapper region.',
          selector: '#patientAlertBanner',
        });
      }
    }
    if (mainScrollTop <= 2 && alertInDecisionPanel && alertRegion && alertRegion.display !== 'none' && alertBanner && alertBanner.height > 0) {
      const followingSurface = [box('.stats-bar'), box('.sections'), box('.clinical-brief'), box('.section')]
        .filter((surface): surface is NonNullable<typeof surface> => Boolean(surface))
        .filter((surface) => surface.top >= alertRegion.bottom - 1)
        .sort((a, b) => a.top - b.top)[0];
      if (followingSurface && alertRegion.bottom > followingSurface.top + 1) {
        add({
          code: 'ALERT_DECISION_PANEL_ORDER',
          detail: 'patient alert overlaps the following clinical surface',
          likelyCause: 'Decision-panel alert spacing or order is not reserving vertical space.',
          selector: '#patientAlertRegion',
        });
      }
    }

    const firstSurface = box('.stats-bar') ?? box('.sections');
    if (mainScrollTop <= 2 && nav && firstSurface && nav.bottom > firstSurface.top + 1) {
      add({
        code: 'STICKY_NAV_OVERLAP',
        detail: `.section-nav-wrap bottom ${nav.bottom}px overlaps first surface top ${firstSurface.top}px`,
        likelyCause: 'Sticky positioning or scroll restoration is covering the first content surface.',
        selector: '.section-nav-wrap',
      });
    }

    for (const selector of ['#palette', '#patientPanel', '#compareView']) {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) continue;
      const ariaHidden = el.getAttribute('aria-hidden') === 'true';
      const target = box(selector);
      const hiddenButOpen = ariaHidden && el.classList.contains('open');
      const hiddenConsumesDocumentSpace = ariaHidden
        && target
        && target.height > 0
        && target.display !== 'none'
        && target.visibility !== 'hidden'
        && target.opacity !== '0'
        && target.position !== 'fixed'
        && target.position !== 'absolute';
      const hiddenStillInteractive = ariaHidden
        && target
        && target.display !== 'none'
        && target.visibility !== 'hidden'
        && target.opacity !== '0'
        && target.pointerEvents !== 'none'
        && el.inert !== true;
      if (hiddenButOpen || hiddenConsumesDocumentSpace || hiddenStillInteractive) {
        add({
          code: 'HIDDEN_SURFACE_RESERVES_SPACE',
          detail: `${selector} is aria-hidden but still appears layout-active`,
          likelyCause: 'A close transition or hidden-state class is incomplete, leaving stale layout behind.',
          selector,
        });
      }
      if (!ariaHidden && target && (target.left < -1 || target.right > viewportWidth + 1 || target.top < -1 || target.bottom > viewportHeight + 1)) {
        add({
          code: 'VISIBLE_SURFACE_OUTSIDE_VIEWPORT',
          detail: `${selector} rect ${JSON.stringify({ left: target.left, right: target.right, top: target.top, bottom: target.bottom })}`,
          likelyCause: 'An overlay or drawer uses fixed dimensions instead of viewport-constrained sizing.',
          selector,
        });
      }
    }

    const compareView = document.getElementById('compareView');
    const compareOpen = compareView?.getAttribute('aria-hidden') === 'false';
    if (compareView?.classList.contains('cv-mobile-tabs')) {
      add({
        code: 'COMPARE_AMBIGUOUS_TAB_CLASS',
        detail: '#compareView uses the same class as the real mobile tab bar',
        likelyCause: 'A state class was reused as a component class, so selectors can target the overlay instead of #compareTable .cv-mobile-tabs.',
        selector: '#compareView',
      });
    }
    if (compareOpen) {
      const scopedTabBar = document.querySelector<HTMLElement>('#compareTable .cv-mobile-tabs');
      const unscopedTabBar = document.querySelector<HTMLElement>('.cv-mobile-tabs');
      if (viewportWidth <= 600 && (!scopedTabBar || unscopedTabBar !== scopedTabBar)) {
        add({
          code: 'COMPARE_TAB_SELECTOR_AMBIGUITY',
          detail: 'mobile compare tab bar is missing or not the first .cv-mobile-tabs element',
          likelyCause: 'Compare state and tab-bar class names are colliding, or the tab bar was rendered outside #compareTable.',
          selector: '#compareTable .cv-mobile-tabs',
        });
      }
      if (viewportWidth > 600 && compareView.classList.contains('cv-mobile-tab-mode')) {
        add({
          code: 'COMPARE_STALE_MOBILE_MODE',
          detail: '#compareView still has mobile-tab state on a non-mobile viewport',
          likelyCause: 'Resize cleanup did not restore desktop compare layout.',
          selector: '#compareView',
        });
      }

      const closeButton = box('#compareClose');
      const compareHeader = box('#compareView .cv-header');
      if (closeButton && compareHeader && !intersects(closeButton, compareHeader)) {
        add({
          code: 'COMPARE_CLOSE_DETACHED',
          detail: 'compare close button is not inside the visible header area',
          likelyCause: 'Header actions are positioned independently from the comparison header.',
          selector: '#compareClose',
        });
      }

      if (viewportWidth <= 600) {
        const activeHeaders = Array.from(document.querySelectorAll<HTMLElement>('#compareTable .cv-drug-header'))
          .filter((el) => getComputedStyle(el).display !== 'none');
        const activeStats = Array.from(document.querySelectorAll<HTMLElement>('#compareTable .cv-stat-row:first-of-type .cv-stat-value'))
          .filter((el) => getComputedStyle(el).display !== 'none');
        const activeSectionCells = Array.from(document.querySelectorAll<HTMLElement>('#compareTable .cv-section-row:first-of-type .cv-section-cell'))
          .filter((el) => getComputedStyle(el).display !== 'none');
        if (activeHeaders.length !== 1 || activeStats.length !== 1 || activeSectionCells.length !== 1) {
          add({
            code: 'COMPARE_MOBILE_TAB_LEAK',
            detail: `visible mobile compare columns headers=${activeHeaders.length} stats=${activeStats.length} sections=${activeSectionCells.length}`,
            likelyCause: 'Mobile tab switching did not hide stale columns consistently.',
            selector: '#compareTable',
          });
        }
      }
    }

    for (const selector of ['.pa-section-link', '.hero-compare-btn', '.fav-btn', '#patientBtn', '#paletteBtn']) {
      const target = box(selector);
      if (target && target.width > 0 && target.height > 0) {
        const parent = document.querySelector<HTMLElement>(selector)?.parentElement?.getBoundingClientRect();
        if (parent && (target.left < parent.left - 2 || target.right > parent.right + 2 || target.top < parent.top - 2 || target.bottom > parent.bottom + 2)) {
          add({
            code: 'ACTION_OUTSIDE_PARENT',
            detail: `${selector} extends outside parent bounds`,
            likelyCause: 'The action is absolutely positioned, floated, or width-constrained independently from its parent surface.',
            selector,
          });
        }
      }
    }

    return issues;
  }, label);
}

async function expectNoDiagnostics(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  const issues = await collectDiagnostics(page, `${testInfo.project.name} ${label}`);
  if (issues.length > 0) {
    await testInfo.attach(`diagnostics-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, {
      body: JSON.stringify(issues, null, 2),
      contentType: 'application/json',
    });
  }
  expect(issues, `${testInfo.project.name} ${label}: diagnostic issues`).toEqual([]);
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

test.afterEach(async ({ page }, testInfo) => {
  expect(pageErrors.get(page) ?? [], `${testInfo.project.name}: browser console/page errors`).toEqual([]);
});

test('fixture API, assets, and initial render are coherent', async ({ page }, testInfo) => {
  const health = await page.request.get('/api/healthz');
  expect(health.ok(), 'fixture health endpoint').toBe(true);
  const healthPayload = await health.json();
  expect(healthPayload.projectId, 'fixture project identity').toBe('medications');
  expect(healthPayload.source, 'fixture source identity').toBe('fixture');

  const categories = await page.request.get('/api/drugs/categories');
  expect(categories.ok(), 'fixture categories endpoint').toBe(true);
  const payload = await categories.json();
  expect(Array.isArray(payload), 'fixture categories shape').toBe(true);
  expect(payload.length, 'fixture category count').toBeGreaterThan(0);

  await loadDrug(page, 'hydrochlorothiazide');
  await expectNoDiagnostics(page, testInfo, 'initial-hydrochlorothiazide');
});

test('diagnoses design-looking issues across representative drug states', async ({ page }, testInfo) => {
  for (const slug of ['hydrochlorothiazide', 'acamprosate', 'adrenaline-epinephrine', 'nicotine-sublingual-tablet']) {
    await test.step(slug, async () => {
      await loadDrug(page, slug);
      await expectNoDiagnostics(page, testInfo, slug);
    });
  }
});

test('interactive surfaces open, close, and leave no stale layout residue', async ({ page }, testInfo) => {
  await loadDrug(page, 'acamprosate');

  await openPalette(page);
  await expectNoDiagnostics(page, testInfo, 'palette-open');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  await expectNoDiagnostics(page, testInfo, 'palette-closed');

  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await expectNoDiagnostics(page, testInfo, 'patient-panel-open');
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expectNoDiagnostics(page, testInfo, 'patient-panel-closed');

  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expectNoDiagnostics(page, testInfo, 'compare-open');
  await page.locator('#compareClose').click();
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');
  await expectNoDiagnostics(page, testInfo, 'compare-closed');
});

test('patient-context alert remains structurally integrated, not just visually styled', async ({ page }, testInfo) => {
  await loadDrug(page, 'hydrochlorothiazide');
  await applyPatientEgfr(page, '3');
  await expect(page.locator('#patientAlertBanner')).toBeVisible();
  await expectNoDiagnostics(page, testInfo, 'patient-alert-active');
  const targetSectionId = await patientAlertTargetSection(page);
  expect(targetSectionId, 'patient alert provides a concrete section target').not.toBe('');
  await page.locator('#patientAlertBanner .pa-section-link').first().click();
  await expectPatientAlertJumpTargetActive(page, testInfo, targetSectionId);
  await expectNoDiagnostics(page, testInfo, 'patient-alert-after-jump');
});

test('patient-context alert jump remains structurally active on phone viewport', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone-390', 'narrow viewport companion regression');
  // Regression check cadence for this surface:
  // - pnpm --filter @workspace/api-server run test:diagnostic
  // - node .\scripts\run-local-checks.mjs smoke
  await loadDrug(page, 'hydrochlorothiazide');
  await applyPatientEgfr(page, '3');
  await expect(page.locator('#patientAlertBanner')).toBeVisible();
  await expectNoDiagnostics(page, testInfo, 'patient-alert-active');
  const targetSectionId = await patientAlertTargetSection(page);
  expect(targetSectionId, 'patient alert provides a concrete section target').not.toBe('');
  await page.locator('#patientAlertBanner .pa-section-link').first().click();
  await expectPatientAlertJumpTargetActive(page, testInfo, targetSectionId);
  await expectNoDiagnostics(page, testInfo, 'patient-alert-after-jump');
});
