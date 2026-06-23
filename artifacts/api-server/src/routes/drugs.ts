import {
  Router,
  type IRouter,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";

import { getDatabaseBootstrapStatus, isDatabaseBootstrapReadyForRequests } from "../lib/database-bootstrap.js";
import { requireApiKey } from "../middlewares/auth";
import { sendValidatedError, sendValidatedJson, validateRequest } from "../middlewares/validation";
import {
  apiErrorResponseSchema,
  drugCreateSchema,
  drugIdParamsSchema,
  drugUpdateSchema,
  drugWriteResultSchema,
  getDrugCategoriesResponseSchema,
  getDrugResponseSchema,
  getDrugsResponseSchema,
  numericDrugIdParamsSchema,
  type DrugCreateRequest,
  type DrugIdParams,
  type DrugNumericIdParams,
  type DrugUpdateRequest,
} from "../contracts/drugs.js";
type DrugServiceModule = typeof import("../services/drugs.js");

/**
 * The drug service interface. Explicit type allows tests to inject a mock
 * service via createDrugsRouter(mockService) without touching @workspace/db.
 */
export type DrugService = Pick<
  DrugServiceModule,
  | "getDrugList"
  | "getDrugCategories"
  | "getDrugByIdentifier"
  | "createDrug"
  | "updateDrug"
  | "deleteDrugById"
>;

const defaultDrugService: DrugService = {
  async getDrugList() {
    return (await getDrugService()).getDrugList();
  },
  async getDrugCategories() {
    return (await getDrugService()).getDrugCategories();
  },
  async getDrugByIdentifier(identifier) {
    return (await getDrugService()).getDrugByIdentifier(identifier);
  },
  async createDrug(payload) {
    return (await getDrugService()).createDrug(payload);
  },
  async updateDrug(id, payload) {
    return (await getDrugService()).updateDrug(id, payload);
  },
  async deleteDrugById(id) {
    return (await getDrugService()).deleteDrugById(id);
  },
};

let drugServicePromise: Promise<DrugServiceModule> | null = null;

function serviceUnavailableError(error: unknown): Error & {
  statusCode: number;
  publicMessage: string;
} {
  const unavailable = new Error("Drug database service is unavailable.");
  unavailable.cause = error;
  return Object.assign(unavailable, {
    statusCode: 503,
    publicMessage: "Drug database service is unavailable",
  });
}

async function getDrugService(): Promise<DrugServiceModule> {
  try {
    drugServicePromise ??= import("../services/drugs.js");
    return await drugServicePromise;
  } catch (error) {
    drugServicePromise = null;
    throw serviceUnavailableError(error);
  }
}

function setListCacheHeaders(res: Response): void {
  res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
  res.set("Surrogate-Key", "drug-list");
  res.set("Cache-Tag", "drug-list");
}

function setDrugCacheHeaders(res: Response, drugId: number): void {
  const surrogateKey = `drug-${drugId} drug-list`;
  res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
  res.set("Surrogate-Key", surrogateKey);
  res.set("Cache-Tag", surrogateKey);
  res.set("Surrogate-Control", "no-store");
}

const rejectMalformedNumericPrefixId: RequestHandler = (req, res, next) => {
  const { id } = req.params as DrugIdParams;
  if (/^\d+\D/.test(id)) {
    sendValidatedError(res, apiErrorResponseSchema, { error: "Drug id must be a numeric value" }, 400);
    return;
  }
  next();
};

function asyncRoute(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    void Promise.resolve(handler(req, res)).catch(next);
  };
}

const requireDatabaseBootstrapReady: RequestHandler = (_req, res, next) => {
  if (isDatabaseBootstrapReadyForRequests()) {
    next();
    return;
  }

  const bootstrapStatus = getDatabaseBootstrapStatus();
  sendValidatedError(
    res,
    apiErrorResponseSchema,
    {
      error: bootstrapStatus.status === "failed"
        ? "Drug database service is unavailable"
        : "Drug database service is starting",
    },
    503,
  );
};

/**
 * Creates the drugs router with an injected DrugService.
 *
 * Tests can pass a mock service to verify route behaviour independently of
 * the database layer.  Production code uses the default (real) implementation.
 */
export function createDrugsRouter(service: DrugService = defaultDrugService): IRouter {
  const router: IRouter = Router();

  router.use(requireDatabaseBootstrapReady);

  router.get("/drugs", asyncRoute(async (req, res) => {
    const index = await service.getDrugList();
    const apiBasePath = req.baseUrl || "/api";
    setListCacheHeaders(res);
    res.set("Deprecation", "true");
    res.set("Link", `<${apiBasePath}/drugs/categories>; rel="successor-version"`);
    sendValidatedJson(res, getDrugsResponseSchema, index);
  }));

  router.get("/drugs/categories", asyncRoute(async (_req, res) => {
    const index = await service.getDrugCategories();
    setListCacheHeaders(res);
    sendValidatedJson(res, getDrugCategoriesResponseSchema, index);
  }));

  router.get(
    "/drugs/:id",
    validateRequest("params", drugIdParamsSchema),
    asyncRoute(async (req, res) => {
      const { id } = req.params as DrugIdParams;
      const drug = await service.getDrugByIdentifier(id);
      if (!drug) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drug.id);
      sendValidatedJson(res, getDrugResponseSchema, drug);
    }),
  );

  router.post(
    "/drugs",
    requireApiKey,
    validateRequest("body", drugCreateSchema),
    asyncRoute(async (req, res) => {
      const body = req.body as DrugCreateRequest;
      const created = await service.createDrug(body);
      res.set("Cache-Tag", `drug-${created.id}`);
      sendValidatedJson(res, drugWriteResultSchema, created, 201);
    }),
  );

  router.put(
    "/drugs/:id",
    requireApiKey,
    validateRequest("params", drugIdParamsSchema),
    rejectMalformedNumericPrefixId,
    validateRequest("params", numericDrugIdParamsSchema),
    validateRequest("body", drugUpdateSchema),
    asyncRoute(async (req, res) => {
      const { id } = req.params as DrugNumericIdParams;
      const drugId = Number.parseInt(id, 10);
      const body = req.body as DrugUpdateRequest;

      const updated = await service.updateDrug(drugId, body);
      if (!updated) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drugId);
      sendValidatedJson(res, drugWriteResultSchema, updated);
    }),
  );

  router.delete(
    "/drugs/:id",
    requireApiKey,
    validateRequest("params", drugIdParamsSchema),
    rejectMalformedNumericPrefixId,
    validateRequest("params", numericDrugIdParamsSchema),
    asyncRoute(async (req, res) => {
      const { id } = req.params as DrugNumericIdParams;
      const drugId = Number.parseInt(id, 10);
      const deleted = await service.deleteDrugById(drugId);
      if (!deleted) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drugId);
      res.status(204).send();
    }),
  );

  return router;
}

export default createDrugsRouter();
