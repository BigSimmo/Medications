import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { captureBrowserErrors, expectNoUnexpectedBrowserErrors } from './browser-error-helpers';

const pageErrors = new WeakMap<Page, ReturnType<typeof captureBrowserErrors>>();

async function loadDrug(page: Page, slug = 'acamprosate'): Promise<void> {
  await page.goto(`/#${slug}`);
  await expect(page.locator('.hero-name')).toContainText(slug.replace(/-/g, ' '), {
    ignoreCase: true,
    timeout: 15_000,
  });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
}

async function openMobileFabMenu(page: Page) {
  const fab = page.locator('#mobileFabButton');
  await expect(fab).toBeVisible({ timeout: 10_000 });
  await expect(fab).toBeEnabled();
  await fab.click();
  const menu = page.locator('#mobileFabMenu');
  await expect(menu).toHaveAttribute('aria-hidden', 'false');
  await expect(fab).toHaveAttribute('aria-expanded', 'true');
  return menu;
}

async function openPalette(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.hero-name')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.stat-item').first()).toBeVisible({ timeout: 10_000 });
  const paletteButton = page.locator('#paletteBtn');
  await expect(paletteButton).toBeVisible({ timeout: 15_000 });
  await expect(paletteButton).toBeEnabled();
  await paletteButton.click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
}

async function openFavourites(page: Page): Promise<void> {
  await page.locator('#favouritesBtn').waitFor({ state: 'visible', timeout: 15_000 });
  await page.locator('#favouritesBtn').click();
  await expect(page.locator('#favouritesPanel')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#favouritesPanelContent')).toBeVisible();
}

async function expectNoPageOverflow(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const docWidth = document.documentElement.scrollWidth;
    const bodyWidth = document.body.scrollWidth;
    const main = document.getElementById('main') as HTMLElement | null;
    const mainWidth = main?.scrollWidth ?? 0;
    const visibleFixed = Array.from(document.querySelectorAll<HTMLElement>('#palette.open #palettePanel, #favouritesPanel.open #favouritesPanelContent, #quickPrescribingPanel.open #quickPrescribingContent, #userGuidePanel.open #userGuideContent, #patientPanel.open #patientPanelContent, #compareView.open, .compare-bar.visible'))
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
    const viewportWidth = window.innerWidth;
    const visibleBriefSelector =
      viewportWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief';
    const selectors = [
      '.hero',
      '.hero-name',
      '.hero-right',
      '.clinical-workspace',
      '.decision-panel',
      visibleBriefSelector,
      '.quick-prescribing-launch',
      '.drug-stats-strip .stats-inner',
      '.sections',
      '.section',
      '.user-guide-launch-panel',
    ];
    const required = selectors.concat(viewportWidth <= 768 ? ['#mobileClinicalDock'] : ['.section-nav-wrap']);
    return required.map((selector) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return { selector, found: false, display: '', width: 0, height: 0 };
      const rect = el.getBoundingClientRect();
      return {
        selector,
        found: true,
        display: getComputedStyle(el).display,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
  });

  for (const item of result) {
    expect(item.found, `${item.selector} exists`).toBe(true);
    expect(item.display, `${item.selector} should be part of the active layout`).not.toBe('none');
    expect(item.width, `${item.selector} has width`).toBeGreaterThan(0);
    expect(item.height, `${item.selector} has height`).toBeGreaterThan(0);
  }
}

async function expectMobileTouchTargets(page: Page, context: string, selectors: string[]): Promise<void> {
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth > 600) return;

  const failures = await page.evaluate((targetSelectors) => {
    const isHiddenByAncestor = (el: HTMLElement) =>
      !!el.closest('[aria-hidden="true"], [inert]') ||
      getComputedStyle(el).visibility === 'hidden' ||
      getComputedStyle(el).display === 'none';
    return targetSelectors.flatMap((selector) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).flatMap((el) => {
        if (isHiddenByAncestor(el)) return [];
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return [];
        const name = el.getAttribute('aria-label') || el.textContent?.replace(/\s+/g, ' ').trim() || selector;
        const tooSmall = rect.width < 43.5 || rect.height < 43.5;
        return tooSmall
          ? [`${selector} "${name.slice(0, 80)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`]
          : [];
      }),
    );
  }, selectors);

  expect(failures, `${context}: visible mobile controls should have >=44px hit targets`).toEqual([]);
}

async function expectStickyTopStackUsable(page: Page, context: string, options: { requireActiveChipVisible?: boolean } = {}): Promise<void> {
  const result = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    const strip = document.querySelector<HTMLElement>('.sec-nav-strip');
    const chips = strip ? Array.from(strip.querySelectorAll<HTMLElement>('.sec-nav-chip')) : [];
    const statsInner = document.querySelector<HTMLElement>('.stats-inner');
    const statItems = Array.from(document.querySelectorAll<HTMLElement>('.stat-item')).map((item) => {
      const box = item.getBoundingClientRect();
      const value = item.querySelector<HTMLElement>('.stat-value');
      const label = item.querySelector<HTMLElement>('.stat-label');
      return {
        left: Math.round(box.left),
        right: Math.round(box.right),
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        valueFits: value ? value.scrollWidth <= value.clientWidth + 1 : true,
        labelFits: label ? label.scrollWidth <= label.clientWidth + 1 : true,
      };
    });
    const stripRect = strip?.getBoundingClientRect();
    const activeChip = document.querySelector<HTMLElement>('.sec-nav-chip[aria-current="true"]');
    const activeRect = activeChip?.getBoundingClientRect();
    if (strip) strip.scrollLeft = 0;
    const firstChipRect = chips[0]?.getBoundingClientRect();
    if (strip) strip.scrollLeft = strip.scrollWidth;
    const lastChipRect = chips[chips.length - 1]?.getBoundingClientRect();
    const navStyle = strip ? getComputedStyle(strip) : null;
    const chipTops = [...new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top)))];
    return {
      viewportWidth: window.innerWidth,
      hero: rect('.hero'),
      nav: rect('.section-nav-wrap'),
      strip: rect('.sec-nav-strip'),
      dock: rect('#mobileClinicalDock'),
      statsBar: rect('.stats-bar'),
      statsInner: rect('.stats-inner'),
      stickyHeader: rect('#stickyHeader'),
      navFlexWrap: navStyle?.flexWrap ?? '',
      navOverflowX: navStyle?.overflowX ?? '',
      chipTops,
      firstChipVisible: !!stripRect && !!firstChipRect && firstChipRect.left >= stripRect.left - 1,
      lastChipVisible: !!stripRect && !!lastChipRect && lastChipRect.right <= stripRect.right + 1,
      activeChipVisible: activeRect && stripRect ? activeRect.left >= stripRect.left - 1 && activeRect.right <= stripRect.right + 1 : null,
      statsInnerScrollWidth: statsInner?.scrollWidth ?? 0,
      statsInnerClientWidth: statsInner?.clientWidth ?? 0,
      statItems,
    };
  });

  const requiredSurfaces =
    result.viewportWidth <= 768
      ? { hero: result.hero, dock: result.dock, statsBar: result.statsBar, statsInner: result.statsInner }
      : {
          hero: result.hero,
          nav: result.nav,
          strip: result.strip,
          statsBar: result.statsBar,
          statsInner: result.statsInner,
        };

  for (const [label, box] of Object.entries(requiredSurfaces)) {
    expect(box, `${context}: ${label} exists`).not.toBeNull();
    if (!box) continue;
    expect(box.left, `${context}: ${label} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${context}: ${label} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
    expect(box.height, `${context}: ${label} height`).toBeGreaterThan(0);
  }

  if (result.viewportWidth <= 768) {
    expect(result.nav?.height ?? 0, `${context}: mobile section rail is hidden`).toBe(0);
  } else {
    expect(result.navFlexWrap, `${context}: section nav stays in one row`).toBe('nowrap');
    expect(['auto', 'scroll'], `${context}: section nav is horizontally scroll-safe`).toContain(result.navOverflowX);
    expect(result.chipTops.length, `${context}: section chips share one row`).toBe(1);
    expect(result.firstChipVisible, `${context}: first nav chip is visible at strip start`).toBe(true);
    expect(result.lastChipVisible, `${context}: last nav chip is reachable at strip end`).toBe(true);
    if (options.requireActiveChipVisible && result.activeChipVisible !== null) {
      expect(result.activeChipVisible, `${context}: active nav chip is visible`).toBe(true);
    }
  }
  expect(result.statsInnerScrollWidth, `${context}: stats inner does not force horizontal overflow`).toBeLessThanOrEqual(
    result.statsInnerClientWidth + 1,
  );
  for (const [index, item] of result.statItems.entries()) {
    expect(item.left, `${context}: stat ${index} left edge`).toBeGreaterThanOrEqual(-1);
    expect(item.right, `${context}: stat ${index} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
    expect(item.valueFits, `${context}: stat ${index} value fits`).toBe(true);
    expect(item.labelFits, `${context}: stat ${index} label fits`).toBe(true);
  }
}

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, captureBrowserErrors(page));
});

test('drug provenance status is visible and derived from the Sources row', async ({ page }) => {
  await loadDrug(page);

  await expect(page.locator('.source-status-card')).toHaveCount(0);
  await expect(page.locator('.source-status-chip').first()).toContainText('Source reviewed');
  const sourcesSection = page.locator('.section.src');
  await expect(sourcesSection).toContainText('Source Check');
  await expect(sourcesSection).toContainText('checked 2026-05-10');
  await page.locator('.quick-prescribing-launch [data-action="open-quick-prescribing"]').click();
  await expect(page.locator('#quickPrescribingHeader')).toContainText('Source reviewed');
  await expect(page.locator('#quickPrescribingPanel .copy-action')).toHaveCount(0);
});

test('quick prescribing opens as a focused popup screen', async ({ page }) => {
  await loadDrug(page);

  await expect(page.locator('.quick-card')).toHaveCount(0);
  await expect(page.locator('.inline-quick-prescribing')).toHaveCount(0);
  const quickLaunch = page.locator('.quick-prescribing-launch');
  await expect(quickLaunch).toBeVisible();
  await expect(quickLaunch).toContainText('Quick prescribing');
  await expect(quickLaunch.locator('.quick-launch-chip')).toHaveCount(3);

  const launcher = page.locator('[data-action="open-quick-prescribing"]');
  await expect(launcher).toContainText('Quick prescribing');
  await launcher.click();

  const panel = page.locator('#quickPrescribingPanel');
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#quickPrescribingContent')).toBeVisible();
  await expect(page.locator('#quickPrescribingHeader')).toContainText('Acamprosate');
  await expect(page.locator('.quick-prescribing-safety')).toContainText('Not a recommendation');
  await expect(page.locator('.quick-prescribing-row')).toHaveCount(10);
  await expect(page.locator('#quickPrescribingPanel .copy-action')).toHaveCount(0);
  await expect(page.locator('#quickPrescribingPanel .cell-copy')).toHaveCount(0);
  await expect(page.locator('#quickPrescribingPanel .quick-prescribing-copy-card')).toHaveCount(0);
  const firstRowFit = await page.locator('.quick-prescribing-row').first().evaluate((row) => {
    const label = row.querySelector<HTMLElement>('.quick-prescribing-row-label');
    const value = row.querySelector<HTMLElement>('.quick-prescribing-row-value');
    const labelRect = label?.getBoundingClientRect();
    const valueRect = value?.getBoundingClientRect();
    const labelStyle = label ? getComputedStyle(label) : null;
    const rowStyle = getComputedStyle(row);
    return {
      valueUsesRowWidth: !!valueRect && valueRect.width >= row.getBoundingClientRect().width - 40,
      rowBackground: rowStyle.backgroundColor,
      rowBackgroundImage: rowStyle.backgroundImage,
      labelBackground: labelStyle?.backgroundColor ?? '',
      labelBackgroundImage: labelStyle?.backgroundImage ?? '',
    };
  });
  expect(firstRowFit.valueUsesRowWidth, 'quick row text should keep the available content width').toBe(true);
  expect(
    firstRowFit.rowBackground !== 'rgba(0, 0, 0, 0)' || firstRowFit.rowBackgroundImage !== 'none',
    'quick prescribing rows should have a painted premium surface',
  ).toBe(true);
  expect(
    firstRowFit.labelBackground !== 'rgba(0, 0, 0, 0)' || firstRowFit.labelBackgroundImage !== 'none',
    'quick prescribing label bands should avoid transparent patchwork',
  ).toBe(true);

  const firstFocusedId = await page.evaluate(() => document.activeElement?.id || document.activeElement?.className || '');
  expect(String(firstFocusedId)).toContain('quick');

  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
  await expect(launcher).toBeFocused();
});

test('copy controls are not rendered in clinical content', async ({ page }) => {
  const copySelectors = [
    '.copy-action',
    '.cell-copy',
    '.quick-prescribing-copy-card',
    '.quick-prescribing-copy',
    '.clinical-copy',
    '.cv-copy',
  ];
  const expectNoCopyControls = async (scopeSelector: string) => {
    for (const selector of copySelectors) {
      await expect(page.locator(`${scopeSelector} ${selector}`), `${scopeSelector} should omit ${selector}`).toHaveCount(0);
    }
  };

  await loadDrug(page);
  await expectNoCopyControls('#content');

  await page.locator('[data-action="open-quick-prescribing"]').click();
  await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'false');
  await expectNoCopyControls('#quickPrescribingPanel');
  await page.keyboard.press('Escape');

  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#userGuideBody')).not.toContainText('Copy safely');
  await page.keyboard.press('Escape');

  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expectNoCopyControls('#compareView');
});

