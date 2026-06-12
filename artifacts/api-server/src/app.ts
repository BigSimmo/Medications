import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getAllowedOrigins, isCorsOriginAllowed } from "./cors-config";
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
// style-src retains 'unsafe-inline' because drug-guide.js injects per-drug
// accent colours as inline style attributes via insertAdjacentHTML (CSS custom
// properties on palette buttons, section nav, etc.).  Use
// `npm run security:csp-audit` to inventory remaining inline style work before
// removing it in a later rendering-helper refactor.
// script-src has no unsafe directives, which is the critical protection.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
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

function renderSpaShell(): string {
  let html = readFileSync(resolveSpaShellPath(), "utf8");
  for (const assetName of ["drug-guide.css", "drug-guide.js"]) {
    const assetUrl = `/api/static/${assetName}`;
    const versionedAssetUrl = `${assetUrl}?v=${staticAssetVersion(assetName)}`;
    html = html.replace(new RegExp(`${escapeRegExp(assetUrl)}(?:\\?v=[^"]*)?`, "g"), versionedAssetUrl);
  }
  return html;
}

function sendSpaShell(_req: express.Request, res: express.Response): void {
  res.set("Cache-Control", "no-cache");
  res.type("html").send(renderSpaShell());
}

// CORS settings are a startup-time app configuration. Snapshotting the set here
// avoids cross-test/process.env races while still allowing tests to reload the
// module with different environment values.
// getAllowedOrigins reads process.env["ALLOWED_ORIGINS"] for hosted/custom origins.
const allowedOrigins = getAllowedOrigins();

app.use(
  cors({
    origin(origin, cb) {
      if (isCorsOriginAllowed(origin, allowedOrigins)) {
        cb(null, true);
      } else {
        cb(new Error("Not allowed by CORS"));
      }
    },
  }),
);

app.use(express.json({ limit: "50kb" }));
app.use(express.urlencoded({ extended: true, limit: "50kb" }));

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

app.use("/api", apiRateLimiter, requestTimeout, router);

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

// Serve the Clinical Drug Guide SPA — catch-all for any non-API path.
// (Reachable in dev via direct localhost; production traffic always arrives
// through the `/api` base path handled above.)
app.use(sendSpaShell);

export default app;
