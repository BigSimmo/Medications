/**
 * Rate limiting and request timeout middleware.
 *
 * Rate limiting is a production safeguard scoped to /api and disabled in
 * development so local/browser checks are not throttled.  Hosted deployments
 * can tune window and max values via environment variables without code changes.
 */

import rateLimit from "express-rate-limit";
import type { Express, Request, Response, NextFunction } from "express";
import { isProduction } from "../lib/config.js";

/**
 * Parses the TRUST_PROXY environment variable into the value expected by
 * Express's `trust proxy` setting.
 *
 * Accepts booleans, numeric hop counts, and IP range strings.
 * Falls back to loopback/link-local/unique-local in production and `false`
 * in development so rate-limiting uses the real client IP without accepting
 * spoofed X-Forwarded-For headers.
 */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const trimmed = value?.trim();
  if (!trimmed) return isProduction ? "loopback, linklocal, uniquelocal" : false;

  const normalized = trimmed.toLowerCase();
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  if (["true", "yes", "on"].includes(normalized)) return true;

  const numericValue = Number(trimmed);
  if (Number.isInteger(numericValue) && numericValue >= 0) return numericValue;

  return trimmed;
}

function parsePositiveIntegerEnv(name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}

const rateLimitWindowMs = parsePositiveIntegerEnv("RATE_LIMIT_WINDOW_MS", 60 * 1000, 2_147_483_647);
const rateLimitMax = parsePositiveIntegerEnv("RATE_LIMIT_MAX", 120);

/**
 * Express rate limiter scoped to the /api base path.
 * Disabled in development; tunable via RATE_LIMIT_WINDOW_MS and RATE_LIMIT_MAX.
 */
export const apiRateLimiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => !isProduction,
});

/**
 * 30-second hard request timeout middleware.
 * Mounted after the rate limiter so rate-limited rejections skip the timer.
 */
export const requestTimeout = (_req: Request, res: Response, next: NextFunction): void => {
  const t = setTimeout(() => {
    if (!res.headersSent) {
      res.status(503).json({ error: "Request timeout" });
    }
  }, 30_000);
  res.on("finish", () => clearTimeout(t));
  res.on("close", () => clearTimeout(t));
  next();
};

/**
 * Applies the trust-proxy setting derived from the TRUST_PROXY environment
 * variable to the given Express application.
 */
export function applyTrustProxy(app: Express): void {
  app.set("trust proxy", parseTrustProxy(process.env["TRUST_PROXY"]));
}