test('bottom user guide sits inside the footer source area and opens cleanly', async ({ page }) => {
  await loadDrug(page);

  await expect(page.locator('.siblings-panel').filter({ visible: true })).toHaveCount(1);
  await expect(page.locator('.user-guide-launch-panel')).toBeVisible();
  await expect(page.locator('.clinical-footer')).toBeVisible();

  const order = await page.evaluate(() => {
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      }) ?? null;
    const siblings = visible('.siblings-panel');
    const guide = document.querySelector('.user-guide-launch-panel');
    const footer = document.querySelector('.clinical-footer');
    const footerText = document.querySelector('.clinical-footer-text');
    if (!siblings || !guide || !footer) return null;
    return {
      siblingsBeforeFooter: !!(siblings.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING),
      footerContainsGuide: footer.contains(guide),
      footerTextBeforeGuide: !!footerText && !!(footerText.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  expect(order).toEqual({ siblingsBeforeFooter: true, footerContainsGuide: true, footerTextBeforeGuide: true });

  const launcher = page.locator('[data-action="open-user-guide"]');
  await expect(launcher).toContainText('User guide');
  await launcher.click();

  const panel = page.locator('#userGuidePanel');
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#userGuideContent')).toBeVisible();
  await expect(page.locator('#userGuideHeader')).toContainText('Clinical Drug Guide');
  await expect(page.locator('#userGuideHeader')).not.toContainText('workflow');
  await expect(page.locator('#userGuideContent')).not.toContainText('Detected from the tools');
  await expect(page.locator('#userGuideContent')).not.toContainText('Available now');
  await expect(page.locator('.user-guide-status-strip')).toContainText('Local reference');
  await expect(page.locator('.user-guide-status-strip')).toContainText('Temporary context');
  await expect(page.locator('.user-guide-status-strip')).toContainText('Verify source rows');
  await expect(page.locator('.user-guide-item')).toHaveCount(4);
  await expect(page.locator('.user-guide-item-action')).toHaveCount(4);
  await expect(page.locator('#userGuideBody')).toContainText('Find a medicine');
  await expect(page.locator('#userGuideBody')).toContainText('Review the page');
  await expect(page.locator('#userGuideBody')).toContainText('Use context carefully');
  await expect(page.locator('#userGuideBody')).toContainText('Save and compare');
  await expect(page.locator('#userGuideBody')).not.toContainText('Copy safely');
  await expect(page.locator('#userGuideBody')).toContainText('For local clinical use only');
  await expect(page.locator('#userGuideBody')).toContainText('Do not enter patient identifiers');
  await expect(page.locator('.user-guide-available-chip')).toHaveCount(0);
  await expect(page.locator('.user-guide-step-index')).toHaveCount(0);

  const guideSurface = await page.locator('#userGuideContent').evaluate((content) => {
    const status = content.querySelector<HTMLElement>('.user-guide-status-strip')?.getBoundingClientRect();
    const cards = Array.from(content.querySelectorAll<HTMLElement>('.user-guide-item')).map((card) => {
      const cardRect = card.getBoundingClientRect();
      const style = getComputedStyle(card);
      const title = card.querySelector<HTMLElement>('.user-guide-item-title');
      const action = card.querySelector<HTMLElement>('.user-guide-item-action');
      return {
        title: title?.textContent?.trim() ?? '',
        height: cardRect.height,
        titleVisible: (title?.getBoundingClientRect().height ?? 0) > 0,
        actionHeight: action?.getBoundingClientRect().height ?? 0,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        borderRadius: parseFloat(style.borderTopLeftRadius || '0'),
        shadow: style.boxShadow,
      };
    });
    return {
      statusHeight: status?.height ?? 0,
      overflow: Math.max(0, content.scrollWidth - content.clientWidth),
      cards,
    };
  });
  expect(guideSurface.overflow, 'premium guide content should not overflow horizontally').toBeLessThanOrEqual(1);
  expect(guideSurface.statusHeight, 'premium guide should include a visible safety/status strip').toBeGreaterThan(36);
  for (const card of guideSurface.cards) {
    expect(card.height, `${card.title} guide card should be comfortably tappable`).toBeGreaterThanOrEqual(70);
    expect(card.titleVisible, `${card.title} guide card title should be visible`).toBe(true);
    expect(card.actionHeight, `${card.title} guide action should keep a touch target`).toBeGreaterThanOrEqual(34);
    expect(card.borderRadius, `${card.title} guide card should use premium rounded corners`).toBeGreaterThanOrEqual(12);
    expect(card.background !== 'rgba(0, 0, 0, 0)' || card.backgroundImage !== 'none').toBe(true);
    expect(card.shadow, `${card.title} guide card should keep subtle depth`).not.toBe('none');
  }

  const focusInside = await page.evaluate(() => document.getElementById('userGuidePanel')?.contains(document.activeElement));
  expect(focusInside).toBe(true);
  await page.keyboard.press('Tab');
  const tabFocusInside = await page.evaluate(() => document.getElementById('userGuidePanel')?.contains(document.activeElement));
  expect(tabFocusInside).toBe(true);

  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
  await expect(launcher).toBeFocused();
});

test('bottom page polish keeps related medicines, guide, and footer compact', async ({ page }) => {
  await loadDrug(page);

  const layout = await page.evaluate(() => {
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      }) ?? null;
    const rect = (selector: string) => {
      const el = visible(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height, width: r.width };
    };
    const siblings = rect('.siblings-panel');
    const supportStack = rect('.drug-support-stack-bottom');
    const sections = rect('.sections');
    const guide = rect('.user-guide-launch-panel');
    const footer = rect('.clinical-footer');
    const footerText = rect('.clinical-footer-text');
    const visibleSiblingsPanel = visible('.siblings-panel');
    const siblingsTitle = visibleSiblingsPanel?.querySelector<HTMLElement>('.siblings-panel-title') ?? null;
    const classButton = visibleSiblingsPanel?.querySelector<HTMLElement>('.siblings-panel-class-btn') ?? null;
    const footerTitle = document.querySelector<HTMLElement>('.clinical-footer-title');
    const footerTextEl = document.querySelector<HTMLElement>('.clinical-footer-text');
    const cards = Array.from(visibleSiblingsPanel?.querySelectorAll<HTMLElement>('.sibling-card') ?? []).map((el) => {
      const r = el.getBoundingClientRect();
      const name = el.querySelector<HTMLElement>('.sibling-card-name');
      const tag = el.querySelector<HTMLElement>('.sibling-card-tag');
      const sub = el.querySelector<HTMLElement>('.sibling-card-sub');
      const style = getComputedStyle(el);
      return {
        width: r.width,
        height: r.height,
        nameHeight: name?.getBoundingClientRect().height ?? 0,
        nameScrollHeight: name?.scrollHeight ?? 0,
        nameClientHeight: name?.clientHeight ?? 0,
        right: r.right,
        nameColor: name ? getComputedStyle(name).color : null,
        tagColor: tag ? getComputedStyle(tag).color : null,
        tagBackground: tag ? getComputedStyle(tag).backgroundColor : null,
        subColor: sub ? getComputedStyle(sub).color : null,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        shadow: style.boxShadow,
      };
    });
    const rail = visibleSiblingsPanel?.querySelector<HTMLElement>('.siblings-cards') ?? null;
    const sidebarSupport = visible('.drug-support-stack-sidebar');
    const bottomSupport = visible('.drug-support-stack-bottom');
    const guideButton = document.querySelector<HTMLElement>('[data-action="open-user-guide"]');
    const guideButtonStyle = guideButton ? getComputedStyle(guideButton) : null;
    const guideButtonBefore = guideButton ? getComputedStyle(guideButton, '::before') : null;
    const visibleCopyLabels = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .map((button) => button.innerText.trim())
      .filter((text) => /^Copy\b/.test(text));
    return {
      viewportWidth: window.innerWidth,
      gapSiblingsToFooter: siblings && footer ? footer.top - siblings.bottom : null,
      gapSupportToFooter: supportStack && footer ? footer.top - supportStack.bottom : null,
      gapSectionsToSupport: supportStack && sections ? supportStack.top - sections.bottom : null,
      gapFooterTextToGuide: footerText && guide ? guide.top - footerText.bottom : null,
      guideHeight: guide?.height ?? null,
      siblingsTitleColor: siblingsTitle ? getComputedStyle(siblingsTitle).color : null,
      siblingsClassButtonColor: classButton ? getComputedStyle(classButton).color : null,
      footerTitleColor: footerTitle ? getComputedStyle(footerTitle).color : null,
      footerTextColor: footerTextEl ? getComputedStyle(footerTextEl).color : null,
      guideButtonShadow: guideButtonStyle?.boxShadow ?? null,
      guideButtonBeforeContent: guideButtonBefore?.content ?? null,
      guideButtonBorderTop: guideButtonStyle ? parseFloat(guideButtonStyle.borderTopWidth || '0') : null,
      guideButtonBorderRadius: guideButtonStyle ? parseFloat(guideButtonStyle.borderTopLeftRadius || '0') : null,
      guideButtonBackground: guideButtonStyle?.backgroundColor ?? null,
      guideButtonWidth: guideButton?.getBoundingClientRect().width ?? null,
      guideButtonHeight: guideButton?.getBoundingClientRect().height ?? null,
      footerWidth: footer?.width ?? null,
      sectionsWidth: sections?.width ?? null,
      supportWidth: supportStack?.width ?? null,
      siblingsWidth: siblings?.width ?? null,
      sidebarSupportVisible: !!sidebarSupport,
      bottomSupportVisible: !!bottomSupport,
      railScrollable: rail ? rail.scrollWidth > rail.clientWidth : false,
      railClientWidth: rail?.clientWidth ?? null,
      railScrollWidth: rail?.scrollWidth ?? null,
      cards,
      visibleCopyLabels,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

  expect(layout.overflow).toBeLessThanOrEqual(1);
  if (layout.viewportWidth >= 1024) {
    expect(layout.sidebarSupportVisible, 'desktop should use sidebar support content').toBe(true);
    expect(layout.bottomSupportVisible, 'desktop should move related medicines out of the sticky decision rail').toBe(true);
  } else {
    expect(layout.bottomSupportVisible, 'smaller viewports should keep support content near the bottom').toBe(true);
    expect(layout.gapSectionsToSupport ?? -999, 'mobile support stack should follow clinical sections').toBeGreaterThanOrEqual(
      -8,
    );
    expect(layout.gapSectionsToSupport ?? 999, 'mobile support stack should stay connected to clinical sections').toBeLessThanOrEqual(
      44,
    );
    expect(Math.abs((layout.supportWidth ?? 0) - (layout.sectionsWidth ?? 0)), 'mobile support stack should match section width').toBeLessThanOrEqual(2);
    expect(Math.abs((layout.siblingsWidth ?? 0) - (layout.sectionsWidth ?? 0)), 'mobile related medicines card should match section width').toBeLessThanOrEqual(2);
    expect(layout.siblingsWidth ?? 0, 'mobile related medicines should stay inside the viewport').toBeLessThanOrEqual(
      layout.viewportWidth + 1,
    );
  }
  expect(layout.gapFooterTextToGuide ?? 999).toBeGreaterThanOrEqual(8);
  expect(layout.gapFooterTextToGuide ?? 999).toBeLessThanOrEqual(24);
  expect(layout.guideHeight ?? 999).toBeLessThanOrEqual(layout.viewportWidth <= 600 ? 78 : 92);
  expect(layout.guideButtonWidth ?? 999, 'user guide launcher should be compact').toBeLessThanOrEqual(140);
  expect(layout.guideButtonHeight ?? 0, 'user guide launcher should remain tappable').toBeGreaterThanOrEqual(44);
  expect(layout.guideButtonHeight ?? 999, 'user guide launcher should stay visually small').toBeLessThanOrEqual(48);
  expect(layout.guideButtonBorderRadius ?? 0, 'user guide launcher should be pill-shaped').toBeGreaterThanOrEqual(20);
  expect(layout.guideButtonShadow, 'user guide launcher should be restrained').not.toContain('24px');
  expect(['none', 'normal', '""']).toContain(layout.guideButtonBeforeContent);
  expect(layout.guideButtonBorderTop ?? 0, 'user guide launcher should keep a fine border').toBeGreaterThanOrEqual(1);
  expect(layout.siblingsTitleColor, 'related medicines title should keep high contrast').toBe('rgb(17, 24, 39)');
  expect(layout.footerTitleColor, 'footer title should not use washed-out muted text').toBe('rgb(30, 41, 59)');
  expect(layout.footerTextColor, 'footer source text should be readable on the page background').toBe('rgb(71, 85, 105)');
  expect(layout.visibleCopyLabels, 'copy controls should not render visible labels').toEqual([]);
  expect(layout.cards.length).toBeGreaterThan(0);
  for (const card of layout.cards) {
    expect(card.height).toBeGreaterThanOrEqual(78);
    expect(
      card.background !== 'rgba(0, 0, 0, 0)' || card.backgroundImage !== 'none',
      'related medicine cards should have a solid premium surface',
    ).toBe(true);
    expect(card.shadow, 'related medicine cards should keep subtle elevation').not.toBe('none');
    expect(card.nameColor, 'related medicine names should keep high contrast').toBe('rgb(17, 24, 39)');
    expect(card.subColor, 'related medicine subtitles should be readable').toBe('rgb(66, 82, 106)');
    expect(card.tagBackground, 'related medicine tags should not float as bare low-contrast text').not.toBe('rgba(0, 0, 0, 0)');
    expect(card.nameHeight).toBeGreaterThan(0);
    expect(card.nameScrollHeight, 'related card names should not be vertically clipped').toBeLessThanOrEqual(
      card.nameClientHeight + 1,
    );
  }

  const railReach = await page.evaluate(() => {
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      }) ?? null;
    const panel = visible('.siblings-panel');
    const rail = panel?.querySelector<HTMLElement>('.siblings-cards') ?? null;
    const lastCard = rail?.querySelector<HTMLElement>('.sibling-card:last-child') ?? null;
    if (!rail || !lastCard) return null;
    rail.scrollLeft = rail.scrollWidth;
    const railRect = rail.getBoundingClientRect();
    const lastRect = lastCard.getBoundingClientRect();
    return {
      scrollable: rail.scrollWidth > rail.clientWidth,
      lastRight: lastRect.right,
      railRight: railRect.right,
    };
  });
  expect(railReach, 'related medicine rail exists').not.toBeNull();
  if (railReach?.scrollable) {
    expect(railReach.lastRight, 'last related medicine card can scroll fully into view').toBeLessThanOrEqual(
      railReach.railRight + 1,
    );
  }

  const footerFabState = await page.evaluate(async () => {
    const main = document.getElementById('main');
    if (!main) return null;
    main.scrollTo({ top: main.scrollHeight, behavior: 'instant' });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 220));
    const root = document.getElementById('mobileClinicalDock');
    const style = root ? getComputedStyle(root) : null;
    return {
      viewportWidth: window.innerWidth,
      hasFooterZone: root?.classList.contains('mobile-fab-footer-zone') ?? false,
      opacity: style?.opacity ?? null,
      pointerEvents: style?.pointerEvents ?? null,
    };
  });
  expect(footerFabState, 'footer FAB state is measurable').not.toBeNull();
  if ((footerFabState?.viewportWidth ?? 9999) <= 768) {
    expect(footerFabState?.hasFooterZone, 'mobile FAB should yield when the footer is in view').toBe(true);
    expect(footerFabState?.opacity, 'mobile FAB should fade out at the footer').toBe('0');
    expect(footerFabState?.pointerEvents, 'hidden footer FAB should not intercept taps').toBe('none');
  }
});

