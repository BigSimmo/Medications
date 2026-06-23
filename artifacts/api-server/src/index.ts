import app from "./app";
import { getDatabaseBootstrapStatus, prepareDatabaseForRuntime } from "./lib/database-bootstrap.js";
import { logger } from "./lib/logger";
import { isAdminApiKeyConfigured, getAdminApiKey } from "./middlewares/auth.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

if (!isAdminApiKeyConfigured()) {
  logger.error(
    "ADMIN_API_KEY environment variable is not set; read-only mode is active. All write endpoints require ADMIN_API_KEY to enable writes.",
  );
} else {
  logger.info(
    { adminApiKeyPreview: `...${getAdminApiKey().slice(-4)}` },
    "ADMIN_API_KEY is set; write endpoints are enabled.",
  );
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

void prepareDatabaseForRuntime()
  .then(() => {
    logger.info({ bootstrap: getDatabaseBootstrapStatus() }, "Database runtime preparation complete");
  })
  .catch((err: unknown) => {
    logger.error(
      { err, bootstrap: getDatabaseBootstrapStatus() },
      "Database runtime preparation exhausted retry attempts",
    );
  });

const SHUTDOWN_TIMEOUT_MS = 10_000;

function shutdown(signal: string): void {
  logger.info({ signal }, "Received signal, shutting down gracefully");

  // Force exit after timeout so stuck keep-alive connections can't block indefinitely
  const timer = setTimeout(() => {
    logger.warn("Graceful shutdown timed out — forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  timer.unref();

  server.close(() => {
    import("@workspace/db")
      .then(({ pool }) => pool.end())
      .then(() => {
        logger.info("Graceful shutdown complete");
        process.exit(0);
      })
      .catch((err: unknown) => {
        logger.warn({ err }, "Database pool was unavailable during shutdown");
        process.exit(0);
      });
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
