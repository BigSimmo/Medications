import { describe, expect, it } from "vitest";
import { getAllowedOrigins, isCorsOriginAllowed, splitEnvList } from "../cors-config";

describe("CORS origin configuration", () => {
  it("parses comma-separated environment lists defensively", () => {
    expect(splitEnvList(" https://one.example, ,https://two.example ")).toEqual([
      "https://one.example",
      "https://two.example",
    ]);
  });

  it("allows explicit hosted origins from ALLOWED_ORIGINS", () => {
    const allowedOrigins = getAllowedOrigins({
      NODE_ENV: "production",
      ALLOWED_ORIGINS: "https://api-server.up.railway.app, https://guide.example.com",
    });

    expect(isCorsOriginAllowed("https://api-server.up.railway.app", allowedOrigins)).toBe(true);
  });

  it("keeps Replit domain origin support", () => {
    const allowedOrigins = getAllowedOrigins({
      NODE_ENV: "production",
      REPLIT_DOMAINS: "clinical-guide.example.replit.app",
    });

    expect(isCorsOriginAllowed("https://clinical-guide.example.replit.app", allowedOrigins)).toBe(true);
  });

  it("rejects unknown production origins", () => {
    const allowedOrigins = getAllowedOrigins({
      NODE_ENV: "production",
      ALLOWED_ORIGINS: "https://guide.example.com",
    });

    expect(isCorsOriginAllowed("https://unknown.example.com", allowedOrigins)).toBe(false);
  });

  it("uses the guarded local app port instead of common frontend defaults", () => {
    const allowedOrigins = getAllowedOrigins({
      NODE_ENV: "development",
    });

    expect(isCorsOriginAllowed("http://127.0.0.1:8081", allowedOrigins)).toBe(true);
    expect(isCorsOriginAllowed("http://localhost:5173", allowedOrigins)).toBe(false);
  });

  it("allows missing origin requests for same-origin and non-browser clients", () => {
    expect(isCorsOriginAllowed(undefined, new Set())).toBe(true);
  });
});