test('mobile stats strip attaches directly to the drug header', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) > 640, 'mobile-only stats/header attachment');
  await loadDrug(page);

  const attachment = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        width: r.width,
        borderTopLeftRadius: parseFloat(style.borderTopLeftRadius || '0'),
        borderTopRightRadius: parseFloat(style.borderTopRightRadius || '0'),
        borderTopWidth: parseFloat(style.borderTopWidth || '0'),
        borderRightWidth: parseFloat(style.borderRightWidth || '0'),
        borderBottomWidth: parseFloat(style.borderBottomWidth || '0'),
        borderLeftWidth: parseFloat(style.borderLeftWidth || '0'),
        marginTop: parseFloat(style.marginTop || '0'),
        boxShadow: style.boxShadow,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
      };
    };
    const sticky = rect('#stickyHeader');
    const stats = rect('.drug-stats-strip');
    const inner = rect('.drug-stats-strip .stats-inner');
    const itemBeforeDisplays = Array.from(document.querySelectorAll<HTMLElement>('.drug-stats-strip .stat-item')).map(
      (item) => getComputedStyle(item, '::before').display,
    );
    const dividerColors = Array.from(document.querySelectorAll<HTMLElement>('.drug-stats-strip .stat-item')).map((item) => {
      const style = getComputedStyle(item);
      return {
        right: style.borderRightColor,
        bottom: style.borderBottomColor,
      };
    });
    return {
      viewportWidth: window.innerWidth,
      sticky,
      stats,
      inner,
      gapHeaderToStats: sticky && stats ? stats.top - sticky.bottom : null,
      itemBeforeDisplays,
      dividerColors,
    };
  });

  expect(Math.abs(attachment.gapHeaderToStats ?? 999), 'mobile stats should attach directly to the drug header').toBeLessThanOrEqual(1);
  expect(attachment.stats?.left ?? 999, 'mobile stats wrapper should not float inward from the viewport').toBeLessThanOrEqual(1);
  expect(attachment.stats?.right ?? 0, 'mobile stats wrapper should reach the viewport edge').toBeGreaterThanOrEqual(
    attachment.viewportWidth - 1,
  );
  expect(attachment.stats?.marginTop ?? 999, 'mobile stats wrapper should not create a gap below the header').toBe(0);
  expect(attachment.stats?.borderTopLeftRadius ?? 999, 'mobile stats wrapper should not have a detached top-left radius').toBe(0);
  expect(attachment.stats?.borderTopRightRadius ?? 999, 'mobile stats wrapper should not have a detached top-right radius').toBe(0);
  expect(attachment.stats?.borderTopWidth ?? 999, 'mobile stats wrapper should not draw an enclosing box').toBe(0);
  expect(attachment.stats?.borderRightWidth ?? 999, 'mobile stats wrapper should not draw an enclosing box').toBe(0);
  expect(attachment.stats?.borderBottomWidth ?? 999, 'mobile stats wrapper should not draw an enclosing box').toBe(0);
  expect(attachment.stats?.borderLeftWidth ?? 999, 'mobile stats wrapper should not draw an enclosing box').toBe(0);
  expect(attachment.inner?.borderTopLeftRadius ?? 999, 'mobile stat grid should not have a detached top-left radius').toBe(0);
  expect(attachment.inner?.borderTopRightRadius ?? 999, 'mobile stat grid should not have a detached top-right radius').toBe(0);
  expect(attachment.inner?.borderTopWidth ?? 999, 'mobile stat grid should not draw an enclosing top seam').toBe(0);
  expect(attachment.inner?.borderRightWidth ?? 999, 'mobile stat grid should not draw an enclosing box').toBe(0);
  expect(attachment.inner?.borderBottomWidth ?? 999, 'mobile stat grid should not draw an enclosing box').toBe(0);
  expect(attachment.inner?.borderLeftWidth ?? 999, 'mobile stat grid should not draw an enclosing box').toBe(0);
  expect(attachment.inner?.background, 'mobile stat grid should inherit the header surface').toBe('rgba(0, 0, 0, 0)');
  expect(attachment.inner?.backgroundImage, 'mobile stat grid should not render as a separate panel').toBe('none');
  expect(attachment.itemBeforeDisplays, 'mobile stat items should not render colored accent slivers').toEqual([
    'none',
    'none',
    'none',
    'none',
  ]);
  for (const divider of attachment.dividerColors) {
    expect(divider.right, 'mobile stat divider should stay neutral').not.toBe('rgb(225, 29, 72)');
    expect(divider.bottom, 'mobile stat divider should stay neutral').not.toBe('rgb(225, 29, 72)');
  }
});

test('desktop stats strip uses the same borderless continuation and readable typography', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) <= 640, 'desktop/tablet stats treatment only');
  await loadDrug(page);

  const audit = await page.evaluate(() => {
    const read = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        borderTopWidth: parseFloat(style.borderTopWidth || '0'),
        borderRightWidth: parseFloat(style.borderRightWidth || '0'),
        borderBottomWidth: parseFloat(style.borderBottomWidth || '0'),
        borderLeftWidth: parseFloat(style.borderLeftWidth || '0'),
        borderTopLeftRadius: parseFloat(style.borderTopLeftRadius || '0'),
        borderTopRightRadius: parseFloat(style.borderTopRightRadius || '0'),
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        boxShadow: style.boxShadow,
        fontFamily: style.fontFamily,
        letterSpacing: style.letterSpacing,
        lineHeight: style.lineHeight,
      };
    };
    const itemStyles = Array.from(document.querySelectorAll<HTMLElement>('.drug-stats-strip .stat-item')).map((item) => {
      const style = getComputedStyle(item);
      return {
        beforeDisplay: getComputedStyle(item, '::before').display,
        borderTopWidth: parseFloat(style.borderTopWidth || '0'),
        borderLeftWidth: parseFloat(style.borderLeftWidth || '0'),
        borderBottomWidth: parseFloat(style.borderBottomWidth || '0'),
        borderRightWidth: parseFloat(style.borderRightWidth || '0'),
      };
    });
    const columns = getComputedStyle(document.querySelector<HTMLElement>('.drug-stats-strip .stats-inner')!)
      .gridTemplateColumns
      .split(' ')
      .filter(Boolean).length;
    const nav = read('#sectionNav');
    const navStyle = document.querySelector<HTMLElement>('#sectionNav')
      ? getComputedStyle(document.querySelector<HTMLElement>('#sectionNav')!)
      : null;
    const stats = read('.drug-stats-strip');
    return {
      viewportWidth: window.innerWidth,
      body: read('body'),
      heroName: read('.hero-name'),
      nav,
      navMarginTop: navStyle ? parseFloat(navStyle.marginTop || '0') : null,
      navMarginBottom: navStyle ? parseFloat(navStyle.marginBottom || '0') : null,
      stats,
      inner: read('.drug-stats-strip .stats-inner'),
      statLabel: read('.drug-stats-strip .stat-label'),
      statValue: read('.drug-stats-strip .stat-value'),
      gapStatsToNav: nav && stats ? nav.top - stats.bottom : null,
      columns,
      itemStyles,
    };
  });

  expect(audit.stats, 'stats wrapper exists').not.toBeNull();
  expect(audit.inner, 'stats inner exists').not.toBeNull();
  expect(audit.stats?.left, 'stats wrapper reaches viewport left').toBeLessThanOrEqual(1);
  expect(audit.stats?.right, 'stats wrapper reaches viewport right').toBeGreaterThanOrEqual(audit.viewportWidth - 1);
  expect(Math.abs(audit.gapStatsToNav ?? 999), 'section rail should attach directly below the stats strip').toBeLessThanOrEqual(1);
  expect(audit.navMarginTop ?? 999, 'section rail should not leave a detached spacer below stats').toBe(0);
  expect(audit.navMarginBottom ?? 999, 'section rail should not create a detached spacer before content').toBe(0);
  expect(audit.stats?.borderTopWidth, 'stats wrapper should not draw an enclosing box').toBe(0);
  expect(audit.stats?.borderRightWidth, 'stats wrapper should not draw an enclosing box').toBe(0);
  expect(audit.stats?.borderBottomWidth, 'stats wrapper should not draw an enclosing box').toBe(0);
  expect(audit.stats?.borderLeftWidth, 'stats wrapper should not draw an enclosing box').toBe(0);
  expect(audit.inner?.borderTopWidth, 'stats grid should not draw an enclosing box').toBe(0);
  expect(audit.inner?.borderRightWidth, 'stats grid should not draw an enclosing box').toBe(0);
  expect(audit.inner?.borderBottomWidth, 'stats grid should not draw an enclosing box').toBe(0);
  expect(audit.inner?.borderLeftWidth, 'stats grid should not draw an enclosing box').toBe(0);
  expect(audit.inner?.borderTopLeftRadius, 'stats grid should not have a detached radius').toBe(0);
  expect(audit.inner?.borderTopRightRadius, 'stats grid should not have a detached radius').toBe(0);
  expect(audit.inner?.background, 'stats grid should inherit the header surface').toBe('rgba(0, 0, 0, 0)');
  expect(audit.inner?.boxShadow, 'stats grid should not have a separate card shadow').toBe('none');
  expect(audit.itemStyles.every((item) => item.beforeDisplay === 'none'), 'stats should not show coloured slivers').toBe(true);
  expect(audit.itemStyles.some((item) => item.borderRightWidth === 1 || item.borderBottomWidth === 1), 'stats keep internal dividers').toBe(true);
  expect(audit.columns, 'desktop/tablet stats use a responsive grid').toBeGreaterThanOrEqual(2);
  expect(audit.heroName?.letterSpacing, 'hero display tracking should not be negative').toBe('normal');
  expect(audit.body?.fontFamily ?? '', 'body uses the optimized system stack').toContain('system-ui');
  expect(Number.parseFloat(audit.statLabel?.letterSpacing || '0'), 'stat label tracking is restrained').toBeLessThanOrEqual(1);
  expect(Number.parseFloat(audit.statValue?.lineHeight || '0'), 'stat value line height remains readable').toBeGreaterThan(18);
});

test('user guide closes from backdrop and close control', async ({ page }) => {
  await loadDrug(page);
  const panel = page.locator('#userGuidePanel');
  const launcher = page.locator('[data-action="open-user-guide"]');

  await launcher.click();
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#userGuideClose').click();
  await expect(panel).toHaveAttribute('aria-hidden', 'true');

  await launcher.click();
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#userGuideBackdrop').click({ position: { x: 8, y: 8 } });
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
});

test('user guide action links reuse existing app workflows', async ({ page }) => {
  await loadDrug(page);

  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('[data-guide-action="search"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#palette')).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).not.toHaveClass(/open/);

  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('[data-guide-action="context"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientPanel')).toHaveClass(/open/);
  await page.locator('#patientPanelClose').click();
  await expect(page.locator('#patientPanel')).not.toHaveClass(/open/);

  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  await page.locator('[data-guide-action="favourites"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#favouritesPanel')).toHaveClass(/open/);
  await page.locator('#favouritesPanelClose').click();
  await expect(page.locator('#favouritesPanel')).not.toHaveClass(/open/);
});

test('user guide remains viewport-contained on mobile and desktop widths', async ({ page }) => {
  for (const width of [320, 375, 430, 768, 834, 1280]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    await loadDrug(page);
    await page.locator('[data-action="open-user-guide"]').click();
    await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
    // The guide enters with a transform transition — a scale-in when centred, and
    // a slide-up from translateY(104%) when it renders as a bottom sheet (<=768px).
    // Sample the resting layout, not a transition frame: wait until it stops moving.
    await page.locator('#userGuideContent').evaluate(
      (el) =>
        new Promise<void>((resolve) => {
          let last = Number.NaN;
          let stableFrames = 0;
          const tick = () => {
            const top = el.getBoundingClientRect().top;
            if (Math.abs(top - last) < 0.5) {
              if (++stableFrames >= 3) {
                resolve();
                return;
              }
            } else {
              stableFrames = 0;
            }
            last = top;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    const fit = await page.locator('#userGuideContent').evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        docWidth: document.documentElement.scrollWidth,
      };
    });
    expect(fit.left, `${width}: guide left edge`).toBeGreaterThanOrEqual(-1);
    expect(fit.right, `${width}: guide right edge`).toBeLessThanOrEqual(fit.viewportWidth + 1);
    expect(fit.top, `${width}: guide top edge`).toBeGreaterThanOrEqual(-1);
    expect(fit.bottom, `${width}: guide bottom edge`).toBeLessThanOrEqual(fit.viewportHeight + 1);
    expect(fit.docWidth, `${width}: document width`).toBeLessThanOrEqual(fit.viewportWidth + 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'true');
  }
});

test('user guide is site-wide rather than medication-specific', async ({ page }) => {
  await loadDrug(page, 'naltrexone');
  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  const naltrexoneGuide = await page.locator('#userGuideContent').innerText();
  expect(naltrexoneGuide).toContain('Clinical Drug Guide');
  expect(naltrexoneGuide).toContain('Find a medicine');
  expect(naltrexoneGuide).not.toContain('Copy safely');
  expect(naltrexoneGuide).not.toContain('Naltrexone workflow');
  expect(naltrexoneGuide).not.toContain('Available now');
  await page.keyboard.press('Escape');

  await loadDrug(page, 'acamprosate');
  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  const acamprosateGuide = await page.locator('#userGuideContent').innerText();
  expect(acamprosateGuide).toBe(naltrexoneGuide);
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  await expectNoPageOverflow(page, `${testInfo.project.name} after ${testInfo.title}`);
  expectNoUnexpectedBrowserErrors(pageErrors.get(page)!, testInfo.project.name);
});

test('app loads, command palette searches, selects, and closes cleanly', async ({ page }) => {
  await openPalette(page);
  await expect(page.locator('#paletteTaskChips')).toBeVisible();
  await expect(page.locator('#paletteTaskChips .palette-task-chip')).toHaveCount(6);
  await expect(page.locator('#paletteTaskChips .palette-task-chip.active')).toContainText('All');
  await expect(page.locator('#paletteChips')).toBeVisible();
  await expect(page.locator('#paletteChips .palette-chip.active')).toContainText('All');

  const paletteLayout = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const chipRail = document.querySelector<HTMLElement>('#paletteChips');
    const chips = Array.from(document.querySelectorAll<HTMLElement>('#paletteChips .palette-chip')).map((chip) => {
      const r = chip.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) };
    });
    const active = document.querySelector<HTMLElement>('#paletteChips .palette-chip.active');
    const activeStyle = active ? getComputedStyle(active) : null;
    const search = rect('.palette-search-wrap');
    const searchInput = rect('#paletteInput');
    const searchStyle = document.querySelector<HTMLElement>('.palette-search-wrap')
      ? getComputedStyle(document.querySelector<HTMLElement>('.palette-search-wrap')!)
      : null;
    const rail = rect('#paletteChips');
    const taskRail = document.querySelector<HTMLElement>('#paletteTaskChips');
    const taskChips = Array.from(document.querySelectorAll<HTMLElement>('#paletteTaskChips .palette-task-chip')).map((chip) => {
      const r = chip.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) };
    });
    const activeTask = document.querySelector<HTMLElement>('#paletteTaskChips .palette-task-chip.active');
    return {
      viewportWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      railScrollWidth: chipRail?.scrollWidth ?? 0,
      railClientWidth: chipRail?.clientWidth ?? 0,
      railOverflowX: chipRail ? getComputedStyle(chipRail).overflowX : '',
      distinctTops: [...new Set(chips.map((chip) => chip.top))],
      minChipHeight: Math.min(...chips.map((chip) => chip.height)),
      activeBackground: activeStyle?.backgroundColor ?? '',
      searchHeight: search?.height ?? 0,
      searchInputHeight: searchInput?.height ?? 0,
      searchDisplay: searchStyle?.display ?? '',
      searchColumnCount: searchStyle ? searchStyle.gridTemplateColumns.split(' ').length : 0,
      searchRadius: searchStyle ? parseFloat(searchStyle.borderTopLeftRadius || '0') : 0,
      gapSearchToChips: search && rail ? rail.top - search.bottom : null,
      taskRailScrollWidth: taskRail?.scrollWidth ?? 0,
      taskRailClientWidth: taskRail?.clientWidth ?? 0,
      taskRailOverflowX: taskRail ? getComputedStyle(taskRail).overflowX : '',
      taskDistinctTops: [...new Set(taskChips.map((chip) => chip.top))],
      taskMinChipHeight: Math.min(...taskChips.map((chip) => chip.height)),
      activeTaskText: activeTask?.innerText ?? '',
    };
  });
  expect(paletteLayout.overflow).toBeLessThanOrEqual(1);
  expect(paletteLayout.searchDisplay, 'palette search should use a balanced grid layout').toBe('grid');
  expect(paletteLayout.searchColumnCount, 'palette search should align icon, input, clear, and escape areas').toBeGreaterThanOrEqual(3);
  expect(paletteLayout.searchHeight, 'palette search bar should be comfortably sized').toBeGreaterThanOrEqual(
    paletteLayout.viewportWidth <= 600 ? 48 : 50,
  );
  expect(paletteLayout.searchHeight, 'palette search bar should not become oversized').toBeLessThanOrEqual(
    paletteLayout.viewportWidth <= 600 ? 54 : 58,
  );
  expect(paletteLayout.searchInputHeight, 'input itself should not create a cramped inner highlighted strip').toBeLessThan(
    paletteLayout.searchHeight - 6,
  );
  expect(paletteLayout.searchRadius, 'palette search radius should be polished but not excessive').toBeGreaterThanOrEqual(12);
  expect(paletteLayout.searchRadius, 'palette search radius should be polished but not excessive').toBeLessThanOrEqual(16);
  expect(['auto', 'scroll']).toContain(paletteLayout.railOverflowX);
  expect(paletteLayout.railScrollWidth).toBeGreaterThanOrEqual(paletteLayout.railClientWidth);
  expect(paletteLayout.distinctTops.length, 'palette category chips should stay on one horizontal rail').toBe(1);
  expect(paletteLayout.minChipHeight, 'palette category chips should remain tappable').toBeGreaterThanOrEqual(
    paletteLayout.viewportWidth <= 600 ? 44 : 30,
  );
  expect(paletteLayout.activeBackground, 'active palette category should be visibly selected').not.toBe('rgba(0, 0, 0, 0)');
  expect(paletteLayout.gapSearchToChips ?? 999, 'search and category rail spacing should be compact').toBeLessThanOrEqual(12);
  expect(['auto', 'scroll']).toContain(paletteLayout.taskRailOverflowX);
  expect(paletteLayout.taskRailScrollWidth).toBeGreaterThanOrEqual(paletteLayout.taskRailClientWidth);
  expect(paletteLayout.taskDistinctTops.length, 'palette task chips should stay on one horizontal rail').toBe(1);
  expect(paletteLayout.taskMinChipHeight, 'palette task chips should remain tappable').toBeGreaterThanOrEqual(
    paletteLayout.viewportWidth <= 600 ? 44 : 30,
  );
  expect(paletteLayout.activeTaskText, 'task filter starts on All').toContain('All');

  await page.locator('#paletteChips .palette-chip[data-chip="Addiction Medicine"]').click();
  await expect(page.locator('#paletteClassChips')).toBeVisible();
  await expect(page.locator('#paletteClassChips .palette-class-chip.active')).toContainText('All classes');
  await page.locator('#paletteTaskChips .palette-task-chip[data-task-filter="safety"]').click();
  await expect(page.locator('#paletteTaskChips .palette-task-chip.active')).toContainText('Safety');
  const classChipLayout = await page.evaluate(() => {
    const classRail = document.querySelector<HTMLElement>('#paletteClassChips');
    const chips = Array.from(document.querySelectorAll<HTMLElement>('#paletteClassChips .palette-class-chip')).map((chip) => {
      const r = chip.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height) };
    });
    return {
      viewportWidth: window.innerWidth,
      railScrollWidth: classRail?.scrollWidth ?? 0,
      railClientWidth: classRail?.clientWidth ?? 0,
      railOverflowX: classRail ? getComputedStyle(classRail).overflowX : '',
      distinctTops: [...new Set(chips.map((chip) => chip.top))],
      minChipHeight: Math.min(...chips.map((chip) => chip.height)),
    };
  });
  expect(['auto', 'scroll']).toContain(classChipLayout.railOverflowX);
  expect(classChipLayout.railScrollWidth).toBeGreaterThanOrEqual(classChipLayout.railClientWidth);
  expect(classChipLayout.distinctTops.length, 'palette class chips should stay on one horizontal rail').toBe(1);
  expect(classChipLayout.minChipHeight, 'palette class chips should remain tappable').toBeGreaterThanOrEqual(
    classChipLayout.viewportWidth <= 600 ? 44 : 28,
  );

  await page.locator('#paletteInput').fill('acamprosate');
  await expect(page.locator('#paletteFooterCount')).toContainText(' of ');
  await expect(page.locator('#paletteFooterCount')).toContainText('Safety');
  await page.locator('#paletteList .cat-group .nav-item:visible').first().click();

  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');
  await expectVisibleSurfaceIntegrity(page);
  await expectNoPageOverflow(page, 'palette search');
});

