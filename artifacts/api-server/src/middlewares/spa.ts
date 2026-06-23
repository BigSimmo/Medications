/**
 * Clinical Drug Guide SPA shell middleware.
 *
 * Reads the static HTML shell, injects content-hashed asset URLs for mutable
 * SPA assets, and serves the result. The shell is re-rendered on every request
 * so the version query strings stay fresh after a deploy without a server
 * restart.
 */

import { readFileSync } from "node:fs";
import type { Request, Response } from "express";
import { resolveSpaShellPath, escapeRegExp, staticAssetVersion } from "../lib/static-utils.js";

const VERSIONED_ASSETS = [
  "theme-init.js",
  "drug-guide.css",
  "drug-guide-core.js",
  "drug-guide-provenance.js",
  "drug-guide.js",
];

function renderSpaShell(): string {
  let html = readFileSync(resolveSpaShellPath(), "utf8");
  for (const assetName of VERSIONED_ASSETS) {
    const assetUrl = `/api/static/${assetName}`;
    const versionedAssetUrl = `${assetUrl}?v=${staticAssetVersion(assetName)}`;
    // Anchor the replacement to src="..." or href="..." attribute values only so
    // that occurrences in code blocks or inline text are never touched.
    html = html.replace(
      new RegExp(`((?:src|href)=")${escapeRegExp(assetUrl)}(?:\\?[^"]*)?`, "g"),
      `$1${versionedAssetUrl}`,
    );
  }
  return html;
}

/**
 * Express route handler that serves the SPA HTML shell with no-cache headers
 * so browsers always revalidate for fresh content-hash query strings.
 */
export function sendSpaShell(_req: Request, res: Response): void {
  res.set("Cache-Control", "no-cache");
  res.type("html").send(renderSpaShell());
}
