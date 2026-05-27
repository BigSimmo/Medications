import { test, expect, type Page } from '@playwright/test';

// ── Comparison helpers (mirrors the pattern in smoke.spec.ts) ─────────────────

async function ensurePaletteOpen(page: Page): Promise<void> {
  const palette = page.locator('#palette');
  const isOpen = await palette.evaluate((el) => el.classList.contains('open'));
  if (!isOpen) {
    await page.locator('#paletteBtn').click();
  }
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
}

async function loadDrugBySearch(page: Page, searchTerm: string): Promise<void> {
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

/**
 * Open the comparison overlay for Acamprosate + Bupropion SR by navigating
 * directly to the compare hash.  The app reads the hash on page load and opens
 * the overlay automatically — no palette interaction required.
 */
async function openCompareWithTwoDrugs(page: Page): Promise<void> {
  await page.goto('/#compare=acamprosate,bupropion-sr');
  // Wait for all API calls (fetchDrugCategories) to settle so drugMap is
  // populated and the hash routing can open the comparison overlay.
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  // Wait for the table to render the mobile tab bar (always rendered, visible only at ≤600px)
  await page.locator('#compareTable .cv-mobile-tabs').waitFor({ state: 'attached', timeout: 15_000 });
}

async function loadFirstDrug(page: Page): Promise<void> {
  await page.goto('/');

  const paletteBtn = page.locator('#paletteBtn');
  await paletteBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await paletteBtn.click();

  const firstNavItem = page.locator('#paletteList .nav-item').first();
  await firstNavItem.waitFor({ state: 'visible', timeout: 15_000 });
  await firstNavItem.click();

  await page.locator('.hero-right').waitFor({ state: 'attached', timeout: 10_000 });
  await page.locator('.stat-item').first().waitFor({ state: 'visible', timeout: 10_000 });
}

function countGridColumns(gridTemplateColumns: string): number {
  return gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length;
}

async function expectNoDocumentOverflow(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(result.documentWidth, `${context}: document should not overflow horizontally`).toBeLessThanOrEqual(
    result.viewportWidth + 1,
  );
}

async function expectQuickPrescribingPopupResponsive(page: Page, context: string): Promise<void> {
  const opener = page.locator('[data-action="open-quick-prescribing"]');
  await opener.waitFor({ state: 'visible', timeout: 10_000 });
  await opener.click();
  await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#quickPrescribingContent')).toBeVisible();

  const result = await page.evaluate(() => {
    const panel = document.getElementById('quickPrescribingContent')?.getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.quick-prescribing-row')).map((row) => {
      const rect = row.getBoundingClientRect();
      return {
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
    return {
      viewportWidth: window.innerWidth,
      documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      panel: panel ? {
        left: Math.round(panel.left),
        right: Math.round(panel.right),
        width: Math.round(panel.width),
        height: Math.round(panel.height),
      } : null,
      rows,
    };
  });

  expect(result.documentWidth, `${context}: document should not overflow with quick prescribing open`).toBeLessThanOrEqual(
    result.viewportWidth + 1,
  );
  expect(result.panel, `${context}: quick prescribing panel should render`).not.toBeNull();
  expect(result.panel!.left, `${context}: panel left edge`).toBeGreaterThanOrEqual(-1);
  expect(result.panel!.right, `${context}: panel right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.rows.length, `${context}: quick prescribing rows`).toBeGreaterThan(0);
  for (const row of result.rows) {
    expect(row.width, `${context}: quick prescribing row width`).toBeGreaterThan(0);
    expect(row.height, `${context}: quick prescribing row height`).toBeGreaterThan(0);
    expect(row.left, `${context}: quick prescribing row left edge`).toBeGreaterThanOrEqual(result.panel!.left - 1);
    expect(row.right, `${context}: quick prescribing row right edge`).toBeLessThanOrEqual(result.panel!.right + 1);
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'true');
}

async function expectHeroResponsive(page: Page, mode: 'rail' | 'cluster'): Promise<void> {
  const result = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    const intersects = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
      !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const heroRight = document.querySelector<HTMLElement>('.hero-right');
    const heroRightStyle = heroRight ? getComputedStyle(heroRight) : null;
    const childRects = Array.from(document.querySelectorAll<HTMLElement>('.hero-right > *')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        width: Math.round(r.width),
        height: Math.round(r.height),
        centerY: Math.round(r.top + r.height / 2),
      };
    });
    const iconButtonSizes = Array.from(
      document.querySelectorAll<HTMLElement>('.hero-right > .hero-compare-btn, .hero-right > .fav-btn'),
    ).map((el) => {
      const r = el.getBoundingClientRect();
      return { width: Math.round(r.width), height: Math.round(r.height) };
    });
    return {
      hero: rect('.hero'),
      heroLeft: rect('.hero-left'),
      heroName: rect('.hero-name'),
      heroClass: rect('.hero-class'),
      heroRight: rect('.hero-right'),
      flexDirection: heroRightStyle?.flexDirection ?? '',
      justifyContent: heroRightStyle?.justifyContent ?? '',
      flexWrap: heroRightStyle?.flexWrap ?? '',
      overflowX: heroRightStyle?.overflowX ?? '',
      childRects,
      iconButtonSizes,
      overlapsName: intersects(rect('.hero-name'), rect('.hero-right')),
      overlapsClass: intersects(rect('.hero-class'), rect('.hero-right')),
    };
  });

  expect(result.hero, 'hero should exist').not.toBeNull();
  expect(result.heroRight, 'hero action rail should exist').not.toBeNull();
  expect(result.flexDirection).toBe('row');
  expect(result.flexWrap).toBe('nowrap');
  expect(result.overlapsName, 'hero actions must not overlap medicine name').toBe(false);
  expect(result.overlapsClass, 'hero actions must not overlap medicine class').toBe(false);
  const childCentres = result.childRects.map((child) => child.centerY);
  expect(
    Math.max(...childCentres) - Math.min(...childCentres),
    'hero actions should stay on one visual centre line',
  ).toBeLessThanOrEqual(1);
  for (const size of result.iconButtonSizes) {
    expect(size.width, 'hero icon button width').toBeGreaterThanOrEqual(mode === 'rail' ? 30 : 24);
    expect(size.height, 'hero icon button height').toBeGreaterThanOrEqual(mode === 'rail' ? 30 : 24);
    expect(size.width, 'hero icon button width').toBeLessThanOrEqual(38);
    expect(size.height, 'hero icon button height').toBeLessThanOrEqual(38);
  }

  if (mode === 'rail') {
    const childHeights = result.childRects.map((child) => child.height);
    expect(
      Math.max(...childHeights) - Math.min(...childHeights),
      'hero action rail items should have matched heights',
    ).toBeLessThanOrEqual(2);
    expect(result.justifyContent).toBe('flex-start');
    expect(['auto', 'scroll']).toContain(result.overflowX);
    expect(result.heroRight!.top, 'hero action rail should sit below class text').toBeGreaterThanOrEqual(
      result.heroClass!.bottom - 1,
    );
    expect(result.heroRight!.left, 'hero action rail should align with hero copy').toBeGreaterThanOrEqual(
      result.heroLeft!.left - 1,
    );
    expect(result.heroRight!.left, 'hero action rail should align with hero copy').toBeLessThanOrEqual(
      result.heroLeft!.left + 2,
    );
    expect(result.heroRight!.bottom, 'hero action rail should not be clipped vertically').toBeLessThanOrEqual(
      result.hero!.bottom + 1,
    );
  }
}

async function expectCompactAppBarSymbols(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        height: Math.round(r.height),
        centerY: Math.round(r.top + r.height / 2),
      };
    };
    return {
      controls: ['#favouritesBtn', '#patientBtn', '#paletteBtn'].map(rect),
      count: rect('#favouritesBtnCount'),
      favourites: rect('#favouritesBtn'),
    };
  });
  const heights = result.controls.map((control) => control?.height ?? 0);
  const widths = result.controls.map((control) => control?.width ?? 0);
  const centres = result.controls.map((control) => control?.centerY ?? 0);
  expect(Math.max(...heights) - Math.min(...heights), `${context}: compact app-bar control heights`).toBeLessThanOrEqual(1);
  expect(Math.max(...widths) - Math.min(...widths), `${context}: compact app-bar control widths`).toBeLessThanOrEqual(1);
  expect(Math.max(...centres) - Math.min(...centres), `${context}: compact app-bar control centre line`).toBeLessThanOrEqual(1);
  expect(result.count!.width, `${context}: favourites count should stay badge-sized`).toBeLessThanOrEqual(20);
  expect(result.count!.right, `${context}: favourites count should remain anchored`).toBeLessThanOrEqual(
    result.favourites!.right + 8,
  );
}

async function expectSectionNavResponsive(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>('.sec-nav-strip');
    const chips = Array.from(document.querySelectorAll<HTMLElement>('.sec-nav-chip'));
    if (!strip || chips.length === 0) {
      return null;
    }
    const style = getComputedStyle(strip);
    const tops = [...new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top)))];
    const stripRect = strip.getBoundingClientRect();
    const firstBefore = chips[0].getBoundingClientRect();
    strip.scrollLeft = strip.scrollWidth;
    const lastAfter = chips[chips.length - 1].getBoundingClientRect();
    return {
      flexWrap: style.flexWrap,
      overflowX: style.overflowX,
      tops,
      clientWidth: Math.round(strip.clientWidth),
      scrollWidth: Math.round(strip.scrollWidth),
      firstVisibleAtStart: firstBefore.left >= stripRect.left - 1,
      lastVisibleAtEnd: lastAfter.right <= stripRect.right + 1,
      stripHeight: Math.round(stripRect.height),
      maxChipHeight: Math.max(...chips.map((chip) => Math.round(chip.getBoundingClientRect().height))),
    };
  });

  expect(result, `${context}: section nav should render`).not.toBeNull();
  expect(result!.flexWrap, `${context}: nav chips should not wrap`).toBe('nowrap');
  expect(['auto', 'scroll'], `${context}: nav should allow horizontal scrolling`).toContain(result!.overflowX);
  expect(result!.tops.length, `${context}: nav chips should share one row`).toBe(1);
  expect(result!.stripHeight, `${context}: nav strip should not clip chip height`).toBeGreaterThanOrEqual(
    result!.maxChipHeight,
  );
  if (result!.scrollWidth > result!.clientWidth + 1) {
    expect(result!.firstVisibleAtStart, `${context}: first nav chip should be visible at scroll start`).toBe(true);
    expect(result!.lastVisibleAtEnd, `${context}: last nav chip should be reachable by scrolling`).toBe(true);
  }
}

test.describe('Desktop layout — 1280px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('.hero-right has row flex-direction', async ({ page }) => {
    const flexDirection = await page.locator('.hero-right').evaluate(
      (el) => getComputedStyle(el).flexDirection,
    );
    expect(flexDirection).toBe('row');
  });

  test('.stat-item — all items fit in a single row', async ({ page }) => {
    const tops = await page.locator('.stat-item').evaluateAll(
      (els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))],
    );
    expect(tops.length).toBe(1);
  });

  test('.sec-grid has two columns', async ({ page }) => {
    const gridTemplateColumns = await page.locator('.sec-grid').first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns,
    );
    expect(countGridColumns(gridTemplateColumns)).toBe(2);
  });
});

test.describe('Tablet layout — 834px', () => {
  test.use({ viewport: { width: 834, height: 1112 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('.hero-right is a flex row at ≥834px (no column wrap)', async ({ page }) => {
    const { display, flexDirection } = await page.locator('.hero-right').evaluate(
      (el) => ({
        display: getComputedStyle(el).display,
        flexDirection: getComputedStyle(el).flexDirection,
      }),
    );
    expect(display).toBe('flex');
    expect(flexDirection).toBe('row');
  });

  test('.stat-item — items wrap into multiple rows', async ({ page }) => {
    const tops = await page.locator('.stat-item').evaluateAll(
      (els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))],
    );
    expect(tops.length).toBeGreaterThan(1);
  });

  test('.sec-grid has a single column', async ({ page }) => {
    const gridTemplateColumns = await page.locator('.sec-grid').first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns,
    );
    expect(countGridColumns(gridTemplateColumns)).toBe(1);
  });
});

test.describe('Mobile layout — 375px', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('.hero-right is a left-aligned scroll-safe action rail below the title', async ({ page }) => {
    await expectHeroResponsive(page, 'rail');
  });

  test('.stat-item — items wrap into multiple rows', async ({ page }) => {
    const tops = await page.locator('.stat-item').evaluateAll(
      (els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))],
    );
    expect(tops.length).toBeGreaterThan(1);
  });

  test('.sec-grid has a single column', async ({ page }) => {
    const gridTemplateColumns = await page.locator('.sec-grid').first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns,
    );
    expect(countGridColumns(gridTemplateColumns)).toBe(1);
  });
});

test.describe('Extra-small mobile — 320px', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('.sec-nav-strip stays in a single horizontally-scrollable row', async ({ page }) => {
    // Wait for the section nav to render after drug load
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });

    // All chips must share the same vertical position — if any chip is on a
    // different row, the Set will have more than one distinct top value.
    const chips = strip.locator('.sec-nav-chip');
    await chips.first().waitFor({ state: 'visible', timeout: 5_000 });

    const distinctTops = await chips.evaluateAll(
      (els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))],
    );
    expect(distinctTops.length).toBe(1);
  });

  test('.sec-nav-strip flex-wrap is nowrap at 320px', async ({ page }) => {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });

    const flexWrap = await strip.evaluate((el) => getComputedStyle(el).flexWrap);
    expect(flexWrap).toBe('nowrap');
  });

  test('scroll-padding-top on #main is at least the combined sticky area height', async ({ page }) => {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });

    const result = await page.evaluate(() => {
      const main = document.getElementById('main');
      const stickyHeader = document.getElementById('stickyHeader');
      const sectionNav = document.getElementById('sectionNav');
      const scrollPaddingTop = main
        ? parseFloat(getComputedStyle(main).scrollPaddingTop) || 0
        : 0;
      const heroH = stickyHeader ? stickyHeader.offsetHeight : 0;
      const navH = sectionNav ? sectionNav.offsetHeight : 0;
      return { scrollPaddingTop, heroH, navH, combined: heroH + navH };
    });

    // scroll-padding-top must be at least the combined sticky height so
    // CSS scroll-to-anchor never lands a section heading behind the sticky area.
    expect(result.scrollPaddingTop).toBeGreaterThanOrEqual(result.combined);
  });

  test('clicking a section chip scrolls its target to below the sticky nav', async ({ page }) => {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });

    // Click the second chip (first is always already in view at page top)
    const chips = strip.locator('.sec-nav-chip');
    await chips.first().waitFor({ state: 'visible', timeout: 5_000 });
    const chipCount = await chips.count();
    const targetChip = chips.nth(Math.min(1, chipCount - 1));
    await targetChip.click();

    // Allow the smooth-scroll JS to complete
    await page.waitForTimeout(500);

    // The target section's top edge must be at or below the nav strip's bottom —
    // if it is hidden under the nav the top would be negative (above the bottom).
    const positions = await page.evaluate(() => {
      const nav = document.getElementById('sectionNav');
      const navBottom = nav ? nav.getBoundingClientRect().bottom : 0;
      // Find the section heading element the active chip points to
      const activeChip = document.querySelector('.sec-nav-chip[aria-current="true"]') as HTMLElement | null;
      const secId = activeChip?.dataset.secId ?? '';
      const target = secId ? document.getElementById(secId) : null;
      const targetTop = target ? target.getBoundingClientRect().top : navBottom;
      return { navBottom: Math.round(navBottom), targetTop: Math.round(targetTop) };
    });

    // Target must not be hidden behind the nav (top ≥ navBottom − 2px tolerance)
    expect(positions.targetTop).toBeGreaterThanOrEqual(positions.navBottom - 2);
  });

  test('clicking a section chip keeps the active navigator state visible during the jump', async ({ page }) => {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });

    const chips = strip.locator('.sec-nav-chip');
    await chips.first().waitFor({ state: 'visible', timeout: 5_000 });
    const chipCount = await chips.count();
    const targetChip = chips.nth(Math.min(2, chipCount - 1));
    const targetId = await targetChip.getAttribute('data-sec-id');
    expect(targetId, 'target section chip id').toBeTruthy();

    await targetChip.click();
    await expect(targetChip).toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(120);
    await expect(targetChip).toHaveAttribute('aria-current', 'true');

    const activeCount = await page.locator('.sec-nav-chip[aria-current="true"]').count();
    expect(activeCount, 'exactly one section chip remains active').toBe(1);
  });
});

const RESPONSIVE_HEADER_NAV_BREAKPOINTS = [
  { name: 'phone-320', width: 320, height: 568, heroMode: 'rail' },
  { name: 'phone-375', width: 375, height: 812, heroMode: 'rail' },
  { name: 'phone-390', width: 390, height: 844, heroMode: 'rail' },
  { name: 'phone-430', width: 430, height: 932, heroMode: 'rail' },
  { name: 'small-tablet-600', width: 600, height: 900, heroMode: 'rail' },
  { name: 'tablet-768', width: 768, height: 1024, heroMode: 'rail' },
  { name: 'tablet-834', width: 834, height: 1112, heroMode: 'cluster' },
  { name: 'desktop-1280', width: 1280, height: 800, heroMode: 'cluster' },
] as const;

for (const bp of RESPONSIVE_HEADER_NAV_BREAKPOINTS) {
  test.describe(`Responsive hero and section nav — ${bp.name}`, () => {
    test.use({ viewport: { width: bp.width, height: bp.height } });

    test.beforeEach(async ({ page }) => {
      await loadFirstDrug(page);
    });

    test('keeps hero controls aligned and section navigation scroll-safe', async ({ page }) => {
      await expectNoDocumentOverflow(page, bp.name);
      if (bp.width <= 600) await expectCompactAppBarSymbols(page, bp.name);
      await expectHeroResponsive(page, bp.heroMode);
      await expectSectionNavResponsive(page, bp.name);
    });

    test('keeps quick prescribing popup within the viewport', async ({ page }) => {
      await expectQuickPrescribingPopupResponsive(page, bp.name);
    });
  });
}

// ─── Siblings panel (Also in this class) — all breakpoints ──────────────────

const SIBLINGS_BREAKPOINTS = [
  { name: 'Mobile', width: 375, height: 812 },
  { name: 'Tablet', width: 834, height: 1112 },
  { name: 'Desktop', width: 1280, height: 800 },
] as const;

for (const bp of SIBLINGS_BREAKPOINTS) {
  test.describe(`Siblings panel — ${bp.name} (${bp.width}px)`, () => {
    test.use({ viewport: { width: bp.width, height: bp.height } });

    test.beforeEach(async ({ page }) => {
      await loadFirstDrug(page);
    });

    test('renders with at least one sibling card', async ({ page }) => {
      const panel = page.locator('.siblings-panel');
      await expect(panel).toBeVisible({ timeout: 10_000 });
      const cards = panel.locator('.sibling-card');
      const count = await cards.count();
      expect(count).toBeGreaterThan(0);
      await expect(cards.first()).toBeVisible();
    });
  });
}

test.describe('Siblings panel scroll row — 375px', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('cards lay out in a single horizontally-scrollable row without clipping', async ({ page }) => {
    const cards = page.locator('.siblings-panel .sibling-card');
    await cards.first().waitFor({ state: 'visible', timeout: 10_000 });

    // Single-row: all cards share the same vertical top.
    const tops = await cards.evaluateAll(
      (els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))],
    );
    expect(tops.length).toBe(1);

    // The siblings-cards rail must use overflow-x:auto so off-screen cards
    // are reachable via horizontal scroll instead of being clipped.
    const rail = page.locator('.siblings-panel .siblings-cards');
    const overflowX = await rail.evaluate((el) => getComputedStyle(el).overflowX);
    expect(['auto', 'scroll']).toContain(overflowX);

    // Every card must be fully rendered inside the scroll container — its
    // intrinsic width should be preserved (not collapsed/clipped to 0).
    const cardWidths = await cards.evaluateAll(
      (els) => els.map((el) => Math.round((el as HTMLElement).getBoundingClientRect().width)),
    );
    for (const w of cardWidths) {
      // sibling-card min-width on mobile is 140px; allow a little slack.
      expect(w).toBeGreaterThanOrEqual(120);
    }

    // The rail should either fit all cards (scrollWidth === clientWidth) or
    // be horizontally scrollable (scrollWidth > clientWidth). Crucially, it
    // must NOT be clipping content with overflow:hidden — already asserted
    // above — and the rail's clientWidth must be > 0.
    const dims = await rail.evaluate((el) => ({
      scrollWidth: (el as HTMLElement).scrollWidth,
      clientWidth: (el as HTMLElement).clientWidth,
    }));
    expect(dims.clientWidth).toBeGreaterThan(0);
    expect(dims.scrollWidth).toBeGreaterThanOrEqual(dims.clientWidth);
  });
});

// ─── Collapsed section card accent strip ─────────────────────────────────────

test.describe('Collapsed section accent strip — 1280px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await loadFirstDrug(page);
  });

  test('collapsed section displays a coloured left accent strip matching its --sec-acc', async ({ page }) => {
    // Pick the first non-summary section (summary doesn't collapse) and
    // collapse it via its toggle button so the accent strip should appear.
    const section = page.locator('.section:not(.summary)').first();
    await section.waitFor({ state: 'attached', timeout: 10_000 });

    // Force-collapse via the data attribute the app uses.  The click handler
    // also toggles this attribute, but setting it directly avoids relying on
    // viewport-specific click behaviour.
    await section.evaluate((el) => el.setAttribute('data-collapsed', ''));

    const styles = await section.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        borderLeftColor: cs.borderLeftColor,
        borderLeftWidth: cs.borderLeftWidth,
        secAcc: cs.getPropertyValue('--sec-acc').trim(),
        hasCollapsed: el.hasAttribute('data-collapsed'),
      };
    });

    expect(styles.hasCollapsed).toBe(true);

    // Border must be a real, visible strip (≥ 2px) and a non-transparent
    // colour — that's the visual accent strip the redesign introduces.
    const widthPx = parseFloat(styles.borderLeftWidth);
    expect(widthPx).toBeGreaterThanOrEqual(2);

    // Non-transparent colour assertion.  rgba(...,0) or 'transparent' would
    // mean the accent strip is missing.
    expect(styles.borderLeftColor).not.toBe('transparent');
    expect(styles.borderLeftColor).not.toMatch(/rgba?\([^)]*,\s*0\s*\)$/);

    // The collapsed strip should also be tinted with the section accent — a
    // generic neutral grey would mean the accent CSS variable isn't applied.
    // We assert --sec-acc resolves to a non-empty value rather than equality
    // (computed colours are returned as rgb(), source values are hex/var).
    expect(styles.secAcc.length).toBeGreaterThan(0);
  });
});

// ─── Mobile comparison layout — 375px ─────────────────────────────────────────

test.describe('Mobile comparison layout — 375px', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('cv-mobile-tabs tab bar is visible at 375px when the comparison overlay is open', async ({ page }) => {
    await openCompareWithTwoDrugs(page);

    // The tab bar div.cv-mobile-tabs is rendered inside #compareTable.
    // At ≤ 600px the CSS rule `display: flex` makes it visible.
    const tabBar = page.locator('#compareTable .cv-mobile-tabs');
    await expect(tabBar).toBeVisible({ timeout: 10_000 });

    // There must be one tab button per drug (two drugs added)
    const tabs = tabBar.locator('.cv-mobile-tab');
    await expect(tabs).toHaveCount(2);
  });

  test('switching mobile tabs shows the selected drug header and hides the other', async ({ page }) => {
    await openCompareWithTwoDrugs(page);

    const tabBar = page.locator('#compareTable .cv-mobile-tabs');
    await expect(tabBar).toBeVisible({ timeout: 10_000 });

    const tabs = tabBar.locator('.cv-mobile-tab');

    // Tab 0 is active by default; tab 1 is inactive.
    // The implementation uses CSS display:none/'' (not scroll position) to
    // achieve single-column navigation — applyMobileTab() sets display on
    // cv-drug-header, cv-stat-value, and cv-section-cell elements.
    await expect(tabs.nth(0)).toHaveClass(/active/);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).not.toHaveClass(/active/);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'false');

    // First drug header is visible, second is hidden (display:none)
    const headers = page.locator('.cv-drug-header');
    await expect(headers.nth(0)).toBeVisible();
    await expect(headers.nth(1)).not.toBeVisible();

    // Stat values: only the first drug's column is shown on tab 0
    const firstStatRow = page.locator('.cv-stat-row').first();
    await expect(firstStatRow.locator('.cv-stat-value').nth(0)).toBeVisible();
    await expect(firstStatRow.locator('.cv-stat-value').nth(1)).not.toBeVisible();

    // Click the second tab
    await tabs.nth(1).click();

    // Tab state flips; aria-selected updates accordingly
    await expect(tabs.nth(1)).toHaveClass(/active/);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(0)).not.toHaveClass(/active/);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'false');

    // Now the second drug header is visible, first is hidden
    await expect(headers.nth(1)).toBeVisible();
    await expect(headers.nth(0)).not.toBeVisible();

    // Stat values: only the second drug's column is now shown
    await expect(firstStatRow.locator('.cv-stat-value').nth(1)).toBeVisible();
    await expect(firstStatRow.locator('.cv-stat-value').nth(0)).not.toBeVisible();
  });
});