test('header favourites panel stores, filters, opens, removes, and persists medications', async ({ page }) => {
  await loadDrug(page);
  await expect(page.locator('#favouritesBtnCount')).toHaveText('0');

  await openFavourites(page);
  await expect(page.locator('#favouritesEmpty')).toContainText('No favourites yet');
  await page.keyboard.press('Escape');
  await expect(page.locator('#favouritesPanel')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#favBtn').click();
  await expect(page.locator('#favouritesBtn')).toHaveClass(/has-favourites/);
  await expect(page.locator('#favouritesBtnCount')).toHaveText('1');

  await openFavourites(page);
  await expect(page.locator('.favourite-item')).toHaveCount(1);
  await expect(page.locator('.favourite-item')).toContainText('Acamprosate');
  await page.locator('#favouritesSearch').fill('acam');
  await expect(page.locator('#favouritesSummary')).toContainText('1 of 1 shown');
  await page.locator('#favouritesSearch').fill('no-match');
  await expect(page.locator('#favouritesEmpty')).toContainText('No favourites match');
  await page.locator('#favouritesSearch').fill('');
  await page.locator('.favourite-open').first().click();
  await expect(page.locator('#favouritesPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');

  await page.reload();
  await expect(page.locator('#favouritesBtnCount')).toHaveText('1', { timeout: 15_000 });
  await openFavourites(page);
  await page.locator('.favourite-remove').first().click();
  await expect(page.locator('#favouritesBtnCount')).toHaveText('0');
  await expect(page.locator('#favouritesEmpty')).toContainText('No favourites yet');
  await expect(page.locator('#favBtn')).not.toHaveClass(/active/);
});

test('header favourites control and drawer stay within narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await loadDrug(page);
  await page.locator('#favBtn').click();
  await openFavourites(page);
  await expect(page.locator('#favouritesBtnText')).toBeHidden();
  await expect(page.locator('#favouritesPanelContent')).toBeVisible();

  const fit = await page.evaluate(() => {
    const header = document.getElementById('appBar')?.getBoundingClientRect();
    const panel = document.getElementById('favouritesPanelContent')?.getBoundingClientRect();
    const title = document.querySelector<HTMLElement>('.favourites-panel-title');
    const titleStyle = title ? getComputedStyle(title) : null;
    const docWidth = document.documentElement.scrollWidth;
    return {
      viewportWidth: window.innerWidth,
      docWidth,
      headerLeft: Math.round(header?.left ?? 0),
      headerRight: Math.round(header?.right ?? 0),
      panelLeft: Math.round(panel?.left ?? 0),
      panelRight: Math.round(panel?.right ?? 0),
      titleText: title?.textContent?.trim() ?? '',
      titleOpacity: titleStyle ? Number.parseFloat(titleStyle.opacity || '1') : 0,
      titleColor: titleStyle?.color ?? '',
    };
  });
  expect(fit.docWidth, 'mobile document width').toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.headerLeft, 'header left edge').toBeGreaterThanOrEqual(-1);
  expect(fit.headerRight, 'header right edge').toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.panelLeft, 'favourites panel left edge').toBeGreaterThanOrEqual(-1);
  expect(fit.panelRight, 'favourites panel right edge').toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.titleText, 'favourites panel title is present').toContain('Favourite medications');
  expect(fit.titleOpacity, 'favourites panel title should not be faded into the header').toBeGreaterThanOrEqual(0.95);
  expect(fit.titleColor, 'favourites panel title should use a visible ink colour').not.toBe('rgba(0, 0, 0, 0)');
});

test('visible mobile controls keep functional touch targets across primary surfaces', async ({ page }) => {
  await loadDrug(page);
  await expectMobileTouchTargets(page, 'drug page controls', [
    '#favouritesBtn',
    '#patientBtn',
    '#paletteBtn',
    '.hero-schedule',
    '.hero-compare-btn',
    '.fav-btn',
    '.sec-nav-chip',
    '.sec-collapse-all-btn',
    '.quick-prescribing-launch [data-action="open-quick-prescribing"]',
    '.siblings-panel-class-btn',
  ]);

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expectMobileTouchTargets(page, 'palette controls', [
    '#paletteInput',
    '.palette-chip',
    '.palette-task-chip',
    '.palette-class-chip',
    '#palettePanel .nav-item',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await expectMobileTouchTargets(page, 'patient context controls', [
    '.pp-close',
    '.pp-field input',
    '.pp-field select',
    '.pp-sex-btn',
    '.pp-checkbox-row',
    '.pp-btn-primary',
    '.pp-btn-secondary',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('[data-action="open-quick-prescribing"]').click();
  await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'false');
  await expectMobileTouchTargets(page, 'quick prescribing controls', [
    '.quick-prescribing-close',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#quickPrescribingPanel')).toHaveAttribute('aria-hidden', 'true');

  await openFavourites(page);
  await expectMobileTouchTargets(page, 'favourites controls', [
    '#favouritesSearch',
    '.favourites-close',
    '#favouritesSearchOpen',
    '.favourite-open',
    '.favourite-remove',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#favouritesPanel')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('[data-action="open-user-guide"]').click();
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'false');
  await expectMobileTouchTargets(page, 'user guide controls', ['.user-guide-close']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#userGuidePanel')).toHaveAttribute('aria-hidden', 'true');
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

test('mobile patient context sheet keeps actions clear of clinical fields', async ({ page }) => {
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth > 640) test.skip(true, 'mobile patient sheet layout only applies at phone widths');

  await loadDrug(page);
  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');
  await page.waitForFunction(() => {
    const el = document.getElementById('patientPanelContent');
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.top >= -1 && rect.bottom <= window.innerHeight + 2;
  });

  const layout = await page.evaluate(() => {
    const panel = document.getElementById('patientPanelContent') as HTMLElement | null;
    const body = panel?.querySelector('.pp-body') as HTMLElement | null;
    const actions = panel?.querySelector('.pp-actions') as HTMLElement | null;
    const disclaimer = panel?.querySelector('.pp-disclaimer') as HTMLElement | null;
    const defaultSex = document.getElementById('ppSexNone') as HTMLElement | null;
    if (body) body.scrollTop = body.scrollHeight;
    const checkboxRects = Array.from(document.querySelectorAll<HTMLElement>('#patientPanelContent .pp-checkbox-row')).map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
      };
    });
    const panelRect = panel?.getBoundingClientRect();
    const bodyRect = body?.getBoundingClientRect();
    const actionsRect = actions?.getBoundingClientRect();
    const disclaimerRect = disclaimer?.getBoundingClientRect();
    const actionsStyle = actions ? getComputedStyle(actions) : null;
    const defaultSexStyle = defaultSex ? getComputedStyle(defaultSex) : null;
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      panel: panelRect
        ? {
            top: Math.round(panelRect.top),
            right: Math.round(panelRect.right),
            bottom: Math.round(panelRect.bottom),
            left: Math.round(panelRect.left),
            height: Math.round(panelRect.height),
          }
        : null,
      body: bodyRect
        ? {
            top: Math.round(bodyRect.top),
            bottom: Math.round(bodyRect.bottom),
            overflowY: body ? getComputedStyle(body).overflowY : '',
          }
        : null,
      actions: actionsRect
        ? {
            top: Math.round(actionsRect.top),
            bottom: Math.round(actionsRect.bottom),
            position: actionsStyle?.position ?? '',
            display: actionsStyle?.display ?? '',
          }
        : null,
      disclaimer: disclaimerRect
        ? {
            top: Math.round(disclaimerRect.top),
            bottom: Math.round(disclaimerRect.bottom),
          }
        : null,
      checkboxRects,
      defaultSexBg: defaultSexStyle?.backgroundColor ?? '',
      defaultSexColor: defaultSexStyle?.color ?? '',
    };
  });

  expect(layout.panel, 'patient sheet panel is present').not.toBeNull();
  expect(layout.body, 'patient sheet body is present').not.toBeNull();
  expect(layout.actions, 'patient sheet actions are present').not.toBeNull();
  expect(layout.disclaimer, 'patient sheet disclaimer is present').not.toBeNull();
  expect(layout.panel?.left, 'panel left edge').toBeGreaterThanOrEqual(-1);
  expect(layout.panel?.right, 'panel right edge').toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.panel?.top, 'panel top edge').toBeGreaterThanOrEqual(-1);
  expect(layout.panel?.bottom, 'panel bottom edge').toBeLessThanOrEqual(layout.viewportHeight + 1);
  expect(layout.panel?.height, 'panel fills the phone viewport').toBeGreaterThanOrEqual(layout.viewportHeight - 1);
  expect(layout.body?.overflowY, 'only the form body scrolls').toMatch(/auto|scroll/);
  expect(layout.body?.bottom, 'body ends before the action bar').toBeLessThanOrEqual((layout.actions?.top ?? 0) + 1);
  expect(layout.actions?.position, 'actions are not sticky over fields').not.toBe('sticky');
  expect(layout.actions?.top, 'actions sit below the scroll body').toBeGreaterThanOrEqual(layout.body?.bottom ?? 0);
  expect(layout.disclaimer?.top, 'disclaimer follows the action row').toBeGreaterThanOrEqual(layout.actions?.bottom ?? 0);
  expect(layout.disclaimer?.bottom, 'disclaimer remains inside viewport').toBeLessThanOrEqual(layout.viewportHeight + 1);
  expect(layout.checkboxRects.length, 'allergy options render').toBeGreaterThanOrEqual(6);
  const lastCheckbox = layout.checkboxRects.at(-1);
  expect(lastCheckbox?.bottom, 'last allergy option is not covered by actions').toBeLessThanOrEqual((layout.actions?.top ?? 0) - 1);
  expect(layout.defaultSexBg, 'default not-specified state is muted, not primary blue').not.toBe('rgb(37, 99, 235)');
  expect(layout.defaultSexColor, 'default not-specified text remains readable').not.toBe('rgb(255, 255, 255)');

  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
});

test('mobile search popup hides filter scrollbars and keeps results contained', async ({ page }) => {
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth > 640) test.skip(true, 'mobile search popup layout only applies at phone widths');

  await loadDrug(page);
  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await page.waitForFunction(() => {
    const panel = document.getElementById('palettePanel');
    if (!panel) return false;
    const rect = panel.getBoundingClientRect();
    return rect.top >= -1 && rect.bottom <= window.innerHeight + 2;
  });

  const palette = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const scrollbar = getComputedStyle(el, '::-webkit-scrollbar');
      return {
        top: Math.round(box.top),
        right: Math.round(box.right),
        bottom: Math.round(box.bottom),
        left: Math.round(box.left),
        width: Math.round(box.width),
        height: Math.round(box.height),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        overflowX: style.overflowX,
        scrollbarWidth: style.scrollbarWidth,
        webkitScrollbarDisplay: scrollbar.display,
        webkitScrollbarHeight: scrollbar.height,
      };
    };
    const rowRects = Array.from(document.querySelectorAll<HTMLElement>('#palettePanel .nav-item')).slice(0, 6).map((row) => {
      const box = row.getBoundingClientRect();
      const style = getComputedStyle(row);
      return {
        right: Math.round(box.right),
        width: Math.round(box.width),
        minHeight: Math.round(box.height),
        borderLeftWidth: parseFloat(style.borderLeftWidth || '0'),
      };
    });
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      panel: rect('#palettePanel'),
      search: rect('#palettePanel .palette-search-wrap'),
      chips: rect('#paletteChips'),
      taskChips: rect('#paletteTaskChips'),
      list: rect('#palettePanel #paletteList'),
      footer: rect('#paletteFooter'),
      rows: rowRects,
    };
  });

  expect(palette.panel, 'palette panel exists').not.toBeNull();
  expect(palette.search, 'palette search exists').not.toBeNull();
  expect(palette.footer, 'palette footer exists').not.toBeNull();
  expect(palette.panel?.left, 'palette left edge').toBeGreaterThanOrEqual(-1);
  expect(palette.panel?.right, 'palette right edge').toBeLessThanOrEqual(palette.viewportWidth + 1);
  expect(palette.panel?.top, 'palette top edge').toBeGreaterThanOrEqual(-1);
  expect(palette.panel?.bottom, 'palette bottom edge').toBeLessThanOrEqual(palette.viewportHeight + 1);
  expect(palette.search?.height, 'search field remains touchable').toBeGreaterThanOrEqual(52);
  for (const rail of [palette.chips, palette.taskChips]) {
    expect(rail?.overflowX, 'filter rail remains horizontally scrollable').toMatch(/auto|scroll/);
    expect(rail?.scrollbarWidth, 'filter rail hides Firefox scrollbar').toBe('none');
    expect(['none', 'inline'], 'filter rail hides Chromium scrollbar').toContain(rail?.webkitScrollbarDisplay);
    expect(Number.parseFloat(rail?.webkitScrollbarHeight || '0'), 'filter rail has no visible horizontal scrollbar').toBe(0);
    expect(rail?.right, 'filter rail stays inside panel').toBeLessThanOrEqual((palette.panel?.right ?? 0) + 1);
  }
  expect(palette.list?.overflowX, 'result list should not horizontally scroll').toBe('hidden');
  expect(palette.footer?.bottom, 'footer remains inside popup').toBeLessThanOrEqual((palette.panel?.bottom ?? 0) + 1);
  for (const row of palette.rows) {
    expect(row.right, 'result row stays inside popup').toBeLessThanOrEqual((palette.panel?.right ?? 0) + 1);
    expect(row.minHeight, 'result row keeps readable touch height').toBeGreaterThanOrEqual(78);
    expect(row.borderLeftWidth, 'result rows avoid a heavy left rail').toBeLessThanOrEqual(1);
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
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
  await expect
    .poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx')))
    .toBeNull();

  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#patientBtn')).toHaveClass(/has-context/);
  const alertBanner = page.locator('#patientAlertBanner');
  await expect(alertBanner).toBeVisible();
  await expect(alertBanner.locator('.pa-marker')).toBeVisible();
  await expect(alertBanner.locator('.pa-summary-item').first()).toBeVisible();
  await expect(alertBanner.locator('.pa-section-link').first()).toBeVisible();
  await expect(page.locator('#patientContextSummary')).toHaveCount(0);
  const alertFit = await alertBanner.evaluate((el) => {
    const banner = el.getBoundingClientRect();
    const mainColumn = document.querySelector('.clinical-main-column')?.getBoundingClientRect();
    const action = el.querySelector('.pa-section-link')?.getBoundingClientRect();
    const summaryItems = Array.from(el.querySelectorAll<HTMLElement>('.pa-summary-item')).map((item) => {
      const itemRect = item.getBoundingClientRect();
      return {
        left: Math.round(itemRect.left),
        right: Math.round(itemRect.right),
        width: Math.round(itemRect.width),
        text: item.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      };
    });
    const legacyCount = document.querySelectorAll('.pa-icon, .pa-body, .pa-list, .pa-links').length;
    return {
      bannerLeft: Math.round(banner.left),
      bannerTop: Math.round(banner.top),
      bannerRight: Math.round(banner.right),
      bannerWidth: Math.round(banner.width),
      mainLeft: mainColumn ? Math.round(mainColumn.left) : null,
      mainRight: mainColumn ? Math.round(mainColumn.right) : null,
      mainWidth: mainColumn ? Math.round(mainColumn.width) : null,
      actionLeft: action ? Math.round(action.left) : null,
      actionRight: action ? Math.round(action.right) : null,
      summaryItems,
      legacyCount,
      viewportWidth: window.innerWidth,
    };
  });
  expect(alertFit.legacyCount, 'patient alert should not render legacy list/card markup').toBe(0);
  expect(alertFit.bannerLeft, 'patient alert left edge').toBeGreaterThanOrEqual(-1);
  expect(alertFit.bannerRight, 'patient alert right edge').toBeLessThanOrEqual(alertFit.viewportWidth + 1);
  expect(alertFit.mainLeft, 'patient alert belongs to the clinical content column').not.toBeNull();
  expect(alertFit.bannerLeft, 'patient alert aligns with clinical content left edge').toBeGreaterThanOrEqual((alertFit.mainLeft ?? 0) - 1);
  expect(alertFit.bannerRight, 'patient alert aligns with clinical content right edge').toBeLessThanOrEqual((alertFit.mainRight ?? alertFit.viewportWidth) + 1);
  expect(alertFit.bannerWidth, 'patient alert should stay compact in the clinical content column').toBeLessThanOrEqual(
    (alertFit.mainWidth ?? alertFit.viewportWidth) + 1,
  );
  expect(alertFit.summaryItems.length, 'patient alert should show matched patient-specific rows').toBeGreaterThan(0);
  expect(alertFit.summaryItems.map((item) => item.text).join(' '), 'patient alert should include matched renal context').toContain('serum creatinine');
  for (const item of alertFit.summaryItems) {
    expect(item.left, `${item.text} item left edge`).toBeGreaterThanOrEqual(alertFit.bannerLeft - 1);
    expect(item.right, `${item.text} item right edge`).toBeLessThanOrEqual(alertFit.bannerRight + 1);
  }
  expect(alertFit.actionLeft, 'patient alert action left edge').toBeGreaterThanOrEqual(alertFit.bannerLeft - 1);
  expect(alertFit.actionRight, 'patient alert action right edge').toBeLessThanOrEqual(alertFit.bannerRight + 1);
  await expect(page.locator('.pc-row-egfr').first()).toBeAttached();

  await page.locator('#patientBtn').click();
  await expect(page.locator('#ppActiveChips')).toContainText('72 years');
  await expect(page.locator('#ppActiveChips')).toContainText('SCr 121');
  await expect(page.locator('#ppLivePreview')).toContainText(/matching row|No matching rows/);
  await page.locator('#ppClear').click();
  await expect(page.locator('#patientBtn')).not.toHaveClass(/has-context/);
  await expect(page.locator('#patientContextSummary')).toHaveCount(0);
  await expect
    .poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx')))
    .toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
});

