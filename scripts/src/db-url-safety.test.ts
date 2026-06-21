import { describe, expect, it } from "vitest";

import {
  assertDatabaseUrlIsLocalUnlessAllowed,
  databaseHostFromUrl,
  isLocalDatabaseHost,
} from "./db-url-safety";

describe("database URL safety guard", () => {
  it("allows local database hosts without explicit remote approval", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]", "host.docker.internal", "db"]) {
      expect(() =>
        assertDatabaseUrlIsLocalUnlessAllowed(`postgresql://postgres:postgres@${host}:5432/clinical_drug_guide`, false, "refresh"),
      ).not.toThrow();
    }
  });

  it("blocks every non-local database host unless remote writes are explicitly allowed", () => {
    for (const host of ["prod-db.example.com", "10.0.12.8", "mydb.internal", "containers-us-west-99.railway.app"]) {
      expect(() =>
        assertDatabaseUrlIsLocalUnlessAllowed(`postgresql://postgres:postgres@${host}:5432/clinical_drug_guide`, false, "refresh"),
      ).toThrow(/Refusing to refresh non-local database/);
    }
  });

  it("allows non-local hosts only when explicitly approved", () => {
    expect(() =>
      assertDatabaseUrlIsLocalUnlessAllowed(
        "postgresql://postgres:postgres@prod-db.example.com:5432/clinical_drug_guide",
        true,
        "refresh",
      ),
    ).not.toThrow();
  });

  it("parses and classifies hosts consistently", () => {
    expect(databaseHostFromUrl("postgresql://postgres:postgres@LOCALHOST:5432/db")).toBe("localhost");
    expect(isLocalDatabaseHost("LOCALHOST")).toBe(true);
    expect(isLocalDatabaseHost("prod-db.example.com")).toBe(false);
  });

  it("fails closed for missing or malformed connection strings", () => {
    expect(() => databaseHostFromUrl("")).toThrow(/DATABASE_URL must be set/);
    expect(() => databaseHostFromUrl("not a url")).toThrow(/valid connection URL/);
  });
});
