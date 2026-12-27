import { describe, expect, it, vi } from "vitest";

const options = vi.hoisted(() => vi.fn());
vi.mock("express-rate-limit", () => ({ default: options }));

describe("deployment rate limit configuration", () => {
  it("keeps one proxy hop distinct from a boolean trust setting", async () => {
    const { parseTrustProxy } = await import("../middlewares/rate-limit.js");
    expect(parseTrustProxy(" 1 ")).toBe(1);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("0")).toBe(false);
    expect(parseTrustProxy("2")).toBe(2);
  });

  it.each([["2147483647", 2147483647], ["2147483648", 60000], ["0", 60000], ["30", 30]])(
    "uses a supported window for %s", async (input, expected) => {
      vi.resetModules();
      vi.stubEnv("RATE_LIMIT_WINDOW_MS", input);
      try {
        await import("../middlewares/rate-limit.js");
        expect(options).toHaveBeenLastCalledWith(expect.objectContaining({ windowMs: expected }));
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