test('legacy stored patient context is ignored and can be explicitly removed', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'cg_patient_ctx',
      JSON.stringify({ age: '88', scr: '121', egfr: '30', pregnancy: 'pregnant', allergies: ['pcn'] }),
    );
  });
  await loadDrug(page);

  await expect(page.locator('#patientBtn')).not.toHaveClass(/has-context/);
  await page.locator('#patientBtn').click();
  await expect(page.locator('#ppStorageNotice')).toBeVisible();
  await expect(page.locator('#ppStorageNotice')).toContainText('Previously saved patient context was found');
  await expect(page.locator('#ppAge')).toHaveValue('');
  await expect(page.locator('#ppScr')).toHaveValue('');
  await expect(page.locator('#ppEgfr')).toHaveValue('');
  await expect(page.locator('#ppPregnancy')).toHaveValue('none');
  await expect(page.locator('#ppAllergyPcn')).not.toBeChecked();

  await page.locator('#ppRemoveStored').click();
  await expect(page.locator('#ppStorageNotice')).toBeHidden();
  await expect(page.locator('#ppValidation')).toContainText('Stored patient context was removed');
  await expect
    .poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx')))
    .toBeNull();
});

test('drug detail layout keeps hero, stats, sections, and section nav usable', async ({ page }) => {
  await loadDrug(page);
  await expectVisibleSurfaceIntegrity(page);
  await expectStickyTopStackUsable(page, 'initial sticky top stack');
  await expect(page.locator('.sections > .clinical-task-wrap')).toHaveCount(0);
  await expect(page.locator('.decision-panel .patient-context-summary')).toHaveCount(0);
  await expect(page.locator('.decision-panel .source-status-card')).toHaveCount(0);
  await expect(page.locator('.decision-panel .decision-compare-btn')).toHaveCount(0);
  await expect(page.locator('.decision-important-column > :visible')).toHaveCount(1);
  await expect(page.locator('.drug-stats-strip .stat-item')).toHaveCount(4);
  const decisionLayout = await page.evaluate(() => {
    const isVisible = (el: HTMLElement | null) => {
      if (!el) return false;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    };
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        bottom: Math.round(box.bottom),
        display: style.display,
        height: Math.round(box.height),
        left: Math.round(box.left),
        position: style.position,
        right: Math.round(box.right),
        top: Math.round(box.top),
        width: Math.round(box.width),
      };
    };
    const sidebarBrief = rect('.decision-panel .clinical-brief');
    const bottomBrief = rect('.drug-priority-strip .clinical-brief');
    const visibleBriefSelector = window.innerWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief';
    const brief = rect(visibleBriefSelector);
    const priorityStrip = rect('.drug-priority-strip');
    const statsStrip = rect('.drug-stats-strip');
    const hero = rect('.sticky-header');
    const dock = rect('#mobileClinicalDock');
    const nav = rect('.section-nav-wrap');
    const quickLaunch = rect('.quick-prescribing-launch');
    const panel = rect('.decision-panel');
    const mainColumn = rect('.clinical-main-column');
    const bottomSiblings = rect('.drug-priority-strip .siblings-panel');
    const sidebarSupport = document.querySelector<HTMLElement>('.drug-support-stack-sidebar');
    const bottomSupport = document.querySelector<HTMLElement>('.drug-support-stack-bottom');
    const quickChipWidths = Array.from(document.querySelectorAll<HTMLElement>('.quick-prescribing-launch .quick-launch-chip'))
      .filter(isVisible)
      .map((chip) => Math.round(chip.getBoundingClientRect().width));
    const decisionChildOrder = Array.from(document.querySelectorAll<HTMLElement>('.decision-panel > *')).map((el) =>
      Array.from(el.classList).join('.')
    );
    const statsColumns = getComputedStyle(document.querySelector<HTMLElement>('.drug-stats-strip .stats-inner')!).gridTemplateColumns.split(' ').filter(Boolean).length;
    const sections = rect('.sections');
    return {
      brief,
      bottomBrief,
      bottomSupportVisible: isVisible(bottomSupport),
      decisionChildOrder,
      dock,
      hero,
      mainColumn,
      nav,
      panel,
      priorityStrip,
      quickChipWidths,
      quickLaunch,
      bottomSiblings,
      sections,
      sidebarBrief,
      sidebarSupportVisible: isVisible(sidebarSupport),
      statsColumns,
      statsStrip,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    };
  });
  expect(decisionLayout.panel, 'decision panel exists').not.toBeNull();
  expect(decisionLayout.statsStrip, 'stats strip exists in the medication header stack').not.toBeNull();
  expect(decisionLayout.brief, 'What matters now exists in the active support area').not.toBeNull();
  expect(decisionLayout.quickLaunch, 'quick prescribing launcher exists in important column').not.toBeNull();
  expect(
    decisionLayout.quickLaunch!.height,
    'quick prescribing launcher should stay compact after polish',
  ).toBeLessThanOrEqual(decisionLayout.viewportWidth >= 1024 ? 176 : 184);
  if (decisionLayout.quickChipWidths.length > 1) {
    expect(
      Math.max(...decisionLayout.quickChipWidths) - Math.min(...decisionLayout.quickChipWidths),
      'quick prescribing chips should align symmetrically',
    ).toBeLessThanOrEqual(2);
  }
  expect(
    decisionLayout.decisionChildOrder[0],
    'decision panel starts with the compact prescribing support column',
  ).toContain('decision-important-column');
  if (decisionLayout.viewportWidth <= 768) {
    expect(decisionLayout.nav!.display, 'mobile hides the top section rail').toBe('none');
    expect(decisionLayout.dock!.display, 'mobile FAB is the primary shortcut layer').not.toBe('none');
    expect(decisionLayout.statsStrip!.top, 'mobile stats strip sits under the header area').toBeGreaterThanOrEqual(
      decisionLayout.hero!.bottom - 1,
    );
    expect(decisionLayout.bottomSupportVisible, 'mobile uses the bottom support stack').toBe(true);
    expect(decisionLayout.sidebarSupportVisible, 'mobile hides the sidebar support stack').toBe(false);
    expect(decisionLayout.brief!.top, 'mobile What matters now sits after the clinical sections').toBeGreaterThanOrEqual(
      decisionLayout.sections!.bottom - 1,
    );
    expect(decisionLayout.bottomSiblings!.top, 'mobile Also in this class sits after What matters now').toBeGreaterThanOrEqual(
      decisionLayout.brief!.bottom - 1,
    );
    expect(Math.abs(decisionLayout.brief!.width - decisionLayout.sections!.width), 'mobile What matters now matches section card width').toBeLessThanOrEqual(2);
    expect(Math.abs(decisionLayout.bottomSiblings!.width - decisionLayout.sections!.width), 'mobile Also in this class matches section card width').toBeLessThanOrEqual(2);
    expect(decisionLayout.panel!.left, 'mobile decision summary stays inside the viewport').toBeGreaterThanOrEqual(-1);
    expect(decisionLayout.panel!.right, 'mobile decision summary stays inside the viewport').toBeLessThanOrEqual(
      decisionLayout.viewportWidth + 1,
    );
  } else {
    expect(decisionLayout.nav!.display, 'desktop keeps the top section rail').not.toBe('none');
    expect(decisionLayout.statsStrip!.top, 'desktop stats strip sits directly below the medication header').toBeGreaterThanOrEqual(
      decisionLayout.hero!.bottom - 1,
    );
    expect(decisionLayout.nav!.top, 'desktop section navigation sits directly below stats').toBeGreaterThanOrEqual(
      decisionLayout.statsStrip!.bottom - 1,
    );
    expect(decisionLayout.statsColumns, 'stats strip uses the responsive desktop/tablet grid').toBe(
      decisionLayout.viewportWidth >= 901 ? 4 : 2,
    );
    if (decisionLayout.viewportWidth >= 1024) {
      expect(decisionLayout.panel!.position, 'desktop decision panel is sticky').toBe('sticky');
      expect(decisionLayout.panel!.left, 'desktop panel sits to the right of main sections').toBeGreaterThan(
        decisionLayout.mainColumn!.right - 1,
      );
      expect(decisionLayout.panel!.width, 'desktop decision panel keeps a clinical sidebar width').toBeGreaterThanOrEqual(
        340,
      );
      expect(decisionLayout.panel!.width, 'desktop decision panel avoids crowding main content').toBeLessThanOrEqual(400);
      expect(decisionLayout.sidebarSupportVisible, 'desktop shows the sidebar support stack').toBe(true);
      expect(decisionLayout.bottomSupportVisible, 'desktop keeps related-class discovery below the primary workspace').toBe(true);
      expect(decisionLayout.sidebarBrief, 'desktop What matters now is in the sidebar').not.toBeNull();
      expect(decisionLayout.bottomBrief!.display, 'desktop avoids duplicating What matters now in the bottom stack').toBe('none');
      expect(decisionLayout.sidebarBrief!.top, 'desktop sidebar brief sits below the prescribing control').toBeGreaterThan(
        decisionLayout.quickLaunch!.bottom - 1,
      );
    } else {
      expect(decisionLayout.bottomSupportVisible, 'tablet uses the bottom support stack').toBe(true);
      expect(decisionLayout.sidebarSupportVisible, 'tablet hides the sidebar support stack').toBe(false);
      expect(decisionLayout.brief!.top, 'tablet What matters now sits after the clinical sections').toBeGreaterThanOrEqual(
        decisionLayout.sections!.bottom - 1,
      );
      expect(decisionLayout.bottomSiblings!.top, 'tablet Also in this class sits after What matters now').toBeGreaterThanOrEqual(
        decisionLayout.brief!.bottom - 1,
      );
      expect(Math.abs(decisionLayout.brief!.width - decisionLayout.sections!.width), 'tablet What matters now matches section card width').toBeLessThanOrEqual(2);
      expect(Math.abs(decisionLayout.bottomSiblings!.width - decisionLayout.sections!.width), 'tablet Also in this class matches section card width').toBeLessThanOrEqual(2);
    }
  }
  const visibleBriefSelector = (page.viewportSize()?.width ?? 1280) >= 1024
    ? '.decision-panel .clinical-brief'
    : '.drug-priority-strip .clinical-brief';
  const briefHeaderFit = await page.locator(`${visibleBriefSelector} .clinical-brief-head`).evaluate((head) => {
    const grid = head.closest<HTMLElement>('.clinical-brief')?.querySelector<HTMLElement>('.clinical-brief-grid');
    const headRect = head.getBoundingClientRect();
    return {
      height: Math.round(headRect.height),
      gridGap: grid ? Math.round(grid.getBoundingClientRect().top - headRect.bottom) : null,
      copyControls: head.querySelectorAll('.copy-action, .clinical-copy').length,
    };
  });
  expect(briefHeaderFit.height, 'clinical brief header should stay compact').toBeLessThanOrEqual(96);
  expect(briefHeaderFit.copyControls, 'clinical brief header should not include copy controls').toBe(0);
  expect(briefHeaderFit.gridGap, 'clinical brief grid should connect to the header').toBeLessThanOrEqual(1);
  const briefLabelFit = await page.locator(visibleBriefSelector).evaluate((brief) => {
    const labels = Array.from(brief.querySelectorAll<HTMLElement>('.clinical-brief-label')).map((label) => {
      const item = label.closest<HTMLElement>('.clinical-brief-item');
      const labelRect = label.getBoundingClientRect();
      const itemRect = item?.getBoundingClientRect();
      const style = getComputedStyle(label);
      return {
        text: label.textContent?.trim() ?? '',
        labelWidth: Math.round(labelRect.width),
        itemWidth: Math.round(itemRect?.width ?? 0),
        display: style.display,
        color: style.color,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        borderRadius: parseFloat(style.borderTopLeftRadius || '0'),
        height: Math.round(labelRect.height),
      };
    });
    const briefRect = brief.getBoundingClientRect();
    const gridStyle = getComputedStyle(brief.querySelector<HTMLElement>('.clinical-brief-grid')!);
    return {
      labels,
      gridColumns: gridStyle.gridTemplateColumns.split(' ').filter(Boolean).length,
      overflow: Math.max(0, Math.round(brief.scrollWidth - brief.clientWidth)),
      left: Math.round(briefRect.left),
      right: Math.round(briefRect.right),
      viewportWidth: window.innerWidth,
    };
  });
  expect(briefLabelFit.labels.map((label) => label.text)).toEqual(['Can prescribe?', 'Dose', 'Avoid', 'Monitor']);
  expect(briefLabelFit.gridColumns, 'priority tab uses responsive important boxes').toBe(
    briefLabelFit.viewportWidth >= 1024 ? 2 : briefLabelFit.viewportWidth <= 360 ? 1 : briefLabelFit.viewportWidth <= 768 ? 2 : 4,
  );
  expect(briefLabelFit.overflow, 'clinical brief should not create horizontal overflow').toBeLessThanOrEqual(1);
  expect(briefLabelFit.left, 'clinical brief left edge').toBeGreaterThanOrEqual(-1);
  expect(briefLabelFit.right, 'clinical brief right edge').toBeLessThanOrEqual(briefLabelFit.viewportWidth + 1);
  for (const label of briefLabelFit.labels) {
    expect(label.display, `${label.text} should render as a compact label chip`).toBe('flex');
    expect(label.labelWidth, `${label.text} should not span the full item width`).toBeLessThan(
      Math.max(120, label.itemWidth * 0.62),
    );
    const minLabelHeight = briefLabelFit.viewportWidth <= 360 ? 17 : 20;
    expect(label.height, `${label.text} should remain a readable metadata chip`).toBeGreaterThanOrEqual(minLabelHeight);
    expect(label.borderRadius, `${label.text} should be pill-shaped`).toBeGreaterThanOrEqual(10);
    expect(
      label.background !== 'rgba(0, 0, 0, 0)' || label.backgroundImage !== 'none',
      `${label.text} should have an intentional visible label surface`,
    ).toBe(true);
    expect(label.color, `${label.text} should not be invisible`).not.toBe('rgba(0, 0, 0, 0)');
  }
  await expect(page.locator('.copy-action')).toHaveCount(0);
  await expect(page.locator('.cell-copy')).toHaveCount(0);
  await expect(page.locator('.stat-card')).toHaveCount(0);
  await expect(page.locator('.stat-item')).toHaveCount(4);
  await expect(page.locator('.stats-inner')).toContainText('Max Dose');
  await expect(page.locator('.stats-inner')).toContainText('Usual Dose');
  await expect(page.locator('.stats-inner')).toContainText('Half-life');
  await expect(page.locator('.stats-inner')).toContainText('Onset');
  const usualDoseValue = await page.locator('.stat-item').filter({ hasText: 'Usual Dose' }).locator('.stat-value').innerText();
  expect(usualDoseValue, 'usual dose should be a compact numeric dose only').toBe('666 mg');
  expect(usualDoseValue, 'usual dose should not include route or timing instructions').not.toMatch(/\b(PO|BD|TDS|daily|with meals)\b/i);
  await expect(page.locator('.stats-inner')).not.toContainText('Renal Adj.');
  await expect(page.locator('.stats-inner')).not.toContainText('Efficacy');
  await expect(page.locator('.stats-inner')).not.toContainText('Safety check');
  await expect(page.locator('.stats-inner')).not.toContainText('Kinetics');
  const statsLayout = await page.locator('.stats-inner').evaluate((el) => {
    const container = el as HTMLElement;
    const rect = container.getBoundingClientRect();
    const items = Array.from(container.querySelectorAll<HTMLElement>('.stat-item')).map((item) => {
      const cardRect = item.getBoundingClientRect();
      return {
        left: Math.round(cardRect.left),
        right: Math.round(cardRect.right),
        width: Math.round(cardRect.width),
      };
    });
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: container.scrollWidth,
      clientWidth: container.clientWidth,
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      items,
    };
  });
  if (statsLayout.viewportWidth >= 901) {
    expect(statsLayout.scrollWidth, 'desktop stat ribbon should not need internal horizontal scrolling').toBeLessThanOrEqual(
      statsLayout.clientWidth + 1,
    );
    for (const item of statsLayout.items) {
      expect(item.left, 'desktop stat item should stay inside the stat rail').toBeGreaterThanOrEqual(statsLayout.left - 1);
      expect(item.right, 'desktop stat item should stay inside the stat rail').toBeLessThanOrEqual(statsLayout.right + 1);
      expect(item.width, 'desktop stat items should retain useful width').toBeGreaterThanOrEqual(180);
    }
  }
  await expect(page.locator('.medicine-find-panel')).toHaveCount(0);

  const appBarLayout = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
        centerY: Math.round(r.top + r.height / 2),
      };
    };
    const controls = ['#favouritesBtn', '#patientBtn', '#paletteBtn'].map(rect);
    return {
      viewportWidth: window.innerWidth,
      controls,
      count: rect('#favouritesBtnCount'),
      favourites: rect('#favouritesBtn'),
    };
  });
  if (appBarLayout.viewportWidth <= 600) {
    const heights = appBarLayout.controls.map((control) => control?.height ?? 0);
    const widths = appBarLayout.controls.map((control) => control?.width ?? 0);
    const centres = appBarLayout.controls.map((control) => control?.centerY ?? 0);
    expect(Math.max(...heights) - Math.min(...heights), 'compact app-bar control heights should match').toBeLessThanOrEqual(1);
    expect(Math.max(...widths) - Math.min(...widths), 'compact app-bar control widths should match').toBeLessThanOrEqual(1);
    expect(Math.max(...centres) - Math.min(...centres), 'compact app-bar controls should share a centre line').toBeLessThanOrEqual(1);
    expect(appBarLayout.count!.width, 'favourites count should stay badge-sized').toBeLessThanOrEqual(20);
    expect(appBarLayout.count!.right, 'favourites count should remain anchored to favourites button').toBeLessThanOrEqual(
      appBarLayout.favourites!.right + 8,
    );
  }

  const heroLayout = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    const intersects = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
      !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const rail = document.querySelector<HTMLElement>('.hero-right');
    const railStyle = rail ? getComputedStyle(rail) : null;
    const childRects = Array.from(document.querySelectorAll<HTMLElement>('.hero-right > *')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        width: Math.round(r.width),
        height: Math.round(r.height),
        centerY: Math.round(r.top + r.height / 2),
      };
    });
    return {
      viewportWidth: window.innerWidth,
      hero: rect('.hero'),
      left: rect('.hero-left'),
      name: rect('.hero-name'),
      classText: rect('.hero-class'),
      rail: rect('.hero-right'),
      flexWrap: railStyle?.flexWrap ?? '',
      justifyContent: railStyle?.justifyContent ?? '',
      overflowX: railStyle?.overflowX ?? '',
      childRects,
      overlapsName: intersects(rect('.hero-name'), rect('.hero-right')),
      overlapsClass: intersects(rect('.hero-class'), rect('.hero-right')),
    };
  });
  expect(heroLayout.flexWrap, 'hero actions should not wrap into uneven rows').toBe('nowrap');
  const heroActionCentres = heroLayout.childRects.map((child) => child.centerY);
  expect(
    Math.max(...heroActionCentres) - Math.min(...heroActionCentres),
    'hero badges and icon buttons should share a centre line',
  ).toBeLessThanOrEqual(1);
  expect(heroLayout.overlapsName, 'hero actions should not overlap the drug name').toBe(false);
  expect(heroLayout.overlapsClass, 'hero actions should not overlap the drug class').toBe(false);
  if (heroLayout.viewportWidth <= 1024) {
    const heroIconButtons = heroLayout.childRects.slice(-2);
    for (const action of heroIconButtons) {
      expect(action.width, 'tablet and mobile hero icon controls should keep a 44px touch width').toBeGreaterThanOrEqual(44);
      expect(action.height, 'tablet and mobile hero icon controls should keep a 44px touch height').toBeGreaterThanOrEqual(44);
    }
  }
  if (heroLayout.viewportWidth <= 768) {
    const heroActionHeights = heroLayout.childRects.map((child) => child.height);
    expect(
      Math.max(...heroActionHeights) - Math.min(...heroActionHeights),
      'narrow hero badges and icon buttons should have matched heights',
    ).toBeLessThanOrEqual(2);
    expect(heroLayout.justifyContent, 'narrow hero action rail alignment').toBe('flex-start');
    expect(['auto', 'scroll'], 'narrow hero action rail should be scroll-safe').toContain(heroLayout.overflowX);
    expect(heroLayout.rail!.top, 'narrow hero action rail should sit below class text').toBeGreaterThanOrEqual(
      heroLayout.classText!.bottom - 1,
    );
    expect(heroLayout.rail!.left, 'narrow hero action rail should align with hero copy').toBeGreaterThanOrEqual(
      heroLayout.left!.left - 1,
    );
    expect(heroLayout.rail!.bottom, 'narrow hero action rail should not be vertically clipped').toBeLessThanOrEqual(
      heroLayout.hero!.bottom + 1,
    );
  }

  if (heroLayout.viewportWidth <= 768) {
    await expect(page.locator('.section-nav-wrap')).toBeHidden();
    const dock = page.locator('#mobileClinicalDock');
    await expect(dock).toBeVisible();
    const fabMenu = await openMobileFabMenu(page);
    const dosingDockItem = fabMenu.locator('[data-dock-key="dosing"]');
    await dosingDockItem.click();
    await expect(dock.locator('[data-dock-key="dosing"]').first()).toHaveAttribute('aria-current', 'page');
    await page.evaluate(() => {
      const main = document.getElementById('main');
      if (main) main.scrollTop = 520;
    });
    await page.waitForTimeout(160);
    await expectStickyTopStackUsable(page, 'scrolled mobile decision stack');
  } else {
    const strip = page.locator('.sec-nav-strip');
    await strip.waitFor({ state: 'visible', timeout: 10_000 });
    await expect(strip.locator('.sec-nav-chip').first()).toBeVisible();

    const nav = await strip.evaluate((el) => ({
      flexWrap: getComputedStyle(el).flexWrap,
      scrollWidth: (el as HTMLElement).scrollWidth,
      clientWidth: (el as HTMLElement).clientWidth,
      overflowX: getComputedStyle(el).overflowX,
      distinctTops: [
        ...new Set(
          Array.from(el.querySelectorAll('.sec-nav-chip')).map((chip) =>
            Math.round(chip.getBoundingClientRect().top),
          ),
        ),
      ],
      stripHeight: Math.round(el.getBoundingClientRect().height),
      maxChipHeight: Math.max(
        ...Array.from(el.querySelectorAll('.sec-nav-chip')).map((chip) =>
          Math.round(chip.getBoundingClientRect().height),
        ),
      ),
    }));
    expect(nav.flexWrap).toBe('nowrap');
    expect(nav.scrollWidth).toBeGreaterThanOrEqual(nav.clientWidth);
    expect(['auto', 'scroll']).toContain(nav.overflowX);
    expect(nav.distinctTops.length).toBe(1);
    expect(nav.stripHeight).toBeGreaterThanOrEqual(nav.maxChipHeight);
    const navReachability = await strip.evaluate((el) => {
      const chips = Array.from(el.querySelectorAll<HTMLElement>('.sec-nav-chip'));
      const stripRect = el.getBoundingClientRect();
      el.scrollLeft = 0;
      const firstAtStart = chips[0]?.getBoundingClientRect();
      el.scrollLeft = el.scrollWidth;
      const lastAtEnd = chips[chips.length - 1]?.getBoundingClientRect();
      return {
        isOverflowing: el.scrollWidth > el.clientWidth + 1,
        firstVisibleAtStart: firstAtStart ? firstAtStart.left >= stripRect.left - 1 : false,
        lastVisibleAtEnd: lastAtEnd ? lastAtEnd.right <= stripRect.right + 1 : false,
      };
    });
    if (navReachability.isOverflowing) {
      expect(navReachability.firstVisibleAtStart).toBe(true);
      expect(navReachability.lastVisibleAtEnd).toBe(true);
    }

    await page.evaluate(() => {
      const main = document.getElementById('main');
      if (main) main.scrollTop = 520;
    });
    await page.waitForTimeout(160);
    await expectStickyTopStackUsable(page, 'scrolled sticky top stack');

    const sectionChips = page.locator('.sec-nav-chip');
    const sectionChipCount = await sectionChips.count();
    expect(sectionChipCount, 'section nav has chips').toBeGreaterThan(1);
    const lastChip = sectionChips.nth(sectionChipCount - 1);
    await lastChip.click();
    await expect(lastChip, 'clicked final section chip becomes active').toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(180);
    await expectStickyTopStackUsable(page, 'active final chip sticky top stack', { requireActiveChipVisible: true });

    const interactionsChip = page.locator('.sec-nav-chip[data-sec-type="inter"]');
    if ((await interactionsChip.count()) > 0) {
      await interactionsChip.click();
      await expect(interactionsChip, 'interactions section chip becomes active').toHaveAttribute('aria-current', 'true');
      const activeChipSurface = await interactionsChip.evaluate((chip) => {
        const style = getComputedStyle(chip as HTMLElement);
        const rgb = style.backgroundColor.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
        const icon = chip.querySelector<HTMLElement>('.sec-icon');
        const iconStyle = icon ? getComputedStyle(icon) : null;
        return {
          backgroundColor: style.backgroundColor,
          backgroundImage: style.backgroundImage,
          red: rgb[0] ?? 0,
          green: rgb[1] ?? 0,
          blue: rgb[2] ?? 0,
          iconColor: iconStyle?.color ?? '',
        };
      });
      expect(activeChipSurface.red, 'active section chip background should remain light').toBeGreaterThanOrEqual(235);
      expect(activeChipSurface.green, 'active section chip background should remain light').toBeGreaterThanOrEqual(235);
      expect(activeChipSurface.blue, 'active section chip background should remain light').toBeGreaterThanOrEqual(235);
      expect(activeChipSurface.iconColor, 'active section chip icon should not invert to white').not.toBe('rgb(255, 255, 255)');
    }
  }

  await expect(page.locator('#medicineFindInput')).toHaveCount(0);
});

