import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ID = "medications";
const DISPLAY_NAME = "Clinical Drug Guide — WA Health";
const PACKAGE_NAME = "medications";

const app: Express = express();

// Trust the Replit reverse proxy so req.ip and rate-limiting work correctly
app.set("trust proxy", 1);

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

// Security headers — CSP allows Google Fonts CDN + same-origin assets only.
// style-src retains 'unsafe-inline' because drug-guide.js injects per-drug
// accent colours as inline style attributes via insertAdjacentHTML (CSS custom
// properties on palette buttons, section nav, etc.).  Removing it would
// require a significant JS refactor outside the scope of this change.
// script-src has no unsafe directives, which is the critical protection.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:"],
        // same-origin API fetches + Google Fonts preconnect hints
        connectSrc: [
          "'self'",
          "https://fonts.googleapis.com",
          "https://fonts.gstatic.com",
        ],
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

function splitEnvList(value: string | undefined): string[] {
  return (
    value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  );
}

function getAllowedOrigins(): Set<string> {
  return new Set<string>([
    ...splitEnvList(process.env["REPLIT_DOMAINS"]).map((d) => `https://${d}`),
    ...splitEnvList(process.env["ALLOWED_ORIGINS"]),
    ...(process.env["NODE_ENV"] !== "production"
      ? [
          "http://localhost",
          "http://localhost:80",
          "http://localhost:8080",
          "http://localhost:8081",
          "http://127.0.0.1:8080",
          "http://127.0.0.1:8081",
        ]
      : []),
  ]);
}

// CORS settings are a startup-time app configuration. Snapshotting the set here
// avoids cross-test/process.env races while still allowing tests to reload the
// module with different environment values.
const allowedOrigins = getAllowedOrigins();
const isProduction = process.env["NODE_ENV"] === "production";

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.has(origin)) {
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

// Rate limit: 120 requests per minute per IP — scoped to /api only.
// Rate limiting is a production safeguard and is disabled in development so that
// the Playwright test suite (which runs 59+ sequential page loads) is never
// throttled when running locally.
const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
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
  express.static(path.join(__dirname, "..", "static"), {
    maxAge: "1y",
    immutable: true,
  }),
);

// The artifact is mounted at the `/api` base path by the Replit shared proxy
// (see artifact.toml `paths = ["/api"]`).  Any GET to `/api` or `/api/` should
// serve the Clinical Drug Guide SPA shell so the user lands on the app rather
// than a JSON 404.  This MUST come before the JSON 404 fallback below.
app.get(["/api", "/api/"], (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "clinical-drug-guide.html"));
});

// Return a proper JSON 404 for any other /api path not matched above,
// rather than falling through and serving the SPA HTML to API consumers.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Serve the Clinical Drug Guide SPA — catch-all for any non-API path.
// (Reachable in dev via direct localhost; production traffic always arrives
// through the `/api` base path handled above.)
app.use((_req, res) => {
  res.sendFile(path.join(__dirname, "..", "clinical-drug-guide.html"));
});

export default app;
