import { test, expect, type Page } from '@playwright/test';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Navigate to root, open the palette, and wait for drug data to finish loading
 * (at least one .nav-item visible means the API response has been processed).
 */
async function openPalette(page: Page): Promise<void> {
  await page.goto('/');
  const btn = page.locator('#paletteBtn');
  await btn.waitFor({ state: 'visible', timeout: 15_000 });
  await btn.click();
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Open the palette then click the first drug to load the full detail view.
 */
async function loadFirstDrug(page: Page): Promise<void> {
  await openPalette(page);
  await page.locator('#paletteList .nav-item').first().click();
  await page.locator('.hero-right').waitFor({ state: 'attached', timeout: 10_000 });
  await page.locator('.stat-item').first().waitFor({ state: 'visible', timeout: 10_000 });
}

// ─── Command palette — open / close ──────────────────────────────────────────

test.describe('Command palette — open / close', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('paletteBtn click opens the palette', async ({ page }) => {
    await page.goto('/');
    await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('#paletteBtn').click();

    const palette = page.locator('#palette');
    await expect(palette).toHaveClass(/open/);
    await expect(palette).toHaveAttribute('aria-hidden', 'false');
  });

  test('Ctrl+K opens the palette', async ({ page }) => {
    await page.goto('/');
    // Click body first to guarantee the page has keyboard focus
    await page.locator('body').click();
    await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });

    await page.keyboard.press('Control+k');

    const palette = page.locator('#palette');
    await expect(palette).toHaveClass(/open/);
    await expect(palette).toHaveAttribute('aria-hidden', 'false');
  });

  test('Escape closes an open palette', async ({ page }) => {
    await page.goto('/');
    await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('#paletteBtn').click();
    await expect(page.locator('#palette')).toHaveClass(/open/);

    await page.keyboard.press('Escape');

    await expect(page.locator('#palette')).not.toHaveClass(/open/);
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  });
});

// ─── Command palette — search filtering ──────────────────────────────────────

test.describe('Command palette — search filtering', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('footer shows total medication count when palette is unfiltered', async ({ page }) => {
    await openPalette(page);

    // Unfiltered: "328 medications" (no "of N")
    const footer = page.locator('#paletteFooterCount');
    const text = await footer.textContent();
    expect(text).toMatch(/\d+ medications/);
    expect(text).not.toContain(' of ');
  });

  test('typing a search term filters the drug list', async ({ page }) => {
    await openPalette(page);

    const allItems = page.locator('#paletteList .nav-item');
    const totalBefore = await allItems.count();
    expect(totalBefore).toBeGreaterThan(1);

    // Use the first few characters of the first drug's name as the search term
    const firstName = (await allItems.first().textContent()) ?? '';
    const prefix = firstName.trim().slice(0, 5);
    expect(prefix.length).toBeGreaterThan(0);

    await page.locator('#paletteInput').fill(prefix);

    // Footer switches to "X of Y medications" format when filtered
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');

    // At least one nav-item should still be visible (the match we typed)
    await expect(allItems.first()).toBeVisible();
  });

  test('footer count reflects fewer results after typing', async ({ page }) => {
    await openPalette(page);

    // "metformin" is a specific term unlikely to match 300+ drugs
    await page.locator('#paletteInput').fill('metformin');
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');

    const footerText = (await page.locator('#paletteFooterCount').textContent()) ?? '';
    const m = footerText.match(/(\d+)\s+of\s+(\d+)/);
    expect(m).not.toBeNull();
    if (m) {
      expect(parseInt(m[1], 10)).toBeLessThan(parseInt(m[2], 10));
    }
  });

  test('category chip click filters the list to that category', async ({ page }) => {
    await openPalette(page);

    const chips = page.locator('#paletteChips .palette-chip');
    await chips.first().waitFor({ state: 'visible', timeout: 10_000 });

    // There should be more than just the "All" chip
    const chipCount = await chips.count();
    expect(chipCount).toBeGreaterThan(1);

    // Click the first non-All chip (index 1) and record the category it represents
    const categoryChip = chips.nth(1);
    const selectedCategory = (await categoryChip.getAttribute('data-chip')) ?? '';
    expect(selectedCategory).toBeTruthy();
    await categoryChip.click();

    // The clicked chip is now active; "All" is inactive
    await expect(categoryChip).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'false');

    // Footer should switch to "X of Y medications" form
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');

    // Filtered count < total
    const footerText = (await page.locator('#paletteFooterCount').textContent()) ?? '';
    const m = footerText.match(/(\d+)\s+of\s+(\d+)/);
    expect(m).not.toBeNull();
    if (m) {
      expect(parseInt(m[1], 10)).toBeLessThan(parseInt(m[2], 10));
    }

    // Direct category check: every visible .cat-group must have a .cat-label
    // whose text starts with the selected chip value (JS uses startsWith internally).
    const visibleGroupLabels = await page.locator('#paletteList .cat-group').evaluateAll(
      (groups) =>
        groups
          .filter((g) => (g as HTMLElement).style.display !== 'none')
          .map((g) => (g.querySelector('.cat-label')?.textContent ?? '').trim()),
    );
    expect(visibleGroupLabels.length).toBeGreaterThan(0);
    for (const label of visibleGroupLabels) {
      expect(label.startsWith(selectedCategory)).toBe(true);
    }
  });

  test('selecting All chip restores the full unfiltered list', async ({ page }) => {
    await openPalette(page);

    const chips = page.locator('#paletteChips .palette-chip');
    await chips.first().waitFor({ state: 'visible', timeout: 10_000 });

    // Filter by the second category chip
    await chips.nth(1).click();
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');

    // Click "All" to restore
    await chips.first().click();
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');

    // Footer reverts to "N medications" (no "of")
    await expect(page.locator('#paletteFooterCount')).not.toContainText(' of ');
  });
});

