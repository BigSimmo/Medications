import { test, expect, type Page } from '@playwright/test';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Navigate to root and wait for the palette button to be ready. */
async function goHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveTitle(/Clinical Drug Guide/);
  await expect(page.locator('html')).toHaveAttribute('data-project-id', 'medications');
  await page.locator('#paletteBtn').waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Open the command palette and wait for drug list to load.
 * Handles the case where the palette is already open (e.g. after navigation).
 */
async function ensurePaletteOpen(page: Page): Promise<void> {
  const palette = page.locator('#palette');
  const isOpen = await palette.evaluate((el) => el.classList.contains('open'));
  if (!isOpen) {
    await page.locator('#paletteBtn').click();
  }
  await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 28_000 });
}

/**
 * Load the drug at `index` from the unfiltered palette list on a FRESH page.
 * Only safe to call once per page (before any drug has been loaded), because
 * subsequent calls would see a "Recent" row prepended, shifting all indices.
 * For subsequent loads on the same page use `loadDrugBySearch` instead.
 */
async function loadDrug(page: Page, index: number): Promise<void> {
  await ensurePaletteOpen(page);
  const item = page.locator('#paletteList .nav-item').nth(index);
  await item.waitFor({ state: 'visible', timeout: 10_000 });
  await item.click();
  // Palette must close before the drug view starts rendering.
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  // Section cards require the full API round-trip — their presence proves the
  // new drug has loaded (not just that the old drug's DOM is still attached).
  await page.locator('.section-head').first().waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Search for a drug by name and click the first result.
 * Safe to call multiple times on the same page — searches are unaffected by
 * the "Recent" section that appears after the first drug is loaded.
 *
 * Uses `.hero-name` as the readiness signal (not `.section-head`), because
 * section cards may already be visible from a previously-loaded drug, making
 * a section-head wait return immediately before the new drug has rendered.
 */
async function loadDrugBySearch(page: Page, searchTerm: string): Promise<void> {
  await ensurePaletteOpen(page);
  // Fill the search term and wait for the filtered results to appear.
  await page.locator('#paletteInput').fill(searchTerm);
  await expect(page.locator('#paletteFooterCount')).toContainText(' of ');
  // Use `.cat-group .nav-item:visible` so `.first()` resolves to the first
  // *visible* item inside a category group — not the hidden acamprosate entry
  // that sits inside the Recent group (first in DOM order) and stays hidden
  // when the filter doesn't match it.
  const first = page.locator('#paletteList .cat-group .nav-item:visible').first();
  await first.waitFor({ state: 'visible', timeout: 10_000 });
  await first.click();
  // Palette closes when a drug is selected.
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  // Wait for the hero to show the new drug — the only reliable signal that the
  // full API fetch + hero render has completed when sections were already visible.
  await expect(page.locator('.hero-name')).toContainText(searchTerm, {
    ignoreCase: true,
    timeout: 15_000,
  });
}

// ─── Drug search & section load ───────────────────────────────────────────────

test.describe('Drug search and section load', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('command palette opens, drug list loads, and first drug can be selected', async ({ page }) => {
    await goHome(page);

    // Open palette via button
    await page.locator('#paletteBtn').click();
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');

    // Drug list must have populated from the API
    const items = page.locator('#paletteList .nav-item');
    await items.first().waitFor({ state: 'visible', timeout: 15_000 });
    expect(await items.count()).toBeGreaterThan(0);

    // Footer shows total count (unfiltered: no "of")
    const footerText = (await page.locator('#paletteFooterCount').textContent()) ?? '';
    expect(footerText).toMatch(/\d+ medications/);
    expect(footerText).not.toContain(' of ');

    // Select first drug — palette should close and detail view should appear
    await items.first().click();
    await expect(page.locator('#palette')).not.toHaveClass(/open/);
    await page.locator('.hero-right').waitFor({ state: 'attached', timeout: 10_000 });
    await expect(page.locator('.stat-item').first()).toBeVisible();
  });

  test('rapid palette open and close does not move focus back into the hidden palette', async ({ page }) => {
    await goHome(page);

    await page.locator('#paletteBtn').click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('palette')?.getAttribute('aria-hidden') === 'true');
    await page.waitForTimeout(80);

    const activeId = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '');
    expect(activeId).not.toBe('paletteInput');
    await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'true');
  });

  test('malformed hash fragments do not crash initial rendering', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/#%E0%A4%A');

    await page.locator('.hero-name').waitFor({ state: 'visible', timeout: 15_000 });
    await expect(page.locator('.stat-item').first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('typing a search term filters drugs and clicking the result loads it', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    // Filter to a specific drug confirmed to be in the database (first entry, ID 1)
    await page.locator('#paletteInput').fill('acamprosate');
    await expect(page.locator('#paletteFooterCount')).toContainText(' of ');

    // First result should be visible
    const firstResult = page.locator('#paletteList .nav-item').first();
    await expect(firstResult).toBeVisible();

    // Click it and confirm the drug detail view renders
    await firstResult.click();
    await page.locator('.hero-right').waitFor({ state: 'attached', timeout: 10_000 });
    await expect(page.locator('.stat-item').first()).toBeVisible();

    // The drug name in the hero should contain "acamprosate" (case-insensitive)
    const heroTitle = await page.locator('.hero-name').first().textContent();
    expect((heroTitle ?? '').toLowerCase()).toContain('acamprosate');
  });

  test('loading a drug renders expanded section cards with paired body elements', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    // At least one section card must exist
    const heads = page.locator('.section-head');
    await heads.first().waitFor({ state: 'visible', timeout: 10_000 });
    const count = await heads.count();
    expect(count).toBeGreaterThan(0);

    // Each section card starts expanded
    await expect(heads.first()).toHaveAttribute('aria-expanded', 'true');

    // aria-controls must point to a real body element in the DOM
    for (let i = 0; i < Math.min(count, 4); i++) {
      const bodyId = await heads.nth(i).getAttribute('aria-controls');
      expect(bodyId).toBeTruthy();
      await expect(page.locator(`#${bodyId}`)).toBeAttached();
    }
  });
});