test('mobile sticky hero enters compact state and shrinks action icons on scroll', async ({ page }) => {
  await loadDrug(page, 'naltrexone');
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth > 430) return;

  const measureHero = async () =>
    page.evaluate(() => {
      const rect = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return {
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      };
      const svgRect = (selector: string) => rect(`${selector} svg`);
      return {
        scrolled: document.getElementById('stickyHeader')?.classList.contains('scrolled') ?? false,
        scrollTop: Math.round((document.getElementById('main') as HTMLElement | null)?.scrollTop ?? 0),
        hero: rect('.hero'),
        badge: rect('.hero-badge'),
        schedule: rect('.hero-schedule'),
        compareButton: rect('.hero-compare-btn'),
        compareIcon: svgRect('.hero-compare-btn'),
        favouriteButton: rect('.fav-btn'),
        favouriteIcon: svgRect('.fav-btn'),
      };
    });

  const baseline = await measureHero();
  expect(baseline.scrolled, 'header starts expanded at the top').toBe(false);

  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 260;
  });
  await page.waitForFunction(() => document.getElementById('stickyHeader')?.classList.contains('scrolled'));

  const compact = await measureHero();
  expect(compact.scrolled, 'header enters compact state after mobile scroll').toBe(true);
  expect(compact.hero!.height, 'compact hero height should shrink').toBeLessThan(baseline.hero!.height);
  expect(compact.badge!.height, 'compact tag badge should be visually smaller').toBeLessThan(baseline.badge!.height);
  expect(compact.schedule!.height, 'compact schedule badge should be visually smaller').toBeLessThan(
    baseline.schedule!.height,
  );
  expect(compact.compareIcon!.width, 'compact compare icon should be visually smaller').toBeLessThan(
    baseline.compareIcon!.width,
  );
  expect(compact.favouriteIcon!.width, 'compact favourite icon should be visually smaller').toBeLessThan(
    baseline.favouriteIcon!.width,
  );
  expect(compact.compareButton!.height, 'compact compare tap target remains usable').toBeGreaterThanOrEqual(44);
  expect(compact.favouriteButton!.height, 'compact favourite tap target remains usable').toBeGreaterThanOrEqual(44);

  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  });
  await page.waitForFunction(() => !document.getElementById('stickyHeader')?.classList.contains('scrolled'));
  const restored = await measureHero();
  expect(restored.scrolled, 'header restores expanded state at the top').toBe(false);
});

