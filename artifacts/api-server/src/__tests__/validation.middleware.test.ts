import { describe, expect, it, vi } from "vitest";
import type { RequestHandler } from "express";
import { z } from "zod/v4";

import { sendValidatedError, sendValidatedJson, validateRequest } from "../middlewares/validation.js";

describe("validation middleware", () => {
  it("accepts valid request payloads and writes parsed values to req", () => {
    const req = { body: { name: "Lisinopril" }, params: {}, query: {} };
    const res = {
      status: vi.fn(),
      json: vi.fn(),
    };
    const next = vi.fn();

    const middleware: RequestHandler = validateRequest("body", z.object({ name: z.string().min(1) }));
    middleware(req as Parameters<RequestHandler>[0], res as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.body).toEqual({ name: "Lisinopril" });
  });

  it("returns field-level errors when request payload validation fails", () => {
    const req = { body: { name: 123 }, params: {}, query: {} };
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const res = { status, json };
    const next = vi.fn();

    const middleware: RequestHandler = validateRequest("body", z.object({ name: z.string().min(1) }));
    middleware(req as Parameters<RequestHandler>[0], res as never, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      error: "Validation failed",
      fields: expect.objectContaining({ name: expect.any(Array) }),
    }));
  });

  it("formats response payloads only after successful validation", () => {
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const res = { status, json };

    sendValidatedJson(res as never, z.object({ ok: z.boolean() }), { ok: true }, 201);

    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith({ ok: true });
  });

  it("rejects invalid response payloads with 500 and schema fields", () => {
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const res = { status, json, set: vi.fn(), removeHeader: vi.fn() };

    sendValidatedJson(res as never, z.object({ ok: z.boolean() }), { ok: 123 }, 200);
    expect(res.set).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.removeHeader).toHaveBeenCalledWith("Cache-Tag");
    expect(res.removeHeader).toHaveBeenCalledWith("Surrogate-Key");

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      error: "Response validation failed",
      fields: expect.objectContaining({ ok: expect.any(Array) }),
    }));
  });

  it("validates and sends error payloads using explicit status codes", () => {
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const res = { status, json };

    sendValidatedError(
      res as never,
      z.object({ error: z.string() }),
      { error: "Not found" },
      404,
    );

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({ error: "Not found" });
  });

  it("falls back to 500 when an error payload does not match the schema", () => {
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const res = { status, json };

    sendValidatedError(
      res as never,
      z.object({ error: z.number() }),
      {},
      400,
    );

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      error: "Error response validation failed",
      fields: expect.objectContaining({ error: expect.any(Array) }),
    }));
  });
});
