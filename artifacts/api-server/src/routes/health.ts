import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getDatabaseBootstrapStatus } from "../lib/database-bootstrap.js";
import { logger } from "../lib/logger.js";
import { isAdminApiKeyConfigured } from "../middlewares/auth.js";

const router: IRouter = Router();
const expectedHealthStatus = "ok";

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({
    status: expectedHealthStatus,
    projectId: "medications",
    serviceName: "Clinical Drug Guide API",
  });
  res.json(data);
});

type DependencyStatus = {
  status: "up" | "degraded" | "not-configured";
  message?: string;
};

async function checkDatabaseDependency(): Promise<DependencyStatus> {
  try {
    const dbModule = await import("@workspace/db");
    if (!dbModule.pool || typeof dbModule.pool.query !== "function") {
      return {
        status: "not-configured",
        message: "Database pool is not available in this runtime.",
      };
    }

    // Ready means the catalogue holds medicines and that none of the tables their details are read from
    // is empty. An empty details table means clinicians would see medicines without that content. A single
    // medicine may legitimately lack stats, sections or quick rows, so that alone does not fail readiness.
    const result = await dbModule.pool.query(`
      SELECT 1 WHERE EXISTS (SELECT 1 FROM public.drugs)
        AND EXISTS (SELECT 1 FROM public.drug_stats)
        AND EXISTS (SELECT row_patient FROM public.drug_sections)
        AND EXISTS (SELECT 1 FROM public.drug_quick)
    `);
    if (!result.rows.length) {
      return { status: "degraded", message: "Required catalogue data is missing." };
    }
    return { status: "up" };
  } catch (error) {
    // The response stays generic; the cause goes to the server log only.
    logger.warn({ err: error }, "Readiness database check failed");
    return {
      status: "degraded",
      message: "Database dependency check failed.",
    };
  }
}

function buildDependencySummary(database: DependencyStatus, writeEnabled: boolean) {
  const bootstrap = getDatabaseBootstrapStatus();
  return {
    status: database.status,
    database,
    bootstrap: {
      status: bootstrap.status,
      required: bootstrap.required,
      attempts: bootstrap.attempts,
      maxAttempts: bootstrap.maxAttempts,
      nextRetryAt: bootstrap.nextRetryAt,
      completedAt: bootstrap.completedAt,
      lastError: bootstrap.lastError,
    },
    writeEnabled,
    adminApiKey: writeEnabled ? "configured" : "not-configured",
    // Retain the legacy key for existing readiness consumers.
    source: writeEnabled ? "configured" : "not-configured",
    timestamp: new Date().toISOString(),
  };
}

router.get("/readyz", async (_req, res) => {
  const bootstrap = getDatabaseBootstrapStatus();
  const bootstrapReady = !bootstrap.required || bootstrap.status === "ready";
  const database = bootstrapReady
    ? await checkDatabaseDependency()
    : {
        status: "degraded" as const,
        message: "Database bootstrap is not ready.",
      };
  const payload = {
    status: bootstrapReady && database.status === "up" ? "ready" : "degraded",
    projectId: "medications",
    serviceName: "Clinical Drug Guide API",
    checks: buildDependencySummary(database, isAdminApiKeyConfigured()),
  };

  if (bootstrapReady && database.status === "up") {
    res.status(200).json(payload);
    return;
  }

  res.status(503).json({
    ...payload,
    status: "degraded",
    checks: {
      ...payload.checks,
      reason: bootstrapReady
        ? "Database dependency is not healthy"
        : "Database bootstrap is not ready",
    },
  });
});

router.get("/livez", (_req, res) => {
  res.json({
    status: "alive",
    projectId: "medications",
    serviceName: "Clinical Drug Guide API",
    timestamp: new Date().toISOString(),
  });
});

export default router;