test('premium mobile FAB menu provides shortcuts, swipe sheet, and clean overlay handoff', async ({ page }) => {
  await loadDrug(page, 'naltrexone');
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  const dock = page.locator('#mobileClinicalDock');
  const fab = page.locator('#mobileFabButton');
  const menu = page.locator('#mobileFabMenu');
  const sheet = page.locator('#mobileFabSheet');

  if (viewportWidth > 640) {
    await expect(dock).toBeHidden();
    await expect(fab).toBeHidden();
    return;
  }

  await expect(dock).toBeVisible();
  await expect(fab).toBeVisible();
  await expect(fab).toHaveAccessibleName('Open medication shortcuts');
  await expect(fab).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.section-nav-wrap')).toBeHidden();
  await expect(menu).toHaveAttribute('aria-hidden', 'true');
  await expect(sheet).toHaveAttribute('aria-hidden', 'true');
  await expectMobileTouchTargets(page, 'premium mobile FAB', ['#mobileFabButton']);

  const initialDockFit = await dock.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const button = el.querySelector<HTMLElement>('#mobileFabButton')?.getBoundingClientRect();
    return {
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      bottom: Math.round(rect.bottom),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      buttonWidth: button ? Math.round(button.width) : 0,
      buttonHeight: button ? Math.round(button.height) : 0,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  });
  expect(initialDockFit.left, 'dock should stay inside the left viewport edge').toBeGreaterThanOrEqual(0);
  expect(initialDockFit.right, 'dock should stay inside the right viewport edge').toBeLessThanOrEqual(
    initialDockFit.viewportWidth,
  );
  expect(initialDockFit.bottom, 'dock should stay inside the bottom viewport edge').toBeLessThanOrEqual(
    initialDockFit.viewportHeight,
  );
  expect(initialDockFit.width, 'collapsed FAB should not occupy full-width bottom chrome').toBeLessThanOrEqual(120);
  expect(initialDockFit.height, 'collapsed FAB should stay compact').toBeLessThanOrEqual(86);
  expect(initialDockFit.buttonWidth, 'FAB touch width').toBeGreaterThanOrEqual(44);
  expect(initialDockFit.buttonHeight, 'FAB touch height').toBeGreaterThanOrEqual(44);
  const floatingControlFit = await page.evaluate(() => {
    const dockRect = document.getElementById('mobileClinicalDock')?.getBoundingClientRect();
    const decisionRect = document.querySelector('.drug-priority-strip .clinical-brief')?.getBoundingClientRect();
    const scrollBtn = document.getElementById('scrollTopBtn');
    const scrollRect = scrollBtn?.getBoundingClientRect();
    const scrollStyle = scrollBtn ? getComputedStyle(scrollBtn) : null;
    const intersects = (a?: DOMRect, b?: DOMRect) =>
      !!a && !!b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const active =
      !!scrollBtn &&
      scrollBtn.classList.contains('visible') &&
      Number(scrollStyle?.opacity ?? '0') > 0.1 &&
      scrollStyle?.pointerEvents !== 'none';
    return {
      active,
      intersectsDecision: intersects(scrollRect, decisionRect),
      intersectsDock: intersects(scrollRect, dockRect),
    };
  });
  expect(floatingControlFit.active && floatingControlFit.intersectsDock, 'active scroll-to-top should not intersect dock').toBe(
    false,
  );
  expect(
    floatingControlFit.active && floatingControlFit.intersectsDecision,
    'active scroll-to-top should not cover decision cards',
  ).toBe(false);

  await fab.click();
  await expect(menu).toHaveAttribute('aria-hidden', 'false');
  await expect(fab).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('.mobile-fab-menu-section')).toHaveCount(2);
  await expect(menu.locator('.mobile-fab-section-label')).toHaveText(['Sections', 'Tools']);
  await expect(menu.locator('.mobile-fab-all-sections')).toContainText('Sections');
  await expect(menu.locator('[data-fab-action="patient"]')).toBeVisible();
  await expect(menu.locator('[data-fab-action="search"]')).toBeVisible();
  await expect(menu.locator('[data-fab-action="compare"]')).toBeVisible();
  await expect(menu.locator('[data-fab-action="favourites"]')).toBeVisible();
  await expect(menu.locator('[data-fab-action="guide"]')).toBeVisible();
  await expect(menu.locator('[data-fab-action="top"]')).toBeVisible();
  await expectMobileTouchTargets(page, 'premium mobile FAB menu', [
    '#mobileFabMenu .mobile-dock-item',
    '#mobileFabMenu .mobile-fab-action',
  ]);
  const menuPolish = await page.evaluate(() => {
    const panel = document.getElementById('mobileFabMenu');
    const pageOrder = document.querySelector<HTMLElement>('#mobileFabMenu .mobile-fab-section-list');
    const backdrop = document.getElementById('mobileFabBackdrop');
    const actionTexts = Array.from(document.querySelectorAll<HTMLElement>('#mobileFabMenu .mobile-fab-action-label')).map((el) =>
      el.textContent?.replace(/\s+/g, ' ').trim(),
    );
    return {
      actionTexts,
      backdropBackground: backdrop ? getComputedStyle(backdrop).backgroundColor : '',
      panelOverflow: panel ? panel.scrollHeight - panel.clientHeight : 0,
      panelScrollbarWidth: panel ? getComputedStyle(panel).scrollbarWidth : '',
      pageOrderColumns: pageOrder ? getComputedStyle(pageOrder).gridTemplateColumns.split(' ').length : 0,
      pageOrderOverflow: pageOrder ? pageOrder.scrollHeight - pageOrder.clientHeight : 0,
      pageOrderScrollbarWidth: pageOrder ? getComputedStyle(pageOrder).scrollbarWidth : '',
    };
  });
  expect(menuPolish.actionTexts, 'FAB workflow order should follow clinical utility').toEqual([
    'Patient context',
    'Search medications',
    'Compare',
    'Favourites',
    'User guide',
    'Back to top',
  ]);
  expect(menuPolish.backdropBackground, 'menu backdrop should visibly dull page content').not.toBe('rgba(0, 0, 0, 0)');
  expect(menuPolish.panelOverflow, 'expanded FAB menu should not need internal scrolling').toBeLessThanOrEqual(2);
  expect(menuPolish.pageOrderOverflow, 'page-order section list should not need internal scrolling').toBeLessThanOrEqual(2);
  expect(menuPolish.pageOrderColumns, 'page-order section list should stay readable and compact').toBeGreaterThanOrEqual(2);
  expect(menuPolish.panelScrollbarWidth, 'expanded FAB menu should hide scrollbars').toBe('none');
  expect(menuPolish.pageOrderScrollbarWidth, 'page-order section list should hide scrollbars').toBe('none');

  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-hidden', 'true');
  await expect(fab).toBeFocused();
  await expect(fab).toHaveAttribute('aria-expanded', 'false');

  const buttonBox = await fab.boundingBox();
  expect(buttonBox, 'FAB has pointer geometry').not.toBeNull();
  if (buttonBox) {
    const x = buttonBox.x + buttonBox.width / 2;
    const y = buttonBox.y + buttonBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 46, { steps: 6 });
    await page.mouse.up();
  }
  await expect(sheet).toHaveAttribute('aria-hidden', 'false');
  await expect(fab).toHaveAttribute('aria-expanded', 'true');
  await expectMobileTouchTargets(page, 'premium mobile FAB sheet', [
    '#mobileFabSheet .mobile-dock-item',
    '#mobileFabSheet .mobile-fab-action',
    '#mobileFabSheetHandle',
  ]);
  await expect(page.locator('#mobileFabSheet .mobile-fab-section-list')).toContainText('Start');
  await expect(page.locator('#mobileFabSheetHandle')).toHaveCSS('min-height', '44px');
  await expect(page.locator('#mobileFabSheet .mobile-fab-sheet-scroll')).toHaveCSS('scrollbar-width', 'none');
  await page.locator('#mobileFabSheetBackdrop').click({ position: { x: 6, y: 6 } });
  await expect(sheet).toHaveAttribute('aria-hidden', 'true');

  if (buttonBox) {
    const x = buttonBox.x + buttonBox.width / 2;
    const y = buttonBox.y + buttonBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 46, { steps: 6 });
    await page.mouse.up();
  }
  await expect(sheet).toHaveAttribute('aria-hidden', 'false');
  await page.locator('#mobileFabSheetHandle').click();
  await expect(sheet).toHaveAttribute('aria-hidden', 'true');
  await page.waitForTimeout(480);

  if (buttonBox) {
    const x = buttonBox.x + buttonBox.width / 2;
    const y = buttonBox.y + buttonBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 46, { steps: 6 });
    await page.mouse.up();
  }
  await expect(sheet).toHaveAttribute('aria-hidden', 'false');
  const handleBox = await page.locator('#mobileFabSheetHandle').boundingBox();
  expect(handleBox, 'FAB sheet handle has pointer geometry').not.toBeNull();
  if (handleBox) {
    const x = handleBox.x + handleBox.width / 2;
    const y = handleBox.y + handleBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 52, { steps: 6 });
    await page.mouse.up();
  }
  await expect(sheet).toHaveAttribute('aria-hidden', 'true');
  await page.waitForTimeout(480);

  const fabMenu = await openMobileFabMenu(page);
  const summaryDockItem = fabMenu.locator('[data-dock-key="summary"]');
  await expect(summaryDockItem).toHaveAttribute('aria-current', 'page');

  const dosingDockItem = fabMenu.locator('[data-dock-key="dosing"]');
  await dosingDockItem.click();
  await expect(menu).toHaveAttribute('aria-hidden', 'true');
  await expect(dock.locator('[data-dock-key="dosing"]').first()).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.sec-nav-chip[data-sec-type="dose"]')).toHaveAttribute('aria-current', 'true');

  const searchMenu = await openMobileFabMenu(page);
  await searchMenu.locator('[data-fab-action="search"]').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expect(dock, 'dock should visually yield while palette is open').toHaveCSS('opacity', '0');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#compareToggleBtn').click();
  await expect(page.locator('#compareBar')).toHaveClass(/visible/);
  await expect(dock).toHaveClass(/compare-visible/);
  await expect(dock, 'FAB should hide while compare bar is visible to avoid overlap').toHaveCSS('opacity', '0');
});

