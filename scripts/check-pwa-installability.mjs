import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_BASE_URL = "http://127.0.0.1:8081/";
const REQUIRED_ICON_TARGETS = [
  { width: "192", height: "192", type: "image/png", srcMustContain: "app-icon-192" },
  { width: "512", height: "512", type: "image/png", srcMustContain: "app-icon-512" },
];

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    baseUrl: process.env.PWA_BASE_URL || DEFAULT_BASE_URL,
    manifestPath: "/api/static/manifest.webmanifest",
    checkPageLinks: true,
    checkFileFallback: false,
    manifestPathFilesystem: process.env.PWA_MANIFEST_PATH || "artifacts/api-server/static/manifest.webmanifest",
    timeoutMs: Number(process.env.PWA_CHECK_TIMEOUT_MS ?? 8000),
  };

  for (const arg of args) {
    if (arg.startsWith("--base=")) options.baseUrl = arg.slice("--base=".length);
    if (arg.startsWith("--manifest=")) options.manifestPath = arg.slice("--manifest=".length);
    if (arg === "--offline") {
      options.checkFileFallback = true;
      options.checkPageLinks = false;
    }
    if (arg === "--skip-page-links") options.checkPageLinks = false;
    if (arg.startsWith("--timeout=")) options.timeoutMs = Number(arg.slice("--timeout=".length));
  }

  return options;
}

function normalizeBaseUrl(input) {
  const base = new URL(input.endsWith("/") ? input : `${input}/`);
  if (!["http:", "https:"].includes(base.protocol)) {
    throw new Error(`Invalid base URL protocol: ${base.protocol}`);
  }
  return base;
}