// ─── Patient context ───────────────────────────────────────────────────────────

test.describe('Patient context', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('patient panel opens and closes via button and close button', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    // Open panel
    await page.locator('#patientBtn').click();
    const panel = page.locator('#patientPanel');
    await expect(panel).toHaveAttribute('aria-hidden', 'false');
    await expect(panel).not.toHaveAttribute('inert');

    // Close via ×
    await page.locator('#patientPanelClose').click();
    await expect(panel).toHaveAttribute('aria-hidden', 'true');
    await expect(panel).toHaveAttribute('inert', '');
  });

  test('setting eGFR and applying updates the patient button label', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    // Open and fill eGFR
    await page.locator('#patientBtn').click();
    await page.locator('#ppEgfr').fill('30');
    await page.locator('#ppApply').click();

    // Panel should now be hidden
    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');

    // Patient button label must reflect the eGFR value
    await expect(page.locator('#patientBtnText')).toContainText('eGFR 30');
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx'))).toBeNull();
  });

  test('setting pregnancy status and applying updates the patient button label', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    await page.locator('#patientBtn').click();
    await page.locator('#ppPregnancy').selectOption('pregnant');
    await page.locator('#ppApply').click();

    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#patientBtnText')).toContainText('Pregnant');
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx'))).toBeNull();
  });

  test('applying serum creatinine context highlights renal-relevant section rows', async ({ page }) => {
    // Acamprosate has source-backed renal contraindication metadata based on
    // serum creatinine rather than the older eGFR-only threshold.
    await goHome(page);
    await loadDrug(page, 0);

    // Wait for sections to fully render before applying context
    await page.locator('.section-head').first().waitFor({ state: 'visible', timeout: 10_000 });

    // Set SCr above the PI-backed contraindication threshold.
    await page.locator('#patientBtn').click();
    await page.locator('#ppScr').fill('121');
    await page.locator('#ppApply').click();

    // Panel closes and button label updates
    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#patientBtnText')).toContainText('SCr 121');
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('cg_patient_ctx'))).toBeNull();

    // At least one renal cell should be highlighted for the SCr context.
    await expect(page.locator('.pc-row-egfr').first()).toBeAttached();
  });

  test('Escape key closes an open patient panel', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    await page.locator('#patientBtn').click();
    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'false');

    await page.keyboard.press('Escape');
    await expect(page.locator('#patientPanel')).toHaveAttribute('aria-hidden', 'true');
  });
});

// ─── Palette show-more expansion ──────────────────────────────────────────────

