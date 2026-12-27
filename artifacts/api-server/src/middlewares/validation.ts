import type { NextFunction, Request, Response, RequestHandler } from "express";
import { z, type ZodTypeAny } from "zod/v4";

type ValidationSource = "body" | "params" | "query";

function validationFieldErrors(error: z.ZodError): Record<string, string[]> {
  return z.flattenError(error).fieldErrors;
}

export function validateRequest<T extends ZodTypeAny>(
  source: ValidationSource,
  schema: T,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const value = source === "body" ? req.body : source === "params" ? req.params : req.query;
    const parsed = schema.safeParse(value);

    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        fields: validationFieldErrors(parsed.error),
      });
      return;
    }

    if (source === "body") {
      req.body = parsed.data as Request["body"];
    } else if (source === "params") {
      req.params = parsed.data as Request["params"];
    } else {
      req.query = parsed.data as Request["query"];
    }

    next();
  };
}

export function sendValidatedJson<T extends ZodTypeAny>(
  res: Response,
  schema: T,
  payload: unknown,
  statusCode?: number,
): void {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    res.set("Cache-Control", "no-store");
    res.removeHeader("Surrogate-Key");
    res.removeHeader("Cache-Tag");
    res.status(500).json({
      error: "Response validation failed",
      fields: validationFieldErrors(parsed.error),
    });
    return;
  }

  if (statusCode === undefined) {
    res.json(parsed.data);
  } else {
    res.status(statusCode).json(parsed.data);
  }
}

export function sendValidatedError<T extends ZodTypeAny>(
  res: Response,
  schema: T,
  payload: unknown,
  statusCode = 500,
): void {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    res.status(500).json({
      error: "Error response validation failed",
      fields: validationFieldErrors(parsed.error),
    });
    return;
  }
  res.status(statusCode).json(parsed.data);
}
