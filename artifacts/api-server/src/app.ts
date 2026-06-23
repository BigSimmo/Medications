import express, {
  type ErrorRequestHandler,
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getAllowedOrigins, isCorsOriginAllowed } from "./cors-config";
import { requireApiKey } from "./middlewares/auth";
import { performance } from "node:perf_hooks";
import path from "path";
import { fileURLToPath } from "url";
import { createHash } from "crypto";
import { existsSync, readFileSync } from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ID = "medications";
const DISPLAY_NAME = "Clinical Drug Guide — WA Health";
const PACKAGE_NAME = "medications";
const isProduction = process.env["NODE_ENV"] === "production";
const APP_ENV = process.env["NODE_ENV"] ?? "development";
const requestMetrics = {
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
// the map stays bounded regardless of how many individual drugs are accessed.
function normalizePath(p: string): string {
  return p
    .replace(/(\/api(?:\/v\d+)?\/drugs\/)(?!categories(?:\/|$))[^/]+(?=\/|$)/g, "$1:id")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

function registerPathHit(req: Request): void {
  incrementCounter(requestMetrics.responses.byPath, `${req.method} ${normalizePath(req.path)}`);
}

const app: Express = express();

function parseTrustProxy(value: string | undefined): boolean | number | string {
  const trimmed = value?.trim();
  if (!trimmed) return isProduction ? "loopback, linklocal, uniquelocal" : false;

  const normalized = trimmed.toLowerCase();
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;

  const numericValue = Number(trimmed);
  if (Number.isInteger(numericValue) && numericValue >= 0) return numericValue;

  return trimmed;
}

// Trust only configured/private reverse proxies so rate limiting can use the
// real client IP without accepting spoofed X-Forwarded-For headers directly.
app.set("trust proxy", parseTrustProxy(process.env["TRUST_PROXY"]));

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

function resolveStaticDir(): string {
  const bundledStaticDir = path.join(__dirname, "static");
  if (existsSync(bundledStaticDir)) return bundledStaticDir;
  return path.join(__dirname, "..", "static");
}

function resolveSpaShellPath(): string {
  return path.join(__dirname, "..", "clinical-drug-guide.html");
}

function staticAssetVersion(assetName: string): string {
  const assetPath = path.join(resolveStaticDir(), assetName);
  return createHash("sha256").update(readFileSync(assetPath)).digest("hex").slice(0, 12);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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

// Precompute the SPA shell once at startup. Static assets don't change
// without a server restart, so per-request hashing and file reads are
// unnecessary overhead.
const cachedSpaShell: string = renderSpaShell();

function sendSpaShell(_req: express.Request, res: express.Response): void {
  res.set("Cache-Control", "no-cache");
  res.type("html").send(cachedSpaShell);
}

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

app.use((req: Request, _res: Response, next: NextFunction) => {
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
});

app.get("/__app-identity.json", (_req, res) => {
  res.json({
    projectId: PROJECT_ID,
    packageName: PACKAGE_NAME,
    displayName: DISPLAY_NAME,
    appTitle: DISPLAY_NAME,
    source: "api-server",
  });
});

function parsePositiveIntegerEnv(name: string, fallback: number): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function envEnabled(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return !["0", "false", "no", "off"].includes(value);
}

// Rate limiting is a production safeguard scoped to /api and disabled in
// development so local/browser checks are not throttled. Hosted deployments can
// tune these values without changing code.
const rateLimitWindowMs = parsePositiveIntegerEnv("RATE_LIMIT_WINDOW_MS", 60 * 1000);
const rateLimitMax = parsePositiveIntegerEnv("RATE_LIMIT_MAX", 120);
const apiRateLimiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => !isProduction,
});

// 30-second request timeout — mounted after the rate limiter so rate-limited
// rejections are fast-path and don't consume a timeout slot.
// Uses res 'finish'/'close' events to cancel the timer on normal completion.
const requestTimeout = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
  const t = setTimeout(() => {
    if (!res.headersSent) {
      res.status(503).json({ error: "Request timeout" });
    }
  }, 30_000);
  res.on("finish", () => clearTimeout(t));
  res.on("close", () => clearTimeout(t));
  next();
};

const requireMetricsAccess: RequestHandler = (req, res, next) => {
  if (!isProduction || envEnabled("PUBLIC_METRICS", false)) {
    next();
    return;
  }

  requireApiKey(req, res, next);
};

// CSRF guard: for mutating requests that carry an Origin header (browser-sent),
// verify the origin is explicitly allowed. Simple cross-origin form-POST requests
// bypass CORS preflight but would still reach the API without this check.
// Non-browser clients (curl, server-to-server) send no Origin header and are
// unaffected.
const CSRF_MUTATING_METHODS = new Set(["POST", "PUT", "DELETE", "PATCH"]);
const csrfGuard: RequestHandler = (req, res, next) => {
  if (!CSRF_MUTATING_METHODS.has(req.method)) {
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

export default app;