test.describe('Palette show-more expansion', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('mechanism section caps at 12 results and expands on click', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    // Switch to the Psychiatry category chip so name-match results are limited
    // to psychiatry drugs.  The 34 antibiotic drugs are then surfaced
    // exclusively via the Mechanism section — giving 34 > IND_RESULTS_LIMIT (12)
    // results which forces the cap + show-more button to appear.
    await page.locator('#paletteChips [data-chip="Psychiatry"]').click();
    await page.locator('#paletteInput').fill('antibiotic');

    const mechGroup = page.locator('#mechanismGroup');
    await expect(mechGroup).toBeVisible({ timeout: 5_000 });

    // Only IND_RESULTS_LIMIT (12) items are rendered visible initially
    const visibleItems = mechGroup.locator('.mechanism-items .nav-item:visible');
    await expect(visibleItems).toHaveCount(12);

    // The "show N more…" button must be present inside the mechanism group
    const showMoreBtn = mechGroup.locator('.ind-show-more-btn');
    await expect(showMoreBtn).toBeVisible();

    // Capture total item count before expanding, then click
    const totalMechItems = await mechGroup.locator('.mechanism-items .nav-item').count();
    await showMoreBtn.click();

    // Button now reads "Show fewer" (toggle) and stays visible
    await expect(showMoreBtn).toContainText('Show fewer');

    // Every item in the group must now be visible (full expansion)
    await expect(visibleItems).toHaveCount(totalMechItems);
  });

  test('indication section caps at 12 results and expands on click', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    // "pain" matches 31 drugs by indication text but appears in no drug's
    // name / class / subclass / tag — so all 31 land in the Indication section
    // rather than the name-match group, triggering the 12-result cap.
    await page.locator('#paletteInput').fill('pain');

    const indGroup = page.locator('#indicationGroup');
    await expect(indGroup).toBeVisible({ timeout: 5_000 });

    // Only 12 results visible initially
    const visibleItems = indGroup.locator('.indication-items .nav-item:visible');
    await expect(visibleItems).toHaveCount(12);

    // Show-more button is present
    const showMoreBtn = indGroup.locator('.ind-show-more-btn');
    await expect(showMoreBtn).toBeVisible();

    // Capture total item count before expanding, then click
    const totalIndItems = await indGroup.locator('.indication-items .nav-item').count();
    await showMoreBtn.click();

    // Button now reads "Show fewer" (toggle) and stays visible
    await expect(showMoreBtn).toContainText('Show fewer');

    // Every item in the group must now be visible (full expansion)
    await expect(visibleItems).toHaveCount(totalIndItems);
  });

  test('indication show-more is a toggle — clicking Show fewer re-collapses the list', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);
    await page.locator('#paletteInput').fill('pain');

    const indGroup = page.locator('#indicationGroup');
    await expect(indGroup).toBeVisible({ timeout: 5_000 });

    const visibleItems = indGroup.locator('.indication-items .nav-item:visible');
    await expect(visibleItems).toHaveCount(12);

    const totalIndItems = await indGroup.locator('.indication-items .nav-item').count();
    const showMoreBtn = indGroup.locator('.ind-show-more-btn');

    // Expand
    await showMoreBtn.click();
    await expect(showMoreBtn).toContainText('Show fewer');
    await expect(visibleItems).toHaveCount(totalIndItems);

    // Collapse via the same button
    await showMoreBtn.click();
    await expect(showMoreBtn).toContainText('more');
    await expect(visibleItems).toHaveCount(12);
  });

  test('changing the search term resets the indication list to collapsed state', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    // "pain" → >12 indication matches → expand all
    await page.locator('#paletteInput').fill('pain');
    const indGroup = page.locator('#indicationGroup');
    await expect(indGroup).toBeVisible({ timeout: 5_000 });

    const showMoreBtn = indGroup.locator('.ind-show-more-btn');
    await showMoreBtn.click();
    await expect(showMoreBtn).toContainText('Show fewer');

    // Change the search term — "anxiety" also returns >12 indication results,
    // so the indication group re-renders and the show-more button must restart
    // in its collapsed ("Show N more") state proving expanded state was not
    // preserved across renders.
    await page.locator('#paletteInput').fill('anxiety');
    await expect(indGroup).toBeVisible({ timeout: 5_000 });

    const newShowMoreBtn = indGroup.locator('.ind-show-more-btn');
    await expect(newShowMoreBtn).toBeVisible({ timeout: 3_000 });
    await expect(newShowMoreBtn).toContainText('more');
    await expect(newShowMoreBtn).not.toContainText('fewer');

    // Only IND_RESULTS_LIMIT items visible — list is collapsed
    const visibleItems = indGroup.locator('.indication-items .nav-item:visible');
    await expect(visibleItems).toHaveCount(12);
  });
});

