import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG } = require('../playwright.local-config.cjs');
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.CSS_BASELINE_PORT ?? LOCAL_DEV_CONFIG.fixturePorts.design);
const baseURL = `http://127.0.0.1:${port}`;
const includeJson = process.argv.includes('--json');
const expectedHash = process.env.CSS_BASELINE_EXPECTED_HASH?.trim();

const viewports = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 800 },
];

const styleProps = [
  'display',
  'position',
  'gridTemplateColumns',
  'alignItems',
  'justifyContent',
  'gap',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginBottom',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderTopLeftRadius',
  'backgroundColor',
  'backgroundImage',
  'boxShadow',
  'color',
  'fontSize',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'overflowX',
  'overflowY',
];

const selectorGroups = {
  base: [
    '.clinical-brief',
    '.clinical-brief-head',
    '.clinical-brief-item',
    '.section-head',
    '.sec-cell',
    '.sec-cell-label',
    '.sec-cell-value',
    '.siblings-panel',
    '.sibling-card',
    '.clinical-footer',
    '.clinical-footer .user-guide-open',
  ],
  palette: [
    '#palettePanel',
    '#paletteChips',
    '.palette-chip.active',
    '#paletteClassChips',
    '#paletteList .nav-item',
  ],
  userGuide: [
    '#userGuideContent',
    '#userGuideHeader',
    '#userGuideBody',
    '.site-guide-layout .user-guide-item',
    '.site-guide-layout .user-guide-item-title',
    '.site-guide-layout .user-guide-item-text',
    '.user-guide-note',
  ],
};

function startFixtureServer() {
  const output = [];
  const server = spawn(
    process.execPath,
    ['tests/serve-drug-guide.mjs', '--port', String(port), '--fixture'],
    {
      cwd: apiDir,
      env: { ...process.env, PORT: String(port), FIXTURE_MODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const remember = (stream, label) => {
    stream?.on('data', (chunk) => {
      output.push(`[${label}] ${chunk.toString()}`);
      if (output.length > 30) output.shift();
    });
  };
  remember(server.stdout, 'stdout');
  remember(server.stderr, 'stderr');
  server.output = output;
  return server;
}

async function waitForHealth() {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseURL}/api/healthz`);
      if (response.ok) {
        const health = await response.json();
        const identity = await fetch(`${baseURL}${LOCAL_DEV_CONFIG.identityEndpointPath}`).then((res) => res.json());
        if (
          health.projectId === LOCAL_DEV_CONFIG.projectId &&
          identity.projectId === LOCAL_DEV_CONFIG.projectId &&
          identity.port === port
        ) {
          return;
        }
      }
    } catch {
      // Retry until the fixture server is listening.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const recentOutput = server.output?.length ? `\nRecent fixture output:\n${server.output.join('')}` : '';
  throw new Error(`Fixture server did not become healthy at ${baseURL}${recentOutput}`);
}

function terminateFixtureServer(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    server.once('exit', done);
    if (process.platform === 'win32') {
      spawnSync('taskkill.exe', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
    } else {
      server.kill('SIGTERM');
      setTimeout(() => {
        if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL');
      }, 5_000).unref();
    }
    setTimeout(done, 10_000).unref();
  });
}

async function snapshotSelectors(page, selectors) {
  const entries = {};
  for (const selector of selectors) {
    entries[selector] = await page.evaluate(
      ({ selector, styleProps }) => {
        const matches = Array.from(document.querySelectorAll(selector));
        const visible = matches.find((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && rect.width > 0 && rect.height > 0;
        });
        const el = visible ?? matches[0];
        if (!el) return { count: 0, rect: null, style: null };
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          count: matches.length,
          rect: {
            width: Math.round(rect.width * 100) / 100,
            height: Math.round(rect.height * 100) / 100,
          },
          style: Object.fromEntries(styleProps.map((prop) => [prop, style[prop] ?? ''])),
        };
      },
      { selector, styleProps },
    );
  }
  return entries;
}

async function collectViewport(browser, viewport) {
  const page = await browser.newPage({ viewport });
  try {
    await page.goto(`${baseURL}/#acamprosate`, { waitUntil: 'domcontentloaded' });
    await page.locator('html[data-drug-guide-ready="true"]').waitFor({ timeout: 15_000 });
    await page.locator('.hero-name').waitFor({ state: 'visible', timeout: 15_000 });

    const base = await snapshotSelectors(page, selectorGroups.base);

    await page.locator('#paletteBtn').click();
    await page.locator('#palette[aria-hidden="false"]').waitFor({ timeout: 15_000 });
    await page.locator('#paletteList .nav-item').first().waitFor({ state: 'visible', timeout: 15_000 });
    const palette = await snapshotSelectors(page, selectorGroups.palette);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('palette')?.getAttribute('aria-hidden') === 'true');

    await page.locator('.clinical-footer .user-guide-open, .user-guide-open').first().click();
    await page.locator('#userGuidePanel[aria-hidden="false"]').waitFor({ timeout: 15_000 });
    const userGuide = await snapshotSelectors(page, selectorGroups.userGuide);

    return { base, palette, userGuide };
  } finally {
    await page.close();
  }
}

function stableHashPayload(data) {
  return Object.fromEntries(
    Object.entries(data).map(([name, groups]) => [
      name,
      Object.fromEntries(
        Object.entries(groups).map(([group, selectors]) => [
          group,
          Object.fromEntries(
            Object.entries(selectors).map(([selector, value]) => [
              selector,
              {
                count: value.count,
                style: value.style,
              },
            ]),
          ),
        ]),
      ),
    ]),
  );
}

const server = startFixtureServer();
let browser;

try {
  await waitForHealth();
  browser = await chromium.launch({ headless: true });
  const data = {};
  for (const viewport of viewports) {
    data[viewport.name] = await collectViewport(browser, viewport);
  }
  const hash = crypto.createHash('sha256').update(JSON.stringify(stableHashPayload(data))).digest('hex');
  const summary = Object.fromEntries(
    Object.entries(data).map(([name, groups]) => [
      name,
      Object.fromEntries(
        Object.entries(groups).map(([group, selectors]) => [
          group,
          Object.fromEntries(Object.entries(selectors).map(([selector, value]) => [selector, value.count])),
        ]),
      ),
    ]),
  );
  console.log(JSON.stringify(includeJson ? { hash, data } : { hash, summary }, null, 2));
  if (expectedHash && hash !== expectedHash) {
    throw new Error(`Computed style baseline hash changed: expected ${expectedHash}, received ${hash}`);
  }
} finally {
  if (browser) await browser.close();
  await terminateFixtureServer(server);
}
