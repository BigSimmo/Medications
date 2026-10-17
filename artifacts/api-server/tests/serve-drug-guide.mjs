import { previewIdentity } from '../../../scripts/portable-workflow.mjs';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { createHash } from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { LOCAL_DEV_CONFIG, identityPayload } = require('../../../scripts/local-dev-config.cjs');
const PROJECT_ID = LOCAL_DEV_CONFIG.projectId;
const APP_TITLE = LOCAL_DEV_CONFIG.displayName;

function cliValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) return '';
  return process.argv[index + 1];
}

function parseRequiredPort() {
  const rawPort = cliValue('--port') || process.env.PORT || '';
  if (!rawPort) {
    console.error('[serve-drug-guide] Refusing to start without an explicit --port or PORT value from local-dev-config.');
    process.exit(2);
  }
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    console.error(`[serve-drug-guide] Invalid port "${rawPort}".`);
    process.exit(2);
  }
  if (!LOCAL_DEV_CONFIG.allowedLocalPorts.includes(parsed)) {
    console.error(`[serve-drug-guide] Refusing unregistered local port ${parsed}. Update .project-identity.json and scripts/local-dev-config.cjs if this port is intentional.`);
    process.exit(2);
  }
  return parsed;
}

const PORT = parseRequiredPort();
const API_UPSTREAM = cliValue('--api-upstream') || process.env.API_UPSTREAM || '';
const FIXTURE_MODE = process.argv.includes('--fixture') || process.env.FIXTURE_MODE === '1';
const HTML_PATH = path.resolve(__dirname, '../clinical-drug-guide.html');
const STATIC_DIR = path.resolve(__dirname, '../static');
const SNAPSHOT_PATH = path.resolve(__dirname, '../../../scripts/src/drugs-snapshot.json');

const MIME_TYPES = {
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.html': 'text/html; charset=utf-8',
};

let fixtureDrugs = null;
const socketsWithErrorHandler = new WeakSet();

if (!FIXTURE_MODE && !API_UPSTREAM) {
  console.error(
    '[serve-drug-guide] Refusing to proxy to an implicit localhost API. Set FIXTURE_MODE=1 or provide API_UPSTREAM explicitly.',
  );
  process.exit(2);
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(payload));
}