// ─── Mechanism synonym search ─────────────────────────────────────────────────

test.describe('Mechanism synonym search', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('searching "water pill" surfaces Frusemide in the mechanism group', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    await page.locator('#paletteInput').fill('water pill');

    const mechGroup = page.locator('#mechanismGroup');
    await expect(mechGroup).toBeVisible({ timeout: 10_000 });

    // Accept both Australian (Frusemide) and INN (Furosemide) spellings so the
    // test stays valid regardless of future data-set normalisation.
    const match = mechGroup.locator('.mechanism-items .nav-name').filter({
      hasText: /frusemide|furosemide/i,
    });
    await expect(match.first()).toBeVisible({ timeout: 10_000 });
  });

  test('searching "blood thinner" surfaces Warfarin or Apixaban in the mechanism group', async ({ page }) => {
    await goHome(page);
    await ensurePaletteOpen(page);

    await page.locator('#paletteInput').fill('blood thinner');

    const mechGroup = page.locator('#mechanismGroup');
    await expect(mechGroup).toBeVisible({ timeout: 10_000 });

    // Wait for at least one of Warfarin or Apixaban to be visible — both are
    // anticoagulants that the synonym maps onto.  Using a visibility assertion
    // (rather than raw counts) avoids a race between group visibility and item
    // render completing.
    const warfarin = mechGroup.locator('.mechanism-items .nav-name').filter({
      hasText: /warfarin/i,
    });
    const apixaban = mechGroup.locator('.mechanism-items .nav-name').filter({
      hasText: /apixaban/i,
    });

    await expect(warfarin.or(apixaban).first()).toBeVisible({ timeout: 10_000 });
  });

  // ── Data-driven: additional lay terms ────────────────────────────────────────
  // Each entry is [searchTerm, expectedDrugRegex].  The test fills the palette
  // input with the lay term, waits for #mechanismGroup to appear, then asserts
  // at least one .nav-name in that group matches the expected drug pattern.
  // All terms here are deliberately colloquial / lay language.  This is the key
  // criterion: a term that appears in a drug's name, class, or subclass would
  // surface those drugs in the regular name-match group and exclude them from
  // #mechanismGroup.  E.g. "statin" matches "Atorvastatin" by name, and
  // "antidepressant" matches the drug class — both would leave mechMatchMap
  // empty.  The terms below have been verified to be absent from every drug's
  // name / class / subclass in the current dataset.
  const synonymCases: Array<[string, RegExp]> = [
    // Sleeping pills → benzodiazepines (Diazepam, Lorazepam, Alprazolam …)
    ['sleeping pill',       /diazepam|lorazepam|alprazolam/i],
    // Cholesterol pill → fibrate (Fenofibrate has no indication text so it lands
    // in mechMatchMap rather than being captured by the indication index)
    ['cholesterol pill',    /fenofibrate/i],
    // Blood-pressure pill → ACE-Is / ARBs / CCBs (Perindopril, Candesartan …)
    ['blood pressure pill', /perindopril|candesartan|felodipine|nifedipine/i],
    // Happy pill → SSRIs / SNRIs (Sertraline, Fluoxetine, Escitalopram …)
    ['happy pill',          /sertraline|fluoxetine|escitalopram|citalopram/i],
    // Fluid pill → loop / K-sparing diuretics (Frusemide, Amiloride …)
    ['fluid pill',          /frusemide|furosemide|amiloride/i],
    // Blood-thinning tablet → DOACs / LMWH (Apixaban, Dabigatran, Enoxaparin …)
    ['blood thinning tablet', /apixaban|dabigatran|enoxaparin|edoxaban/i],
    // Nerve blocker → local anaesthetics (Bupivacaine, Lignocaine …)
    ['nerve blocker',       /bupivacaine|lignocaine|lidocaine/i],
    // Beta pill → beta blockers (Atenolol, Bisoprolol, Metoprolol …)
    ['beta pill',           /atenolol|bisoprolol|metoprolol|propranolol/i],
  ];

  for (const [term, expected] of synonymCases) {
    test(`searching "${term}" surfaces an expected drug in the mechanism group`, async ({ page }) => {
      await goHome(page);
      await ensurePaletteOpen(page);

      await page.locator('#paletteInput').fill(term);

      const mechGroup = page.locator('#mechanismGroup');
      await expect(mechGroup).toBeVisible({ timeout: 10_000 });

      const match = mechGroup.locator('.mechanism-items .nav-name').filter({ hasText: expected });
      await expect(match.first()).toBeVisible({ timeout: 10_000 });
    });
  }
});