async function withTimeout(promise, timeoutMs, context) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await promise(controller.signal);
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`${context} timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUrl(url, signal, method = "GET") {
  const response = await fetch(url, { method, redirect: "follow", signal });
  if (!response.ok) {
    throw new Error(`Request failed (${response.status} ${response.statusText}) for ${url}`);
  }
  return response;
}

function parseSizeTokens(sizeString) {
  if (!sizeString) return [];
  return sizeString
    .split(/\s+/g)
    .map((value) => value.toLowerCase())
    .filter(Boolean);
}

function iconSpecMatches(icon, target) {
  if (icon.type && icon.type.toLowerCase() !== target.type) return false;
  const src = (icon.src || "").toLowerCase();
  if (!src.includes(target.srcMustContain)) return false;

  const hasExactSize = parseSizeTokens(icon.sizes).some((size) => size.includes(`${target.width}x${target.height}`));
  if (!hasExactSize) return false;

  return true;
}

function collectFailuresFromManifest(manifest, base, options) {
  const issues = [];
  const requiredStringFields = ["name", "short_name", "start_url", "scope", "display", "theme_color", "background_color"];
  for (const field of requiredStringFields) {
    if (typeof manifest[field] !== "string" || manifest[field].trim().length === 0) {
      issues.push(`Manifest field missing or invalid: ${field}`);
    }
  }

  if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
    issues.push("Manifest field `icons` is missing or empty.");
  }

  const missingTargets = [];
  for (const target of REQUIRED_ICON_TARGETS) {
    const matchesTarget = Array.isArray(manifest.icons) && manifest.icons.some((icon) => iconSpecMatches(icon, target));
    if (!matchesTarget) {
      missingTargets.push(`${target.width}x${target.height} PNG icon (${target.srcMustContain})`);
    }
  }
  if (missingTargets.length > 0) {
    issues.push(`Manifest is missing required icon entries: ${missingTargets.join(", ")}`);
  }

  return issues;
}

function resolveManifestIconPath(manifestDir, iconSrc) {
  if (!iconSrc) return null;
  if (/^https?:\/\//i.test(iconSrc)) {
    return null;
  }
  const normalized = String(iconSrc).replace(/^\/+/, "");
  if (normalized.startsWith("api/static/")) {
    return path.resolve(manifestDir, normalized.replace(/^api\/static\//, ""));
  }
  return path.resolve(manifestDir, normalized.replace(/^api\/static\//, ""));
}

async function checkPageLinks(base, options, report) {
  const indexRes = await withTimeout(
    (signal) => fetchUrl(new URL("/", base), signal),
    options.timeoutMs,
    "Application root request",
  );
  const html = await indexRes.text();

  const manifestMatch = html.match(/<link\s+[^>]*rel=["']manifest["'][^>]*href=["']([^"']+)["'][^>]*>/i);
  if (!manifestMatch) {
    report.push("Page does not expose a manifest link in <head>.");
  } else {
    const manifestHref = manifestMatch[1];
    const manifestResolved = new URL(manifestHref, base);
    if (manifestResolved.pathname !== new URL(options.manifestPath, base).pathname) {
      report.push(`Manifest href points to unexpected route: ${manifestResolved.pathname} (expected ${new URL(options.manifestPath, base).pathname})`);
    }
  }

  const appleIconMatch = html.match(/<link\s+[^>]*rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)["'][^>]*>/i);
  if (!appleIconMatch) {
    report.push("Page does not expose an apple-touch-icon link.");
  }
}

async function checkUrls(urls, options, report) {
  for (const [label, url] of urls) {
    try {
      const response = await withTimeout((signal) => fetchUrl(url, signal, "GET"), options.timeoutMs, `${label} request`);
      if (!response.ok) {
        report.push(`${label} returned ${response.status} ${response.statusText} (${url})`);
        continue;
      }
      const length = response.headers.get("content-length");
      if (length && Number.parseInt(length, 10) === 0) {
        report.push(`${label} has empty body (${url})`);
      }
    } catch (error) {
      report.push(`${label} unreachable: ${error.message}`);
    }
  }
}

async function checkManifestFromServer(base, options, report) {
  const manifestUrl = new URL(options.manifestPath, base);
  const manifestResponse = await withTimeout(
    (signal) => fetchUrl(manifestUrl, signal),
    options.timeoutMs,
    "Manifest request",
  );
  const manifestText = await manifestResponse.text();
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch (error) {
    throw new Error(`Manifest is not valid JSON at ${manifestUrl}: ${error.message}`);
  }

  const structuralIssues = collectFailuresFromManifest(manifest, base, options);
  report.push(...structuralIssues);

  if (Array.isArray(manifest.icons)) {
    const urlChecks = manifest.icons.flatMap((icon, index) => {
      const src = icon?.src;
      if (!src) return [];
      const href = new URL(src, manifestUrl).toString();
      return [
        [`manifest icon[${index}] src (${icon.sizes || "no-size"}/${icon.type || "no-type"})`, href],
      ];
    });
    await checkUrls(urlChecks, options, report);
  }

  return manifest;
}

async function checkManifestFromFilesystem(options, report) {
  let manifest;
  try {
    const manifestText = await readFile(options.manifestPathFilesystem, "utf8");
    manifest = JSON.parse(manifestText);
  } catch (error) {
    throw new Error(`Manifest file check failed for ${options.manifestPathFilesystem}: ${error.message}`);
  }
  report.push(...collectFailuresFromManifest(manifest, null, options));

  const manifestDir = path.dirname(path.resolve(options.manifestPathFilesystem));
  if (Array.isArray(manifest.icons)) {
    for (const icon of manifest.icons) {
      const src = icon?.src;
      if (typeof src !== "string") continue;
      const localPath = resolveManifestIconPath(manifestDir, src);
      if (localPath === null) continue;
      if (!existsSync(localPath)) {
        report.push(`Manifest icon file missing on disk: ${src} (expected at ${localPath})`);
      }
    }
  }

  return manifest;
}

async function main() {
  const options = parseArgs();
  const base = normalizeBaseUrl(options.baseUrl);

  const report = [];

  if (options.checkPageLinks) {
    await checkPageLinks(base, options, report);
  }

  let manifest;
  if (options.checkFileFallback && !options.checkPageLinks) {
    manifest = await checkManifestFromFilesystem(options, report);
  } else {
    try {
      manifest = await checkManifestFromServer(base, options, report);
    } catch (error) {
      const serverError = `Manifest not available from app server at ${options.baseUrl}: ${error.message}`;
      if (options.checkFileFallback) {
        manifest = await checkManifestFromFilesystem(options, report);
      } else {
        throw new Error(serverError);
      }
    }
  }

  const iconChecks = [];
  if (manifest && Array.isArray(manifest.icons) && options.checkPageLinks) {
    for (const icon of manifest.icons) {
      if (typeof icon?.src === "string" && icon.src) {
        iconChecks.push([`manifest icon (${icon.sizes || "no-size"})`, new URL(icon.src, new URL(options.manifestPath, base)).toString()]);
      }
    }
  }
  if (options.checkPageLinks) {
    const pageRes = await withTimeout((signal) => fetchUrl(new URL("/", base), signal), options.timeoutMs, "Application root request");
    const html = await pageRes.text();
    const manifestMatch = html.match(/<link\s+[^>]*rel=["']manifest["'][^>]*href=["']([^"']+)["'][^>]*>/i);
    if (manifestMatch && manifestMatch[1]) {
      iconChecks.push(["manifest link", new URL(manifestMatch[1], base).toString()]);
    }
    const appleIconMatch = html.match(/<link\s+[^>]*rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)["'][^>]*>/i);
    if (appleIconMatch && appleIconMatch[1]) {
      iconChecks.push(["apple-touch-icon", new URL(appleIconMatch[1], base).toString()]);
    }
  }
  await checkUrls(iconChecks, options, report);

  if (report.length > 0) {
    console.error("[pwa-check] FAIL:");
    for (const item of report) {
      console.error(`[pwa-check] - ${item}`);
    }
    process.exit(1);
  }

  console.log("[pwa-check] PASS: manifest and installability metadata/assets are reachable.");
}

main().catch((error) => {
  console.error(`[pwa-check] ERROR: ${error.message}`);
  process.exit(1);
});