// ─── Section navigation bar ───────────────────────────────────────────────────

test.describe('Section navigation bar', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('renders with chips after a drug is loaded', async ({ page }) => {
    await loadFirstDrug(page);

    const sectionNav = page.locator('#sectionNav');
    await sectionNav.waitFor({ state: 'attached', timeout: 10_000 });
    await expect(sectionNav).toBeVisible();

    const chips = sectionNav.locator('.sec-nav-chip');
    await expect(chips.first()).toBeVisible();
    expect(await chips.count()).toBeGreaterThan(0);
  });

  test('each section chip has a "Jump to …" aria-label', async ({ page }) => {
    await loadFirstDrug(page);
    await page.locator('#sectionNav').waitFor({ state: 'attached', timeout: 10_000 });

    const chips = page.locator('#sectionNav .sec-nav-chip');
    const count = await chips.count();
    expect(count).toBeGreaterThan(0);

    // Validate up to the first 6 chips
    for (let i = 0; i < Math.min(count, 6); i++) {
      const label = await chips.nth(i).getAttribute('aria-label');
      expect(label).toBeTruthy();
      expect(label).toMatch(/^Jump to /);
    }
  });

  test('clicking a section chip scrolls its target section into view', async ({ page }) => {
    await loadFirstDrug(page);
    await page.locator('#sectionNav').waitFor({ state: 'attached', timeout: 10_000 });

    const chips = page.locator('#sectionNav .sec-nav-chip');
    const count = await chips.count();
    expect(count).toBeGreaterThan(1);

    // Click the last chip — most likely to require real scrolling
    const lastChip = chips.last();
    const targetId = await lastChip.getAttribute('data-sec-id');
    expect(targetId).toBeTruthy();

    await lastChip.click();

    // Wait for the target section to scroll into the visible area rather than
    // using a fixed sleep — condition-based wait is faster and more reliable.
    const viewportHeight = page.viewportSize()!.height;
    await page.waitForFunction(
      ({ id, vh }) => {
        const el = document.getElementById(id!);
        if (!el) return false;
        const top = el.getBoundingClientRect().top;
        return top >= -10 && top < vh;
      },
      { id: targetId, vh: viewportHeight },
      { timeout: 5_000 },
    );

    const targetTop = await page.locator(`#${targetId}`).evaluate(
      (el) => el.getBoundingClientRect().top,
    );
    expect(targetTop).toBeGreaterThanOrEqual(-10);
    expect(targetTop).toBeLessThan(viewportHeight);
  });

  test('multiple distinct section chips are rendered (one per drug section)', async ({ page }) => {
    await loadFirstDrug(page);
    await page.locator('#sectionNav').waitFor({ state: 'attached', timeout: 10_000 });

    const chips = page.locator('#sectionNav .sec-nav-chip');
    // Every drug has at least a Summary + Dose section, so expect ≥ 2 chips
    expect(await chips.count()).toBeGreaterThanOrEqual(2);

    // Each chip must link to a section that actually exists in the DOM
    const count = await chips.count();
    for (let i = 0; i < Math.min(count, 4); i++) {
      const secId = await chips.nth(i).getAttribute('data-sec-id');
      expect(secId).toBeTruthy();
      await expect(page.locator(`#${secId}`)).toBeAttached();
    }
  });

  test('clicking a section card heading collapses and then re-expands it', async ({ page }) => {
    await loadFirstDrug(page);

    // Wait for at least one section card to be present
    const firstHead = page.locator('.section-head').first();
    await firstHead.waitFor({ state: 'visible', timeout: 10_000 });

    // Section should start expanded (aria-expanded="true")
    await expect(firstHead).toHaveAttribute('aria-expanded', 'true');

    // Click to collapse
    await firstHead.click();
    await expect(firstHead).toHaveAttribute('aria-expanded', 'false');

    // Click again to expand
    await firstHead.click();
    await expect(firstHead).toHaveAttribute('aria-expanded', 'true');
  });

  test('Collapse all button hides after all sections are collapsed', async ({ page }) => {
    await loadFirstDrug(page);
    await page.locator('#sectionNav').waitFor({ state: 'attached', timeout: 10_000 });

    // Collapse all section cards individually so the button becomes active
    const heads = page.locator('.section-head');
    const count = await heads.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < count; i++) {
      const expanded = await heads.nth(i).getAttribute('aria-expanded');
      if (expanded === 'true') {
        await heads.nth(i).click();
      }
    }

    // With all sections collapsed, #collapseAllBtn should no longer be visible
    // (the JS removes the "visible" class when hasExpanded is false)
    await expect(page.locator('#collapseAllBtn')).not.toHaveClass(/visible/);
  });
});
