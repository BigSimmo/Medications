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

const router: IRouter = Router();
type DrugService = typeof import("../services/drugs.js");

let drugServicePromise: Promise<DrugService> | null = null;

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

async function getDrugService(): Promise<DrugService> {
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

router.use(requireDatabaseBootstrapReady);

router.get("/drugs", asyncRoute(async (req, res) => {
  const { getDrugList } = await getDrugService();
  const index = await getDrugList();
  const apiBasePath = req.baseUrl || "/api";
  setListCacheHeaders(res);
  res.set("Deprecation", "true");
  res.set("Link", `<${apiBasePath}/drugs/categories>; rel="successor-version"`);
  sendValidatedJson(res, getDrugsResponseSchema, index);
}));

router.get("/drugs/categories", asyncRoute(async (_req, res) => {
  const { getDrugCategories } = await getDrugService();
  const index = await getDrugCategories();
  setListCacheHeaders(res);
  sendValidatedJson(res, getDrugCategoriesResponseSchema, index);
}));

router.get(
  "/drugs/:id",
  validateRequest("params", drugIdParamsSchema),
  asyncRoute(async (req, res) => {
    const { id } = req.params as DrugIdParams;
    const { getDrugByIdentifier } = await getDrugService();
    const drug = await getDrugByIdentifier(id);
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
    const { createDrug } = await getDrugService();
    const created = await createDrug(body);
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

    const { updateDrug } = await getDrugService();
    const updated = await updateDrug(drugId, body);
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
    const { deleteDrugById } = await getDrugService();
    const deleted = await deleteDrugById(drugId);
    if (!deleted) {
      sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
      return;
    }

    setDrugCacheHeaders(res, drugId);
    res.status(204).send();
  }),
);

export default router;
