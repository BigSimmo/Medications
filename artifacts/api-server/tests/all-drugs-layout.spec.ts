import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { captureBrowserErrors, expectNoUnexpectedBrowserErrors } from './browser-error-helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshotPath = path.resolve(__dirname, '../../../scripts/src/drugs-snapshot.json');

interface DrugFixture {
  slug: string;
  name: string;
  stats: unknown[];
  sections: Array<{ rows: unknown[] }>;
}

const allDrugs = JSON.parse(readFileSync(snapshotPath, 'utf8')) as DrugFixture[];
const parsedMaxDrugs = Number(process.env.ALL_DRUG_MAX_SLUGS ?? 0);
const maxDrugs = Number.isFinite(parsedMaxDrugs) && parsedMaxDrugs > 0 ? Math.floor(parsedMaxDrugs) : 0;
const drugs = maxDrugs > 0 ? allDrugs.slice(0, maxDrugs) : allDrugs;
const parsedChunkSize = Number(process.env.ALL_DRUG_CHUNK_SIZE ?? 8);
const chunkSize = Number.isFinite(parsedChunkSize) && parsedChunkSize > 0 ? Math.floor(parsedChunkSize) : 8;
const pageErrors = new WeakMap<Page, ReturnType<typeof captureBrowserErrors>>();

console.log(
  `[all-drugs-layout] selected ${drugs.length}/${allDrugs.length} drugs, chunk size ${chunkSize}. ` +
    `Set ALL_DRUG_MAX_SLUGS or ALL_DRUG_EXHAUSTIVE_PROJECTS=1 to tune coverage.`,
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

async function loadDrugFromHash(page: Page, drug: DrugFixture): Promise<void> {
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
  await expect(page.locator('.sec-nav-chip').first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, captureBrowserErrors(page));
});

test.afterEach(async ({ page }, testInfo: TestInfo) => {
  await expectNoHorizontalOverflow(page, `${testInfo.project.name} after all-drug sweep`);
  expectNoUnexpectedBrowserErrors(pageErrors.get(page)!, testInfo.project.name);
});

for (const [chunkIndex, drugChunk] of chunkDrugs(drugs, chunkSize).entries()) {
  test(`all drug pages render without badge or layout defects (${chunkIndex + 1})`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);

    for (const drug of drugChunk) {
      await test.step(`${drug.slug}`, async () => {
        await loadDrugFromHash(page, drug);
        await expect(page.locator('.hero-badge')).toBeVisible();
        await expect(page.locator('.hero-schedule')).toBeVisible();
        await expect(page.locator('.stat-item')).toHaveCount(drug.stats.length);

        const expectedSections = drug.sections.filter((section) => section.rows.length > 0).length;
        await expect(page.locator('.section')).toHaveCount(expectedSections);
        await expectResponsiveNavigation(page);

        await expectBadgeFit(page, `${testInfo.project.name} ${drug.slug}`);
        await expectNoHorizontalOverflow(page, `${testInfo.project.name} ${drug.slug}`);
      });
    }
  });
}