test('restrained polish keeps sticky layers, hero actions, palette, and floating controls readable', async ({ page }) => {
  await loadDrug(page, 'naltrexone');

  const initial = await page.evaluate(() => {
    const alpha = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return 1;
      const parts = match[1].split(',').map((part) => part.trim());
      return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
    };
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        height: Math.round(box.height),
        width: Math.round(box.width),
        centerY: Math.round(box.top + box.height / 2),
        backgroundAlpha: alpha(style.backgroundColor),
        backgroundColor: style.backgroundColor,
        zIndex: Number.parseInt(style.zIndex || '0', 10) || 0,
      };
    };
    const heroActions = Array.from(document.querySelectorAll<HTMLElement>('.hero-right > *')).map((el) => {
      const box = el.getBoundingClientRect();
      return {
        height: Math.round(box.height),
        width: Math.round(box.width),
        centerY: Math.round(box.top + box.height / 2),
      };
    });
    const sectionHeads = Array.from(document.querySelectorAll<HTMLElement>('.section-head')).slice(0, 5).map((head) => {
      const box = head.getBoundingClientRect();
      const chevron = head.querySelector<HTMLElement>('.section-chevron')?.getBoundingClientRect();
      return {
        height: Math.round(box.height),
        chevronRightOffset: chevron ? Math.round(box.right - chevron.right) : null,
      };
    });
    return {
      viewportWidth: window.innerWidth,
      appBar: rect('#appBar'),
      hero: rect('.hero'),
      nav: rect('.section-nav-wrap'),
      heroActions,
      sectionHeads,
      docWidth: document.documentElement.scrollWidth,
    };
  });

  expect(initial.docWidth, 'polished page should not add document overflow').toBeLessThanOrEqual(initial.viewportWidth + 1);
  expect(initial.appBar!.backgroundAlpha, 'app bar should have a solid readable surface').toBe(1);
  const centres = initial.heroActions.map((action) => action.centerY);
  expect(Math.max(...centres) - Math.min(...centres), 'hero actions share a centre line').toBeLessThanOrEqual(1);
  const sectionHeadHeights = initial.sectionHeads.map((head) => head.height);
  expect(Math.max(...sectionHeadHeights) - Math.min(...sectionHeadHeights), 'section link cards share a row rhythm').toBeLessThanOrEqual(14);
  const chevronOffsets = initial.sectionHeads
    .map((head) => head.chevronRightOffset)
    .filter((offset): offset is number => offset !== null);
  expect(Math.max(...chevronOffsets) - Math.min(...chevronOffsets), 'section chevrons use a common right offset').toBeLessThanOrEqual(2);

  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 560;
  });
  await page.waitForFunction(() => document.getElementById('stickyHeader')?.classList.contains('scrolled'));

  const scrolled = await page.evaluate(() => {
    const alpha = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return 1;
      const parts = match[1].split(',').map((part) => part.trim());
      return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
    };
    const read = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      const style = el ? getComputedStyle(el) : null;
      const box = el?.getBoundingClientRect();
      return {
        backgroundAlpha: style ? alpha(style.backgroundColor) : 0,
        bottom: box ? Math.round(box.bottom) : 0,
        top: box ? Math.round(box.top) : 0,
        zIndex: style ? Number.parseInt(style.zIndex || '0', 10) || 0 : 0,
      };
    };
    return {
      viewportWidth: window.innerWidth,
      hero: read('.sticky-header.scrolled .hero'),
      nav: read('.section-nav-wrap'),
      dock: read('#mobileClinicalDock'),
      stickyHeader: read('#stickyHeader'),
      scrollTopBtn: read('#scrollTopBtn'),
      scrollTopVisible: document.getElementById('scrollTopBtn')?.classList.contains('visible') ?? false,
    };
  });
  expect(scrolled.hero.backgroundAlpha, 'scrolled hero should not ghost page content').toBeGreaterThanOrEqual(0.97);
  if (scrolled.viewportWidth <= 768) {
    expect(scrolled.nav.bottom - scrolled.nav.top, 'mobile section rail remains hidden after scroll').toBe(0);
    expect(scrolled.dock.bottom - scrolled.dock.top, 'mobile dock remains available after scroll').toBeGreaterThan(0);
  } else {
    expect(scrolled.nav.backgroundAlpha, 'sticky section nav should not ghost page content').toBeGreaterThanOrEqual(0.97);
    expect(scrolled.nav.top, 'section nav should sit below sticky hero').toBeGreaterThanOrEqual(scrolled.hero.bottom - 1);
  }
  expect(scrolled.scrollTopVisible, 'scroll-to-top button appears after scrolling').toBe(true);
  expect(scrolled.scrollTopBtn.zIndex, 'scroll-to-top stays below modal overlay layers').toBeLessThan(200);

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');

  const palette = await page.evaluate(() => {
    const alpha = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return 1;
      const parts = match[1].split(',').map((part) => part.trim());
      return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
    };
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: Math.round(box.left),
        right: Math.round(box.right),
        width: Math.round(box.width),
        height: Math.round(box.height),
        overflowX: style.overflowX,
        backgroundAlpha: alpha(style.backgroundColor),
      };
    };
    const rows = Array.from(document.querySelectorAll<HTMLElement>('#palettePanel .nav-item')).slice(0, 5).map((row) => {
      const box = row.getBoundingClientRect();
      const style = getComputedStyle(row);
      return {
        height: Math.round(box.height),
        right: Math.round(box.right),
        borderLeftWidth: parseFloat(style.borderLeftWidth || '0'),
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        shadow: style.boxShadow,
      };
    });
    return {
      viewportWidth: window.innerWidth,
      panel: rect('#palettePanel'),
      search: rect('#palettePanel .palette-search-wrap'),
      chips: rect('#paletteChips'),
      taskChips: rect('#paletteTaskChips'),
      list: rect('#palettePanel #paletteList'),
      rows,
      taskShortcuts: document.querySelectorAll('#paletteTaskChips .palette-task-chip').length,
    };
  });

  expect(palette.taskShortcuts, 'palette exposes the clinical task filter row').toBe(6);
  expect(palette.panel!.left, 'palette panel left edge').toBeGreaterThanOrEqual(-1);
  expect(palette.panel!.right, 'palette panel right edge').toBeLessThanOrEqual(palette.viewportWidth + 1);
  expect(palette.panel!.backgroundAlpha, 'palette panel has a readable surface').toBeGreaterThanOrEqual(0.98);
  expect(palette.search!.height, 'palette search keeps comfortable height').toBeGreaterThanOrEqual(48);
  expect(['auto', 'scroll'], 'palette category rail remains intentionally scrollable').toContain(palette.chips!.overflowX);
  expect(['auto', 'scroll'], 'palette task rail remains intentionally scrollable').toContain(palette.taskChips!.overflowX);
  expect(palette.taskChips!.right, 'palette task rail stays inside the viewport').toBeLessThanOrEqual(
    palette.viewportWidth + 1,
  );
  expect(palette.list!.overflowX, 'palette results should not need horizontal scrolling').toBe('hidden');
  for (const row of palette.rows) {
    expect(row.height, 'palette result rows keep readable height').toBeGreaterThanOrEqual(52);
    expect(row.right, 'palette result rows stay inside the viewport').toBeLessThanOrEqual(palette.viewportWidth + 1);
    expect(row.borderLeftWidth, 'palette result rows should not use a heavy colour rail').toBeLessThanOrEqual(2);
    expect(
      row.background !== 'rgba(0, 0, 0, 0)' || row.backgroundImage !== 'none',
      'palette result rows should have a painted restrained surface',
    ).toBe(true);
    expect(row.shadow, 'palette result rows should avoid heavy elevation').not.toContain('32px');
  }
});

test('premium clinical workspace tokens and component surfaces are applied', async ({ page }) => {
  await loadDrug(page);

  const audit = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const tokenNames = ['--p-bg', '--p-surface', '--p-text', '--p-primary', '--p-danger', '--p-focus'];
    const tokens = Object.fromEntries(tokenNames.map((name) => [name, root.getPropertyValue(name).trim()]));
    const surfaceSelectors = [
      '.quick-prescribing-open',
      window.innerWidth >= 1024 ? '.decision-panel .clinical-brief' : '.drug-priority-strip .clinical-brief',
      '.section',
    ];
    const surfaces = surfaceSelectors.map((selector) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return { selector, found: false, radius: 0, border: '', background: '', shadow: '' };
      const style = getComputedStyle(el);
      return {
        selector,
        found: true,
        radius: parseFloat(style.borderTopLeftRadius || '0'),
        border: style.borderTopColor,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        shadow: style.boxShadow,
      };
    });
    const controls = [
      '#favouritesBtn',
      '#patientBtn',
      '#paletteBtn',
      '.quick-prescribing-launch [data-action="open-quick-prescribing"]',
    ].map((selector) => {
      const el = document.querySelector<HTMLElement>(selector);
      const rect = el?.getBoundingClientRect();
      return { selector, found: !!el, height: rect ? Math.round(rect.height) : 0 };
    });
    return { tokens, surfaces, controls };
  });

  for (const [name, value] of Object.entries(audit.tokens)) {
    expect(value, `${name} should be defined`).not.toBe('');
  }
  for (const surface of audit.surfaces) {
    expect(surface.found, `${surface.selector} exists`).toBe(true);
    expect(surface.radius, `${surface.selector} has intentional radius`).toBeGreaterThanOrEqual(8);
    expect(
      surface.background !== 'rgba(0, 0, 0, 0)' || surface.backgroundImage !== 'none',
      `${surface.selector} has a painted surface`,
    ).toBe(true);
    expect(surface.border, `${surface.selector} has a visible border token`).not.toBe('rgba(0, 0, 0, 0)');
  }
  expect(
    audit.surfaces.filter((surface) => surface.shadow !== 'none').length,
    'major clinical surfaces use a consistent elevation system',
  ).toBeGreaterThanOrEqual(2);
  for (const control of audit.controls) {
    expect(control.found, `${control.selector} exists`).toBe(true);
    expect(control.height, `${control.selector} keeps a usable touch target`).toBeGreaterThanOrEqual(34);
  }
});

test('section bodies omit section copy strips and badge wrappers render cleanly', async ({ page }) => {
  await loadDrug(page);
  await expect(page.locator('.section-copy-row')).toHaveCount(0);
  await expect(page.locator('.section-copy')).toHaveCount(0);
  await expect(page.locator('.section .copy-action')).toHaveCount(0);
  await expect(page.locator('.section .cell-copy')).toHaveCount(0);
  const sectionFirstChildren = await page.locator('.section .section-body-inner').evaluateAll((els) =>
    els.map((el) => el.firstElementChild?.className ?? ''),
  );
  expect(sectionFirstChildren.length, 'drug page should render section bodies').toBeGreaterThan(0);
  for (const className of sectionFirstChildren) {
    expect(className, 'section body should start directly with the row grid').toContain('sec-grid');
  }

  const sectionRowAudit = await page.locator('.section.summary .sec-cell').first().evaluate((row) => {
    const label = row.querySelector<HTMLElement>('.sec-cell-label');
    const value = row.querySelector<HTMLElement>('.sec-cell-value');
    const rowRect = row.getBoundingClientRect();
    const labelRect = label?.getBoundingClientRect();
    const valueRect = value?.getBoundingClientRect();
    const style = getComputedStyle(row);
    return {
      display: style.display,
      labelWidth: labelRect ? Math.round(labelRect.width) : 0,
      valueWidth: valueRect ? Math.round(valueRect.width) : 0,
      rowWidth: Math.round(rowRect.width),
      bottomGap: valueRect ? Math.round(rowRect.bottom - valueRect.bottom) : 999,
      copyControls: row.querySelectorAll('.copy-action, .cell-copy').length,
    };
  });
  expect(sectionRowAudit.display, 'section rows should use a single content column again').toBe('flex');
  expect(sectionRowAudit.labelWidth, 'section label band should fill the row width').toBeGreaterThanOrEqual(
    sectionRowAudit.rowWidth - 2,
  );
  expect(sectionRowAudit.valueWidth, 'section value text should use the available row width').toBeGreaterThanOrEqual(
    sectionRowAudit.rowWidth - 52,
  );
  expect(sectionRowAudit.bottomGap, 'section rows should not have a large empty copy-control gap').toBeLessThanOrEqual(16);
  expect(sectionRowAudit.copyControls, 'section rows should not include copy controls').toBe(0);

  const indications = page.locator('.section.ind').first();
  await expect(indications).toBeAttached();
  await expect(indications).not.toContainText('Copy Indications');

  const punctuationFailures = await page.evaluate(() => {
    const badgeSelector = [
      '.dose-amt',
      '.dose-max',
      '.time-badge',
      '.route-badge',
      '.lab-badge',
      '.mech-badge',
      '.pop-badge',
      '.dose-freq',
      '.risk-pill',
      '.ind-tag',
    ].join(',');
    return Array.from(document.querySelectorAll<HTMLElement>(`#content ${badgeSelector}`)).flatMap((badge) => {
      const prev = badge.previousSibling?.nodeType === Node.TEXT_NODE ? badge.previousSibling.textContent ?? '' : '';
      const next = badge.nextSibling?.nodeType === Node.TEXT_NODE ? badge.nextSibling.textContent ?? '' : '';
      const failures: string[] = [];
      if (prev.trimEnd().endsWith('(')) failures.push(`${badge.textContent}: leading bracket`);
      if (next.trimStart().startsWith(')')) failures.push(`${badge.textContent}: trailing bracket`);
      if (next.trimStart().startsWith('.')) failures.push(`${badge.textContent}: trailing full stop`);
      return failures;
    });
  });
  expect(punctuationFailures, 'badge-adjacent punctuation should be visually removed').toEqual([]);
});

test('compare bar and compare modal work on mobile and desktop layouts', async ({ page }) => {
  await page.goto('/#compare=acamprosate,bupropion-sr');
  await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
  await expect(page.locator('#compareTable')).toContainText('Acamprosate');
  await expect(page.locator('#compareTable')).toContainText('Bupropion SR');
  await expect(page.locator('.cv-mode-bar')).toBeVisible();
  await expect(page.locator('.cv-decision-summary')).toContainText('What changes between these drugs');
  await page.locator('.cv-mode-chip[data-cv-mode="safety"]').click();
  await expect(page.locator('.cv-mode-chip[data-cv-mode="safety"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cv-section-heading').filter({ hasText: 'Clinical Sections' })).toContainText('Safety');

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

test('dark surfaces and section shortcuts follow the active viewport', async ({ page }) => {
  await loadDrug(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const small = (page.viewportSize()?.width ?? 1280) <= 768;
  await expect(page.locator('#mobileClinicalDock')).toBeVisible({ visible: small });
  await expect(page.locator('#sectionNav')).toBeVisible({ visible: !small });
  const surface = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.background = 'var(--p-surface)';
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
  for (const selector of ['#stickyHeader', '#stickyHeader .hero', '.drug-stats-strip']) {
    await expect(page.locator(selector)).toHaveCSS('background-color', surface);
  }
  await page.locator('#patientBtn').click();
  await expect(page.locator('#patientPanelContent .pp-body')).toHaveCSS('background-color', surface);
  await expect.poll(() => page.locator('#patientPanelContent').evaluate(
    el => el.getBoundingClientRect().right - window.innerWidth,
  )).toBeLessThanOrEqual(1);
});

test('custom hex accents reach the rendered drug surfaces', async ({ page }) => {
  await page.route('**/api/drugs/categories', async route => {
    const response = await route.fetch();
    const categories = await response.json();
    for (const category of categories) {
      for (const drug of category.drugs) {
        if (drug.slug === 'acamprosate') drug.accent = '#AbC123';
      }
    }
    await route.fulfill({ response, json: categories });
  });
  await page.route('**/api/drugs/acamprosate', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), accent: '#AbC123' } });
  });
  await loadDrug(page);
  for (const selector of ['#stickyHeader', '#stickyHeader .hero', '.drug-stats-strip']) {
    const actual = await page.locator(selector).evaluate(el => getComputedStyle(el).getPropertyValue('--accent').trim());
    expect(actual).toBe('#abc123');
  }
});
