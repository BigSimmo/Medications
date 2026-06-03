import { expect, test, type Page } from '@playwright/test';

async function applyBrowserZoom(page: Page, scale = 2): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale });
}

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    mainWidth: document.getElementById('main')?.scrollWidth ?? 0,
    viewportWidth: window.innerWidth,
  }));
  expect(result.documentWidth, `${label}: document overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.bodyWidth, `${label}: body overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
  expect(result.mainWidth, `${label}: main overflow`).toBeLessThanOrEqual(result.viewportWidth + 1);
}

async function expectKeySurfacesVisible(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return {
        bottom: Math.round(box.bottom),
        height: Math.round(box.height),
        left: Math.round(box.left),
        right: Math.round(box.right),
        top: Math.round(box.top),
        width: Math.round(box.width),
      };
    };
    return {
      hero: rect('.hero-name'),
      mobileDock: rect('#mobileClinicalDock'),
      palette: rect('#palette.open #palettePanel'),
      sectionNav: rect('.section-nav-wrap'),
      stats: rect('.stats-bar'),
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    };
  });

  const expectedSurfaces: Record<string, typeof result.hero> = {
    hero: result.hero,
    palette: result.palette,
    stats: result.stats,
  };
  if (result.viewportWidth <= 768) {
    expectedSurfaces.mobileDock = result.mobileDock;
  } else {
    expectedSurfaces.sectionNav = result.sectionNav;
  }

  for (const [name, box] of Object.entries(expectedSurfaces)) {
    if (!box) continue;
    expect(box.width, `${label}: ${name} width`).toBeGreaterThan(0);
    expect(box.height, `${label}: ${name} height`).toBeGreaterThan(0);
    expect(box.left, `${label}: ${name} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${label}: ${name} right edge`).toBeLessThanOrEqual(result.viewportWidth + 1);
  }
}

test('medication detail and palette remain usable under browser 200 percent zoom', async ({ page }, testInfo) => {
  const label = testInfo.project.name;
  await applyBrowserZoom(page, 2);
  await page.goto('/#acamprosate');
  await expect(page.locator('.hero-name')).toContainText('Acamprosate');
  await expectNoHorizontalOverflow(page, `${label} 200 percent medication`);
  await expectKeySurfacesVisible(page, `${label} 200 percent medication`);

  await page.locator('#paletteBtn').click();
  await expect(page.locator('#palette')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#paletteInput')).toBeVisible();
  await expectNoHorizontalOverflow(page, `${label} 200 percent palette`);
  await expectKeySurfacesVisible(page, `${label} 200 percent palette`);
});
