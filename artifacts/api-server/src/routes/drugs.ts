import { Router, type IRouter, type RequestHandler, type Response } from "express";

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
import {
  createDrug,
  deleteDrugById,
  getDrugByIdentifier,
  getDrugCategories,
  getDrugList,
  updateDrug,
} from "../services/drugs.js";

const router: IRouter = Router();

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

router.get("/drugs", async (req, res) => {
  try {
    const index = await getDrugList();
    setListCacheHeaders(res);
    res.set("Deprecation", "true");
    res.set("Link", '</api/drugs/categories>; rel="successor-version"');
    sendValidatedJson(res, getDrugsResponseSchema, index);
  } catch (err) {
    req.log.error(err, "Failed to fetch drug index");
    if (!res.headersSent) {
      sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to fetch drug index" }, 500);
    }
  }
});

router.get("/drugs/categories", async (req, res) => {
  try {
    const index = await getDrugCategories();
    setListCacheHeaders(res);
    sendValidatedJson(res, getDrugCategoriesResponseSchema, index);
  } catch (err) {
    req.log.error(err, "Failed to fetch drug categories");
    if (!res.headersSent) {
      sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to fetch drug categories" }, 500);
    }
  }
});

router.get(
  "/drugs/:id",
  validateRequest("params", drugIdParamsSchema),
  async (req, res) => {
    const { id } = req.params as DrugIdParams;

    try {
      const drug = await getDrugByIdentifier(id);
      if (!drug) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drug.id);
      sendValidatedJson(res, getDrugResponseSchema, drug);
    } catch (err) {
      req.log.error(err, "Failed to fetch drug by id");
      if (!res.headersSent) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to fetch drug" }, 500);
      }
    }
  },
);

router.post(
  "/drugs",
  requireApiKey,
  validateRequest("body", drugCreateSchema),
  async (req, res) => {
    const body = req.body as DrugCreateRequest;

    try {
      const created = await createDrug(body);
      res.set("Cache-Tag", `drug-${created.id}`);
      sendValidatedJson(res, drugWriteResultSchema, created, 201);
    } catch (err) {
      req.log.error(err, "Failed to create drug");
      if (!res.headersSent) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to create drug" }, 500);
      }
    }
  },
);

router.put(
  "/drugs/:id",
  requireApiKey,
  validateRequest("params", drugIdParamsSchema),
  rejectMalformedNumericPrefixId,
  validateRequest("params", numericDrugIdParamsSchema),
  validateRequest("body", drugUpdateSchema),
  async (req, res) => {
    const { id } = req.params as DrugNumericIdParams;
    const drugId = Number.parseInt(id, 10);
    const body = req.body as DrugUpdateRequest;

    try {
      const updated = await updateDrug(drugId, body);
      if (!updated) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drugId);
      sendValidatedJson(res, drugWriteResultSchema, updated);
    } catch (err) {
      req.log.error(err, "Failed to update drug");
      if (!res.headersSent) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to update drug" }, 500);
      }
    }
  },
);

router.delete(
  "/drugs/:id",
  requireApiKey,
  validateRequest("params", drugIdParamsSchema),
  rejectMalformedNumericPrefixId,
  validateRequest("params", numericDrugIdParamsSchema),
  async (req, res) => {
    const { id } = req.params as DrugNumericIdParams;
    const drugId = Number.parseInt(id, 10);

    try {
      const deleted = await deleteDrugById(drugId);
      if (!deleted) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Drug not found" }, 404);
        return;
      }

      setDrugCacheHeaders(res, drugId);
      res.status(204).send();
    } catch (err) {
      req.log.error(err, "Failed to delete drug");
      if (!res.headersSent) {
        sendValidatedError(res, apiErrorResponseSchema, { error: "Failed to delete drug" }, 500);
      }
    }
  },
);

export default router;
