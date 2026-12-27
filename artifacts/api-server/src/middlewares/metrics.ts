/**
 * Request/response metrics middleware.
 *
 * Maintains in-process counters for total requests, active requests, method
 * distribution, response status codes, and path hit counts.  The counters are
 * module-level so they survive across multiple calls to createApp() within the
 * same process, but are reset when the module is reloaded (e.g. vi.resetModules).
 */

import { performance } from "node:perf_hooks";
import type { Request, Response, NextFunction, RequestHandler } from "express";

export const requestMetrics = {
  startedAt: new Date().toISOString(),
  requests: {
    total: 0,
    active: 0,
    byMethod: {} as Record<string, number>,
  },
  responses: {
    total: 0,
    byStatus: {} as Record<string, number>,
    byPath: {} as Record<string, number>,
    errors: {
      total: 0,
      lastAt: null as string | null,
    },
    totalDurationMs: 0,
  },
  lastRequestAt: null as string | null,
  lastResponseAt: null as string | null,
  adminApiKeyConfigured: Boolean(process.env["ADMIN_API_KEY"]?.trim()),
};

function incrementCounter(target: Record<string, number>, key: string): void {
  target[key] = (target[key] ?? 0) + 1;
}

// Normalise dynamic path segments to bound the number of metric keys.
// Numeric segments and drug identifiers (numeric IDs or slugs) become :id so
// counters aggregate requests for individual drugs.
function normalizePath(p: string): string {
  return p
    .replace(/(\/api(?:\/v\d+)?\/drugs\/)(?!categories(?:\/|$))[^/]+(?=\/|$)/g, "$1:id")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

function registerPathHit(req: Request): void {
  // Unknown slugs and unmatched routes can still have unbounded cardinality.
  const paths = requestMetrics.responses.byPath;
  const key = `${req.method} ${normalizePath(req.path)}`;
  const overflow = key.length > 256 || (!Object.hasOwn(paths, key) && Object.keys(paths).length >= 255);
  incrementCounter(paths, overflow ? "[other]" : key);
}

/**
 * Express middleware that tracks per-request counters and timings.
 * Mount this early in the middleware stack so every request is counted.
 */
export const trackRequestMetrics: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  requestMetrics.requests.total += 1;
  requestMetrics.requests.active += 1;
  requestMetrics.requests.byMethod[req.method] = (requestMetrics.requests.byMethod[req.method] ?? 0) + 1;
  requestMetrics.lastRequestAt = new Date().toISOString();
  registerPathHit(req);

  const start = performance.now();
  let completed = false;
  const finalize = () => {
    if (completed) return;
    completed = true;

    requestMetrics.requests.active = Math.max(0, requestMetrics.requests.active - 1);
    requestMetrics.responses.total += 1;
    requestMetrics.responses.totalDurationMs += Math.round(performance.now() - start);
    requestMetrics.lastResponseAt = new Date().toISOString();
    incrementCounter(requestMetrics.responses.byStatus, String(_res.statusCode));
  };

  _res.on("finish", finalize);
  _res.on("close", finalize);
  next();
};
