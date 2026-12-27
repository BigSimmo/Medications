import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getDatabaseBootstrapStatus } from "../lib/database-bootstrap.js";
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

    // Ready means the catalogue has medicines and every table (and the row_patient column) it is read
    // from exists. Stats, sections and quick rows are optional per medicine, so their tables may be empty:
    // "WHERE false" still makes the query fail when a table or column is missing, without needing a row.
    const result = await dbModule.pool.query(`
      SELECT 1 WHERE EXISTS (SELECT 1 FROM public.drugs)
        AND NOT EXISTS (SELECT 1 FROM public.drug_stats WHERE false)
        AND NOT EXISTS (SELECT row_patient FROM public.drug_sections WHERE false)
        AND NOT EXISTS (SELECT 1 FROM public.drug_quick WHERE false)
    `);
    if (!result.rows.length) {
      return { status: "degraded", message: "Required catalogue data is missing." };
    }
    return { status: "up" };
  } catch {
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
    source: isAdminApiKeyConfigured() ? "configured" : "not-configured",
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
      ...buildDependencySummary(database, isAdminApiKeyConfigured()),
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