function plainSourceText(value) {
  return String(value || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/!!(.*?)!!/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function sourceRowPlainText(row) {
  const key = plainSourceText(row?.key || '');
  const val = plainSourceText(row?.val || '');
  return key && val ? `${key}: ${val}` : key || val;
}

function sourceReviewFromDrug(drug) {
  const sourceSection = (drug.sections || []).find((section) =>
    section?.type === 'src' || /\bsource/i.test(String(section?.title || ''))
  );
  const rows = sourceSection?.rows || [];
  const fallback = {
    state: 'missing',
    confidence: 'unknown',
    checkedAt: null,
    checkedAtText: 'Review date not provided',
    label: 'Source and review date required before clinical use',
    detail: 'No source review row was found for this medicine.',
  };
  if (!rows.length) return fallback;

  const sourceRow = rows.find((row) =>
    /source\s*(review|check)|review/i.test(String(row?.key || '')) ||
    /source[- ]?backed|source\s+check|checked|source\s+review|source\s+gap|pending/i.test(String(row?.val || ''))
  ) || rows[0];
  const sourceText = sourceRowPlainText(sourceRow);
  if (!sourceText) return fallback;
  const dateMatch = sourceText.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const checkedAt = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : null;
  const checkedAtText = dateMatch ? `Checked ${dateMatch[3]}/${dateMatch[2]}/${dateMatch[1]}` : 'Review date not provided';
  const caveat = /\b(pending|source\s+gap|source-gap|not\s+supported|do\s+not\s+rely|separately\s+source-reviewed|off-label)\b/i.test(sourceText);
  const reviewed = /\b(source[- ]?backed|source\s+check|checked|review)\b/i.test(sourceText);
  const state = caveat ? 'caution' : reviewed ? 'reviewed' : 'unknown';
  return {
    state,
    confidence: state === 'reviewed' ? 'high' : state === 'caution' ? 'caution' : 'unknown',
    checkedAt,
    checkedAtText,
    label: state === 'reviewed' ? 'Source-reviewed entry' : state === 'caution' ? 'Source review caveat' : 'Source status requires review',
    detail: 'See Sources section for the full source row.',
  };
}

function loadFixtureDrugs() {
  if (fixtureDrugs) return fixtureDrugs;
  const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(`No fixture drug data found at ${SNAPSHOT_PATH}`);
  }
  fixtureDrugs = parsed.map((drug) => ({
    ...drug,
    sourceReview: sourceReviewFromDrug(drug),
    indications: Array.isArray(drug.indications) && drug.indications.length > 0
      ? drug.indications
      : (drug.sections || [])
          .filter((section) => section?.type === 'ind')
          .flatMap((section) => section.rows || [])
          .map((row) => [row.key, row.val].filter(Boolean).join(' — ').trim())
          .filter(Boolean),
  }));
  return fixtureDrugs;
}

function buildFixtureCategories() {
  const groups = new Map();
  for (const drug of loadFixtureDrugs()) {
    const category = drug.category || 'Uncategorised';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(drug);
  }
  return Array.from(groups.entries()).map(([category, drugs]) => ({ category, drugs }));
}

function serveFixtureApi(urlPath, res) {
  try {
    if (urlPath === '/api/healthz') {
      sendJson(res, 200, {
        status: 'ok',
        source: 'fixture',
        projectId: PROJECT_ID,
        appTitle: APP_TITLE,
        packageName: LOCAL_DEV_CONFIG.packageName,
        port: PORT,
      });
      return true;
    }
    if (urlPath === '/api/drugs/categories') {
      sendJson(res, 200, buildFixtureCategories());
      return true;
    }
    if (urlPath === '/api/drugs') {
      sendJson(res, 200, loadFixtureDrugs());
      return true;
    }
    if (urlPath.startsWith('/api/drugs/')) {
      const idOrSlug = decodeURIComponent(urlPath.replace('/api/drugs/', ''));
      const drug = loadFixtureDrugs().find((item) =>
        item.slug === idOrSlug || String(item.id ?? '') === idOrSlug || item.name === idOrSlug
      );
      if (!drug) {
        sendJson(res, 404, { error: 'Drug not found in fixture data' });
        return true;
      }
      sendJson(res, 200, drug);
      return true;
    }
    if (urlPath === '/api/converter-quickref') {
      if (!res.destroyed) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>Converter quick reference</title>
  <style>
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172033; background: #eef4fb; }
    main { box-sizing: border-box; width: min(72rem, calc(100% - 2rem)); margin: 2rem auto; padding: 1.25rem; border: 1px solid #cbd8e6; border-radius: 16px; background: #fff; }
    a { color: #075985; }
    code { padding: 0.1rem 0.25rem; border-radius: 6px; background: #f1f5f9; }
  </style>
</head>
<body>
  <main>
    <a href="/api/">Back to guide</a>
    <h1>Converter quick reference</h1>
    <p>Fixture quick reference for converter review workflows.</p>
    <section aria-labelledby="fixture-converter-shape">
      <h2 id="fixture-converter-shape">Output shape</h2>
      <p>Use the converter output as reviewable draft content before applying it to the Clinical Drug Guide.</p>
      <p><code>category</code>, <code>name</code>, <code>sections</code>, and <code>sources</code> are expected fields.</p>
    </section>
  </main>
</body>
</html>`);
      }
      return true;
    }
    return false;
  } catch (err) {
    sendJson(res, 500, { error: err.message });
    return true;
  }
}

// Keep the process alive if a stream emits EPIPE/ECONNRESET after the
// Playwright browser disconnects mid-response (common with page.goto navigation).
process.on('uncaughtException', (err) => {
  if (err.code === 'EPIPE' || err.code === 'ECONNRESET') return;
  console.error('[serve-drug-guide] uncaughtException (server continues):', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('[serve-drug-guide] unhandledRejection (server continues):', reason);
});

function proxyApiRequest(req, res) {
  if (!API_UPSTREAM) {
    sendJson(res, 502, {
      error: 'API upstream is not configured for proxy mode',
      projectId: PROJECT_ID,
    });
    return;
  }

  const target = new URL(req.url, API_UPSTREAM);
  const options = {
    hostname: target.hostname,
    port: parseInt(target.port || '80', 10),
    path: target.pathname + target.search,
    method: req.method,
    headers: { ...req.headers, host: target.host },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    if (res.destroyed || res.headersSent && res.writableEnded) return;
    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    // Suppress write-after-close errors when the browser navigates away.
    proxyRes.on('error', () => {});
    res.on('error', () => {});
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    if (res.headersSent) return;
    console.error('[proxy error]', err.message);
    if (!res.destroyed) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad gateway: ' + err.message);
    }
  });

  req.on('error', () => {});
  req.pipe(proxyReq, { end: true });
}

function staticAssetVersion(assetName) {
  const assetPath = path.join(STATIC_DIR, assetName);
  return createHash('sha256').update(fs.readFileSync(assetPath)).digest('hex').slice(0, 12);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHtmlShell(rawHtml) {
  let html = rawHtml;
  for (const assetName of ['drug-guide.css', 'drug-guide.js']) {
    const assetUrl = `/api/static/${assetName}`;
    const versionedAssetUrl = `${assetUrl}?v=${staticAssetVersion(assetName)}`;
    html = html.replace(new RegExp(`${escapeRegExp(assetUrl)}(?:\\?v=[^"]*)?`, 'g'), versionedAssetUrl);
  }
  return html;
}

function serveHtml(res) {
  fs.readFile(HTML_PATH, 'utf8', (err, data) => {
    if (err) {
      if (!res.destroyed) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Error loading Clinical Drug Guide'); }
      return;
    }
    if (!res.destroyed) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(renderHtmlShell(data));
    }
  });
}

const server = http.createServer((req, res) => {
  if (previewIdentity(req, res)) return;
  // Suppress socket-level errors from abruptly disconnected Playwright pages.
  if (!socketsWithErrorHandler.has(req.socket)) {
    req.socket.on('error', () => {});
    socketsWithErrorHandler.add(req.socket);
  }
  res.on('error', () => {});

  const urlPath = new URL(req.url, `http://${LOCAL_DEV_CONFIG.host}:${PORT}`).pathname;

  if (urlPath === LOCAL_DEV_CONFIG.identityEndpointPath) {
    sendJson(res, 200, identityPayload({
      source: FIXTURE_MODE ? 'fixture' : 'proxy',
      port: PORT,
    }));
    return;
  }

  if (urlPath.startsWith('/api/static/')) {
    const filename = urlPath.replace('/api/static/', '');
    const filePath = path.join(STATIC_DIR, filename);
    fs.readFile(filePath, (err, data) => {
      if (err) {
        if (!res.destroyed) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
        return;
      }
      const ext = path.extname(filePath);
      if (!res.destroyed) {
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store, max-age=0',
        });
        res.end(data);
      }
    });
    return;
  }

  if (urlPath === '/api' || urlPath === '/api/') {
    serveHtml(res);
    return;
  }

  if (urlPath.startsWith('/api/')) {
    if (FIXTURE_MODE) {
      if (serveFixtureApi(urlPath, res)) return;
      sendJson(res, 404, {
        error: 'Fixture API route not found',
        projectId: PROJECT_ID,
      });
      return;
    }
    proxyApiRequest(req, res);
    return;
  }

  serveHtml(res);
});

server.on('error', (err) => {
  console.error('[serve-drug-guide] server error:', err.message);
});

server.listen(PORT, LOCAL_DEV_CONFIG.host, () => {
  const mode = FIXTURE_MODE ? `fixture data: ${SNAPSHOT_PATH}` : `API upstream: ${API_UPSTREAM}`;
  console.log(`${APP_TITLE} (${PROJECT_ID}) listening on http://${LOCAL_DEV_CONFIG.host}:${PORT} (${mode})`);
});
