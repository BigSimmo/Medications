/**
 * Shared static-asset helpers used by app.ts, SPA middleware, and route modules.
 *
 * Path resolution is multi-candidate so the same code works when modules are:
 *   - bundled by esbuild into dist/  (__dirname = dist/)
 *   - run directly via vitest/tsx    (__dirname = src/lib/)
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolves the served static asset directory.
 *
 * Checks candidates in order so the first match wins:
 *   1. dist/static — present when the production bundle has been built
 *   2. api-server/static — present when running from source via vitest/tsx
 */
export function resolveStaticDir(): string {
  const candidates = [
    path.join(__dirname, "static"),              // dist/static (production bundle)
    path.join(__dirname, "..", "static"),        // one level up (intermediate layout)
    path.join(__dirname, "..", "..", "static"),  // src/lib/../../static = api-server/static (source)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  // Return the deepest candidate as the authoritative fallback so callers get
  // a deterministic path even before the build has been produced.
  return candidates[candidates.length - 1]!;
}

/**
 * Resolves the Clinical Drug Guide SPA HTML shell path.
 */
export function resolveSpaShellPath(): string {
  const candidates = [
    path.join(__dirname, "..", "clinical-drug-guide.html"),       // dist/../ (production)
    path.join(__dirname, "..", "..", "clinical-drug-guide.html"), // src/lib/../../ (source)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0]!;
}

/**
 * Escapes all regex special characters in a string so it can be safely
 * embedded into a `new RegExp(...)` call.
 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Computes a short SHA-256 content hash for a static asset so that long-lived
 * cache headers can be safely cache-busted on deploy.
 *
 * Returns the string `"1"` when the asset file cannot be found (e.g. in CI
 * environments where the static directory has not been built yet).
 */
export function staticAssetVersion(assetName: string): string {
  const assetPath = path.join(resolveStaticDir(), assetName);
  if (!existsSync(assetPath)) return "1";
  return createHash("sha256").update(readFileSync(assetPath)).digest("hex").slice(0, 12);
}
