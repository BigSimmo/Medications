import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { captureBrowserErrors, expectNoUnexpectedBrowserErrors } from './browser-error-helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshotPath = path.resolve(__dirname, '../../../scripts/src/drugs-snapshot.json');
const defaultSlugs = ['naltrexone', 'bupropion-sr', 'methadone'];
const requestedSlugs = (process.env.EDITED_DRUG_SLUGS ?? defaultSlugs.join(','))
  .split(',')
  .map((slug) => slug.trim())
  .filter(Boolean);
const parsedMaxSlugs = Number(process.env.EDITED_DRUG_MAX_SLUGS ?? 0);
const maxSlugs = Number.isFinite(parsedMaxSlugs) && parsedMaxSlugs > 0 ? Math.floor(parsedMaxSlugs) : 0;
const selectedSlugs = maxSlugs > 0 ? requestedSlugs.slice(0, maxSlugs) : requestedSlugs;
const chunkSize = Math.max(1, Number(process.env.EDITED_DRUG_CHUNK_SIZE ?? 8));

interface DrugFixture {
  slug: string;
  name: string;
  quick?: unknown[];
  stats: unknown[];
  sections: Array<{ rows: unknown[] }>;
}

const allDrugs = JSON.parse(readFileSync(snapshotPath, 'utf8')) as DrugFixture[];
const drugs = selectedSlugs.map((slug) => {
  const drug = allDrugs.find((entry) => entry.slug === slug);
  if (!drug) throw new Error(`Edited-drug layout fixture missing slug: ${slug}`);
  return drug;
});
const pageErrors = new WeakMap<Page, ReturnType<typeof captureBrowserErrors>>();

console.log(
  `[edited-drugs-layout] selected ${drugs.length}/${requestedSlugs.length} requested drugs, chunk size ${chunkSize}. ` +
    `Set EDITED_DRUG_MAX_SLUGS or EDITED_DRUG_CHUNK_SIZE to tune coverage.`,
);

function chunkDrugs<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function expectNoHorizontalOverflow(page: Page, context: string): Promise<void> {
  const result = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      mainWidth: document.getElementById('main')?.scrollWidth ?? 0,
    };
  });
  expect(result.documentWidth, `${context}: document overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.bodyWidth, `${context}: body overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.mainWidth, `${context}: main overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
}

async function expectBadgeFit(page: Page, context: string): Promise<void> {
  const failures = await page.evaluate(() => {
    const selectors = [
      '.hero-badge',
      '.hero-schedule',
      '.ind-tag',
      '.risk-pill',
      '.dose-amt',
      '.dose-max',
      '.time-badge',
      '.route-badge',
      '.lab-badge',
      '.mech-badge',
      '.pop-badge',
    ];
    return Array.from(document.querySelectorAll<HTMLElement>(selectors.join(',')))
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          text: el.textContent?.trim() ?? '',
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          viewportWidth: window.innerWidth,
        };
      })
      .filter((box) => box.width <= 0 || box.left < -1 || box.right > box.viewportWidth + 1);
  });
  expect(failures, `${context}: clipped badges`).toEqual([]);
}

async function expectHeroDoesNotIntersectActions(page: Page, context: string): Promise<void> {
  const overlaps = await page.evaluate(() => {
    const name = document.querySelector<HTMLElement>('.hero-name')?.getBoundingClientRect();
    const actionRects = Array.from(document.querySelectorAll<HTMLElement>('.hero-right, .hero-badge, .hero-schedule, .icon-btn'))
      .map((el) => el.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    if (!name) return ['missing hero name'];
    return actionRects
      .filter((rect) => !(name.right <= rect.left || name.left >= rect.right || name.bottom <= rect.top || name.top >= rect.bottom))
      .map((rect) => ({
        name: { left: name.left, right: name.right, top: name.top, bottom: name.bottom },
        action: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      }));
  });
  expect(overlaps, `${context}: hero title intersects hero actions`).toEqual([]);
}

async function loadDrug(page: Page, drug: DrugFixture): Promise<void> {
  await page.goto(`/#${drug.slug}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-drug-guide-ready', 'true', { timeout: 15_000 });
  await expect(page.locator('.hero-name')).toContainText(drug.name, { timeout: 15_000 });
}

async function expectResponsiveNavigation(page: Page): Promise<void> {
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth <= 768) {
    await expect(page.locator('.section-nav-wrap')).toBeHidden();
    await expect(page.locator('#mobileClinicalDock')).toBeVisible();
    return;
  }
  await expect(page.locator('.sec-nav-strip')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, captureBrowserErrors(page));
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  await expectNoHorizontalOverflow(page, `${testInfo.project.name} edited-drug sweep`);
  expectNoUnexpectedBrowserErrors(pageErrors.get(page)!, testInfo.project.name);
});

for (const [chunkIndex, drugChunk] of chunkDrugs(drugs, chunkSize).entries()) {
  test(`recently edited drug pages keep structure, badges, and responsive layout intact (${chunkIndex + 1})`, async ({ page }, testInfo) => {
    for (const drug of drugChunk) {
      await test.step(drug.slug, async () => {
        await loadDrug(page, drug);
        await expect(page.locator('.hero-badge')).toBeVisible();
        await expect(page.locator('.hero-schedule')).toBeVisible();
        await expect(page.locator('.stat-item')).toHaveCount(drug.stats.length);
        await expectResponsiveNavigation(page);
        await expect(page.locator('.section')).toHaveCount(drug.sections.filter((section) => section.rows.length > 0).length);
        if ((drug.quick ?? []).length > 0) {
          await expect(page.locator('.inline-quick-prescribing [data-action="open-quick-prescribing"]')).toBeVisible();
        }

        await expectBadgeFit(page, `${testInfo.project.name} ${drug.slug}`);
        await expectHeroDoesNotIntersectActions(page, `${testInfo.project.name} ${drug.slug}`);
        await expectNoHorizontalOverflow(page, `${testInfo.project.name} ${drug.slug}`);
      });
    }
  });
}
