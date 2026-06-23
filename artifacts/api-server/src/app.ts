/**
 * Express application factory.
 *
 * createApp() assembles the Express app from focused middleware modules.
 * The default export is a ready-to-use instance created by calling createApp()
 * so existing test imports (mod.default) continue to work without changes.
 */

import express, {
  type ErrorRequestHandler,
  type Express,
  type NextFunction,
  type Request,
} from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import pinoHttp from "pino-http";

import router from "./routes";
import { logger } from "./lib/logger";
import { PROJECT_ID, DISPLAY_NAME, PACKAGE_NAME, APP_ENV } from "./lib/config.js";
import { resolveStaticDir } from "./lib/static-utils.js";
import { getAllowedOrigins, isCorsOriginAllowed } from "./cors-config";
import { requireApiKey } from "./middlewares/auth";
import { trackRequestMetrics, requestMetrics } from "./middlewares/metrics.js";
import { applyTrustProxy, apiRateLimiter, requestTimeout } from "./middlewares/rate-limit.js";
import { sendSpaShell } from "./middlewares/spa.js";

function envEnabled(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return !["0", "false", "no", "off"].includes(value);
}

/**
 * Creates and configures a fresh Express application instance.
 *
 * Extracting setup into a factory makes it straightforward to create isolated
 * app instances in tests and to understand each middleware concern in isolation.
 */
