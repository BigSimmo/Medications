import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

/**
 * Parameterised single-drug visual proof test, driven by env vars.
 * Skipped entirely when DRUG_SLUG is not set so the regular test suite
 * does not execute it.
 *
 *   DRUG_SLUG       — slug or numeric id of the drug to verify.
 *   DRUG_REPORT_DIR — optional directory to save screenshots into.
 */

const SLUG = process.env.DRUG_SLUG ?? '';
const REPORT_DIR = process.env.DRUG_REPORT_DIR ?? '';
const EXPECTED_ACCENT = (process.env.DRUG_ACCENT ?? '').toLowerCase();
const EXPECT_SCHEDULE = (process.env.DRUG_SCHEDULE ?? '').trim();
const EXPECT_STATS = process.env.DRUG_HAS_STATS === '1';

function normaliseColor(rgb: string): string {
  // Convert "rgb(2, 132, 199)" → "#0284c7" for comparison.
  const m = rgb.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (!m) return rgb.toLowerCase();
  return '#' + [m[1], m[2], m[3]].map((n) => parseInt(n, 10).toString(16).padStart(2, '0')).join('');
}

const BREAKPOINTS: { label: string; width: number; height: number }[] = [
  { label: 'mobile-375', width: 375, height: 800 },
  { label: 'tablet-834', width: 834, height: 1100 },
  { label: 'desktop-1280', width: 1280, height: 900 },
];

async function loadDrugByHash(page: Page, slug: string): Promise<void> {
  await page.goto(`/#${encodeURIComponent(slug)}`);
  // Wait for hero to populate from API + hash-routing to take effect.
  await page.locator('.hero-name').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('.stat-item, .section').first().waitFor({ state: 'visible', timeout: 15_000 });
}

test.describe('single-drug visual proof', () => {
  test.skip(!SLUG, 'DRUG_SLUG env var not set — skipping single-drug visual proof.');

  for (const bp of BREAKPOINTS) {
    test.describe(`@ ${bp.label}`, () => {
      test.use({ viewport: { width: bp.width, height: bp.height } });

      test(`renders ${SLUG} cleanly`, async ({ page }) => {
        await loadDrugByHash(page, SLUG);

        // Optional screenshot artefact.
        if (REPORT_DIR) {
          fs.mkdirSync(REPORT_DIR, { recursive: true });
          await page.screenshot({
            path: path.join(REPORT_DIR, `${SLUG}-${bp.label}.png`),
            fullPage: true,
          });
        }

        // 1. Hero — name, accent pill, schedule pill all rendered & non-empty.
        const heroName = (await page.locator('.hero-name').first().textContent())?.trim() ?? '';
        expect(heroName.length, 'hero name should be non-empty').toBeGreaterThan(0);

        // 1b. Hero accent — when the script passed an expected accent, assert
        // the rendered hero badge background matches it (renderer drift check).
        if (EXPECTED_ACCENT) {
          // Renderer applies accent as a CSS variable on `.hero` (inline
          // `style="--accent:${drug.accent}"`). Read it back rather than
          // sniffing computed background of any one pill — accent shows
          // up in border, text, and color-mix backgrounds across many
          // descendants, but the source of truth is `--accent` on .hero.
          const hero = page.locator('.hero').first();
          await expect(hero, `.hero must be present`).toBeVisible();
          const accentVar = (await hero.evaluate((el) =>
            getComputedStyle(el).getPropertyValue('--accent').trim(),
          )) as string;
          expect(
            accentVar.toLowerCase(),
            `hero --accent CSS var should be ${EXPECTED_ACCENT}`,
          ).toBe(EXPECTED_ACCENT);
        }

        // 1c. Schedule pill rendered when the entry declares one.
        if (EXPECT_SCHEDULE) {
          const sched = page.locator('.hero-schedule').first();
          await expect(sched, `hero schedule pill should be rendered`).toBeVisible();
          await expect(sched).toContainText(EXPECT_SCHEDULE);
        }

        // 1d. Stat ribbon rendered when the entry declares stats.
        if (EXPECT_STATS) {
          const statCount = await page.locator('.stat-item').count();
          expect(
            statCount,
            `stats ribbon should render at least one .stat-item`,
          ).toBeGreaterThan(0);
        }

        // 2. No horizontal scroll at this viewport.
        const overflow = await page.evaluate(() => {
          const docEl = document.documentElement;
          return { sw: docEl.scrollWidth, cw: docEl.clientWidth };
        });
        expect(
          overflow.sw,
          `horizontal scroll detected at ${bp.label}: scrollWidth ${overflow.sw} > clientWidth ${overflow.cw}`,
        ).toBeLessThanOrEqual(overflow.cw + 1);

        // 3. At least one section card rendered.
        const sectionCount = await page.locator('.section').count();
        expect(sectionCount, 'at least one .section rendered').toBeGreaterThan(0);

        // 4. No section card is visually empty (height < 30px implies broken render).
        const tinySections = await page.locator('.section').evaluateAll((els) =>
          els
            .map((el, i) => ({ i, h: (el as HTMLElement).getBoundingClientRect().height }))
            .filter((s) => s.h < 30),
        );
        expect(
          tinySections,
          `no .section should collapse below 30px (${tinySections.length} found)`,
        ).toHaveLength(0);

        // 5. .sec-grid column count: 2 cols ≥768px, 1 col < 768px.
        const gridCols = await page.locator('.sec-grid').first().evaluate((el) => {
          const cs = getComputedStyle(el).gridTemplateColumns;
          return cs.trim().split(/\s+/).filter(Boolean).length;
        }).catch(() => 0);
        if (gridCols > 0) {
          if (bp.width >= 768) {
            expect(gridCols, `.sec-grid should be 2-col at ${bp.label}`).toBe(2);
          } else {
            expect(gridCols, `.sec-grid should be 1-col at ${bp.label}`).toBe(1);
          }
        }

        // 6. Severity pills (when present) must not be wider than their cell.
        const overflowingPills = await page.locator('.risk-prefix, .risk-pill').evaluateAll((els) =>
          els
            .map((el) => {
              const r = (el as HTMLElement).getBoundingClientRect();
              const parent = (el.parentElement as HTMLElement | null)?.getBoundingClientRect();
              if (!parent) return null;
              return r.width > parent.width + 2 ? r.width : null;
            })
            .filter((v) => v !== null),
        );
        expect(
          overflowingPills,
          `severity pills should fit their parent cell (${overflowingPills.length} overflow at ${bp.label})`,
        ).toHaveLength(0);
      });
    });
  }
});