// ─── Drug comparison ───────────────────────────────────────────────────────────

test.describe('Drug comparison', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('adding a drug shows it in the compare bar with a hint to add more', async ({ page }) => {
    await goHome(page);
    await loadDrug(page, 0);

    // Add current drug to comparison
    await page.locator('#compareToggleBtn').click();

    // One chip appears in the compare bar
    const chips = page.locator('#compareBarDrugs .compare-bar-chip');
    await expect(chips.first()).toBeVisible();
    expect(await chips.count()).toBe(1);

    // Hint prompts to add 1 more
    await expect(page.locator('#compareBarHint')).toContainText('Add 1 more');

    // Compare button is still disabled (need ≥ 2 drugs)
    await expect(page.locator('#compareViewBtn')).toBeDisabled();
  });

  test('adding two drugs enables Compare and opens the comparison view', async ({ page }) => {
    await goHome(page);

    // Load and add drug 1 (Acamprosate — first drug in the DB)
    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();

    // Load and add drug 2 — must use name search: after loading drug 1,
    // a "Recent" row appears and shifts all palette indices by 1.
    await loadDrugBySearch(page, 'bupropion');
    await page.locator('#compareToggleBtn').click();

    // Bar should now have 2 chips
    const chips = page.locator('#compareBarDrugs .compare-bar-chip');
    await expect(chips.first()).toBeVisible();
    expect(await chips.count()).toBe(2);

    // Compare button must be enabled
    const compareBtn = page.locator('#compareViewBtn');
    await expect(compareBtn).not.toBeDisabled();

    // Open the comparison view
    await compareBtn.click();

    // Dialog is open
    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false');
    await expect(compareView).not.toHaveAttribute('inert');

    // Count badge shows "2 drugs"
    await expect(page.locator('#cvCount')).toContainText('2');

    // Comparison table has been rendered with content
    await expect(page.locator('#compareTable')).not.toBeEmpty();
  });

  test('closing the comparison view hides the overlay', async ({ page }) => {
    await goHome(page);

    // Add two drugs and open the view
    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();
    await loadDrugBySearch(page, 'bupropion');
    await page.locator('#compareToggleBtn').click();
    await page.locator('#compareViewBtn').click();

    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false');

    // Close via the × button
    await page.locator('#compareClose').click();
    await expect(compareView).toHaveAttribute('aria-hidden', 'true');
    await expect(compareView).toHaveAttribute('inert', '');
  });

  test('Escape key closes the comparison view', async ({ page }) => {
    await goHome(page);

    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();
    await loadDrugBySearch(page, 'bupropion');
    await page.locator('#compareToggleBtn').click();
    await page.locator('#compareViewBtn').click();

    await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'false');

    await page.keyboard.press('Escape');
    await expect(page.locator('#compareView')).toHaveAttribute('aria-hidden', 'true');
  });

  test('compare bar shows filled slot dots for each drug added', async ({ page }) => {
    await goHome(page);
    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();

    // One filled slot after adding the first drug
    const filledSlots = page.locator('#compareBarSlots .compare-bar-slot.filled');
    await expect(filledSlots).toHaveCount(1);

    // At least one empty slot must remain (MAX_COMPARE > 1)
    const emptySlots = page.locator('#compareBarSlots .compare-bar-slot:not(.filled)');
    expect(await emptySlots.count()).toBeGreaterThan(0);

    // Add a second drug — filled count must increase
    await loadDrugBySearch(page, 'bupropion');
    await page.locator('#compareToggleBtn').click();
    await expect(filledSlots).toHaveCount(2);
  });

  test('compare bar enforces the three-drug capacity without adding stale chips', async ({ page }) => {
    await goHome(page);

    for (const term of ['acamprosate', 'bupropion', 'hydrochlorothiazide']) {
      await loadDrugBySearch(page, term);
      await page.locator('#compareToggleBtn').click();
    }

    await expect(page.locator('#compareBarSlots .compare-bar-slot.filled')).toHaveCount(3);
    await expect(page.locator('#compareBarDrugs .compare-bar-chip')).toHaveCount(3);
    await expect(page.locator('#compareBarHint')).toContainText('Max reached');
    await expect(page.locator('#compareViewBtn')).not.toBeDisabled();

    await loadDrugBySearch(page, 'diphenhydramine');
    await page.locator('#compareToggleBtn').click();
    await expect(page.locator('#compareBarSlots .compare-bar-slot.filled')).toHaveCount(3);
    await expect(page.locator('#compareBarDrugs .compare-bar-chip')).toHaveCount(3);
    await expect(page.locator('#compareBarDrugs')).not.toContainText('Diphenhydramine');
  });

  test('compare hash removes duplicates and ignores invalid slugs safely', async ({ page }) => {
    await page.goto('/#compare=acamprosate,acamprosate,not-a-real-drug,bupropion-sr');
    await page.waitForLoadState('networkidle');

    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
    await expect(page.locator('#cvCount')).toContainText('2');
    await expect(page.locator('#compareTable .cv-drug-header')).toHaveCount(2);
    await expect(page.locator('#compareTable')).toContainText('Acamprosate');
    await expect(page.locator('#compareTable')).toContainText('Bupropion SR');
  });

  test('removing drugs from an open compare overlay re-renders or closes safely', async ({ page }) => {
    await page.goto('/#compare=acamprosate,bupropion-sr,hydrochlorothiazide');
    await page.waitForLoadState('networkidle');

    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
    await expect(page.locator('#compareTable .cv-drug-header')).toHaveCount(3);

    await page.locator('#compareTable .cv-drug-remove-btn[aria-label="Remove Hydrochlorothiazide"]').click();
    await expect(compareView).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#compareTable .cv-drug-header')).toHaveCount(2);
    await expect(page.locator('#cvCount')).toContainText('2');

    await page.locator('#compareTable .cv-drug-remove-btn[aria-label="Remove Bupropion SR"]').click();
    await expect(compareView).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#compareViewBtn')).toBeDisabled();
  });

  test('drug chips use the drug accent colour as their inline background', async ({ page }) => {
    // Fetch the drug record first so we have the ground-truth accent hex.
    const accentRes = await page.request.get('/api/drugs/acamprosate');
    const { accent: accentHex }: { accent: string } = await accentRes.json();
    // Sanity-check: accent must be a 6-digit hex colour
    expect(accentHex).toMatch(/^#[0-9a-fA-F]{6}$/);

    await goHome(page);
    await loadDrugBySearch(page, 'acamprosate');
    await page.locator('#compareToggleBtn').click();

    const chip = page.locator('#compareBarDrugs .compare-bar-chip').first();
    await expect(chip).toBeVisible();

    // The chip background is rendered as `accent + "cc"` (hex + opacity suffix).
    // Read the browser-computed backgroundColor and verify it contains the
    // expected RGB components derived from the drug's accent hex.
    const r = parseInt(accentHex.slice(1, 3), 16);
    const g = parseInt(accentHex.slice(3, 5), 16);
    const b = parseInt(accentHex.slice(5, 7), 16);
    const computedBg = await chip.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    // Computed value is "rgba(r, g, b, a)" — assert the correct RGB triple
    expect(computedBg).toContain(`${r}, ${g}, ${b}`);
  });

  test('stats grid cells with differing numeric values get num-best and num-worst classes', async ({ page }) => {
    // Navigate via the compare hash — the app opens the overlay automatically.
    // waitForLoadState('networkidle') ensures fetchDrugCategories() has settled
    // before we poll for aria-hidden, avoiding a false timeout when the first
    // categories request takes slightly longer than the polling window.
    await page.goto('/#compare=acamprosate,bupropion-sr');
    await page.waitForLoadState('networkidle');

    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
    await expect(page.locator('#compareTable .cv-stat-row').first()).toBeAttached({ timeout: 15_000 });

    // When two drugs have differing numeric stat values, the engine marks
    // the lower as num-best and the higher as num-worst
    await expect(page.locator('.cv-stat-value.num-best').first()).toBeAttached();
    await expect(page.locator('.cv-stat-value.num-worst').first()).toBeAttached();
  });

  test('section rows with differing content get the has-diff class', async ({ page }) => {
    // Navigate via the compare hash — the app opens the overlay automatically.
    await page.goto('/#compare=acamprosate,bupropion-sr');
    await page.waitForLoadState('networkidle');

    const compareView = page.locator('#compareView');
    await expect(compareView).toHaveAttribute('aria-hidden', 'false', { timeout: 15_000 });
    await expect(page.locator('#compareTable .cv-section-row').first()).toBeAttached({ timeout: 15_000 });

    // Acamprosate and Bupropion SR are clinically distinct drugs — at least one
    // section must have differing content, earning the has-diff highlight
    await expect(page.locator('.cv-section-row.has-diff').first()).toBeAttached();
  });
});
