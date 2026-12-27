import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { expect, it } from "vitest";
import { requestMetrics, trackRequestMetrics } from "../middlewares/metrics.js";

it("bounds unmatched paths and keeps counting requests after overflow", () => {
  for (let i = 0; i < 1100; i++) {
    const res = new EventEmitter();
    trackRequestMetrics({ method: "GET", path: "/unmatched/slug-" + i } as Request,
      res as unknown as Response, () => {});
    res.emit("finish");
  }
  const paths = requestMetrics.responses.byPath;
  expect(Object.keys(paths).length).toBeLessThanOrEqual(256);
  expect(Object.values(paths).reduce((a, b) => a + b, 0)).toBe(1100);
  expect(paths["[other]"]).toBeGreaterThan(0);
});
