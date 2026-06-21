import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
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

    await dbModule.pool.query("SELECT 1");
    return { status: "up" };
  } catch (error) {
    return {
      status: "degraded",
      message: error instanceof Error ? error.message : "Database dependency check failed.",
    };
  }
}

function buildDependencySummary(database: DependencyStatus, writeEnabled: boolean) {
  return {
    status: database.status,
    database,
    writeEnabled,
    source: isAdminApiKeyConfigured() ? "configured" : "not-configured",
    timestamp: new Date().toISOString(),
  };
}

router.get("/readyz", async (_req, res) => {
  const database = await checkDatabaseDependency();
  const payload = {
    status: database.status === "up" ? "ready" : "degraded",
    projectId: "medications",
    serviceName: "Clinical Drug Guide API",
    checks: buildDependencySummary(database, isAdminApiKeyConfigured()),
  };

  if (database.status === "up") {
    res.status(200).json(payload);
    return;
  }

  res.status(503).json({
    ...payload,
    status: "degraded",
    checks: {
      ...buildDependencySummary(database, isAdminApiKeyConfigured()),
      reason: "Database dependency is not healthy",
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