export function createApp(): Express {
  const app: Express = express();

  applyTrustProxy(app);

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
    }),
  );

  // Security headers — CSP allows same-origin assets only.
  // The CSP readiness audit covers the static shell, frontend bundles, and this
  // policy so inline style regressions are caught before loosening is needed.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          // Block Flash and other legacy plugin embeds entirely
          objectSrc: ["'none'"],
          // Prevent <base> tag injection from redirecting relative URLs
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  // Compress responses before they hit the wire
  app.use(compression());

  // CORS settings are a startup-time app configuration. Snapshotting the set here
  // avoids cross-test/process.env races while still allowing tests to reload the
  // module with different environment values.
  // getAllowedOrigins reads process.env["ALLOWED_ORIGINS"] for hosted/custom origins.
  const allowedOrigins = getAllowedOrigins();

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) {
          // No Origin header — non-browser client (curl, server-to-server).
          // Pass through without setting CORS headers.
          cb(null, false);
          return;
        }
        if (isCorsOriginAllowed(origin, allowedOrigins)) {
          cb(null, true);
        } else {
          // Do not throw from the global CORS layer. Mutating browser requests
          // from blocked origins are rejected by csrfGuard below with a stable
          // 403 response instead of surfacing as noisy 500s.
          cb(null, false);
        }
      },
    }),
  );

  app.use(express.json({ limit: "50kb" }));
  app.use(express.urlencoded({ extended: true, limit: "50kb" }));

  app.use(trackRequestMetrics);

  app.get("/__app-identity.json", (_req, res) => {
    res.json({
      projectId: PROJECT_ID,
      packageName: PACKAGE_NAME,
      displayName: DISPLAY_NAME,
      appTitle: DISPLAY_NAME,
      source: "api-server",
    });
  });

  const requireMetricsAccess = (req: Request, res: express.Response, next: NextFunction) => {
    const isProduction = process.env["NODE_ENV"] === "production";
    if (!isProduction || envEnabled("PUBLIC_METRICS", false)) {
      next();
      return;
    }
    requireApiKey(req, res, next);
  };

  app.get("/api/metrics", apiRateLimiter, requestTimeout, requireMetricsAccess, (_req, res) => {
    const requestCountByMethod = Object.entries(requestMetrics.requests.byMethod).map(([method, count]) => ({
      method,
      count,
    }));

    const responsesByStatus = Object.entries(requestMetrics.responses.byStatus).map(([status, count]) => ({
      status,
      count,
    }));

    const responsesByPath = Object.entries(requestMetrics.responses.byPath).map(([path, count]) => ({
      path,
      count,
    }));

    res.set("Cache-Control", "no-store");
    res.json({
      startedAt: requestMetrics.startedAt,
      uptimeMs: Date.now() - Date.parse(requestMetrics.startedAt),
      requests: {
        total: requestMetrics.requests.total,
        active: requestMetrics.requests.active,
        byMethod: requestCountByMethod,
      },
      responses: {
        total: requestMetrics.responses.total,
        byStatus: responsesByStatus,
        byPath: responsesByPath,
        averageDurationMs: requestMetrics.responses.total > 0
          ? Math.round(requestMetrics.responses.totalDurationMs / requestMetrics.responses.total)
          : 0,
        errors: {
          total: requestMetrics.responses.errors.total,
          lastAt: requestMetrics.responses.errors.lastAt,
        },
      },
      lastRequestAt: requestMetrics.lastRequestAt,
      lastResponseAt: requestMetrics.lastResponseAt,
      adminApiKeyConfigured: requestMetrics.adminApiKeyConfigured,
      environment: APP_ENV,
      nodeVersion: process.version,
    });
  });

  // CSRF guard: for mutating requests that carry an Origin header (browser-sent),
  // verify the origin is explicitly allowed. Simple cross-origin form-POST requests
  // bypass CORS preflight but would still reach the API without this check.
  // Non-browser clients (curl, server-to-server) send no Origin header and are
  // unaffected.
  const csrfMutatingMethods = new Set(["POST", "PUT", "DELETE", "PATCH"]);
  const csrfGuard = (req: Request, res: express.Response, next: NextFunction) => {
    if (!csrfMutatingMethods.has(req.method)) {
      next();
      return;
    }
    const origin = req.headers["origin"];
    if (!origin) {
      next();
      return;
    }
    if (!isCorsOriginAllowed(origin, allowedOrigins)) {
      res.set("Cache-Control", "no-store");
      res.status(403).json({ error: "Forbidden: cross-origin request rejected" });
      return;
    }
    next();
  };

  // API v1 — versioned entry point for backwards-compatible evolution.
  // The same router handles both /api and /api/v1; existing /api clients continue
  // to work unchanged while new clients can target /api/v1.
  app.use("/api/v1", apiRateLimiter, requestTimeout, csrfGuard, router);

  app.use("/api", apiRateLimiter, requestTimeout, csrfGuard, router);

  // Serve static assets with long-lived cache headers (ETags handle revalidation)
  app.use(
    "/api/static",
    express.static(resolveStaticDir(), {
      maxAge: "1y",
      immutable: true,
    }),
  );

  // The artifact is mounted at the `/api` base path by the Replit shared proxy
  // (see artifact.toml `paths = ["/api"]`).  Any GET to `/api` or `/api/` should
  // serve the Clinical Drug Guide SPA shell so the user lands on the app rather
  // than a JSON 404.  This MUST come before the JSON 404 fallback below.
  app.get(["/api", "/api/"], sendSpaShell);

  // Return a proper JSON 404 for any other /api path not matched above,
  // rather than falling through and serving the SPA HTML to API consumers.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const apiErrorHandler: ErrorRequestHandler = (err: unknown, req, res, next: NextFunction) => {
    requestMetrics.responses.errors.total += 1;
    requestMetrics.responses.errors.lastAt = new Date().toISOString();

    if (res.headersSent) {
      next(err);
      return;
    }

    logger.error({ err, method: req.method, path: req.path }, "Unhandled API error");

    const errorRecord = err as {
      statusCode?: unknown;
      status?: unknown;
      publicMessage?: unknown;
    };
    const statusCandidate = Number(errorRecord.statusCode ?? errorRecord.status);
    const statusCode = Number.isInteger(statusCandidate) && statusCandidate >= 400 && statusCandidate <= 599
      ? statusCandidate
      : 500;
    // Only expose publicMessage for 4xx client errors where a descriptive message
    // is intentional. For 5xx server errors always return a generic message so
    // that internal details (e.g. SQL errors) are never leaked to clients.
    const publicMessage = statusCode >= 400 && statusCode < 500
      && typeof errorRecord.publicMessage === "string" && errorRecord.publicMessage.trim()
      ? errorRecord.publicMessage
      : statusCode === 500
        ? "Internal server error"
        : "Request failed";

    res.set("Cache-Control", "no-store");
    if (req.headers["accept"]?.toString().includes("html")) {
      res.status(statusCode).send(publicMessage);
    } else {
      res.status(statusCode).json({ error: publicMessage });
    }
  };

  app.use(apiErrorHandler);

  // Serve the Clinical Drug Guide SPA — catch-all for any non-API path.
  // (Reachable in dev via direct localhost; production traffic always arrives
  // through the `/api` base path handled above.)
  app.use(sendSpaShell);

  return app;
}

export default createApp();
