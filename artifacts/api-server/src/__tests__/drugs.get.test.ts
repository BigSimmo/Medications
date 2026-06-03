import { describe, it, expect, vi, beforeAll } from "vitest";
import request from "supertest";
import { makeQueryChain } from "./helpers.js";

const sampleDrug = {
  id: 1,
  slug: "lisinopril",
  name: "Lisinopril",
  class: "ACE Inhibitor",
  subclass: "Sub",
  category: "Cardiology",
  accent: "#abc123",
  tag: "ACE",
  schedule: "Schedule 4",
};

const sampleDrug2 = {
  id: 2,
  slug: "metformin",
  name: "Metformin",
  class: "Biguanide",
  subclass: "Sub",
  category: "Endocrinology",
  accent: "#ff0000",
  tag: "MET",
  schedule: "Schedule 4",
};

const sampleStat = {
  id: 10,
  drugId: 1,
  label: "Onset",
  value: "1 hour",
  cls: "",
  flag: "",
  sortOrder: 0,
};

const sampleSectionRow = {
  id: 20,
  drugId: 1,
  sectionTitle: "Dosing",
  sectionType: "table",
  sectionSort: 0,
  rowKey: "Adult",
  rowVal: "10 mg",
  rowTags: [],
  rowPatient: {
    factors: ["renal"],
    action: "dose-adjust",
    severity: "caution",
    match: { egfr: { lt: 45 } },
  },
  rowSort: 0,
};

const sampleSourceReviewRow = {
  id: 21,
  drugId: 1,
  sectionTitle: "Sources",
  sectionType: "src",
  sectionSort: 99,
  rowKey: "Source Review",
  rowVal: "Source Check - Australian PI and PBS records checked 2026-05-10 for this entry.",
  rowTags: [],
  rowPatient: null,
  rowSort: 0,
};

const sampleQuick = {
  id: 30,
  drugId: 1,
  label: "Route",
  value: "Oral",
  sortOrder: 0,
};

const mockDb = {
  select: vi.fn(),
  transaction: vi.fn(),
};

vi.mock("@workspace/db", () => ({ db: mockDb }));

vi.mock("@workspace/db/schema", () => ({
  drugs: "drugs",
  drugStats: "drugStats",
  drugSections: "drugSections",
  drugQuick: "drugQuick",
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col: unknown, _val: unknown) => "eq-condition"),
  asc: vi.fn((_col: unknown) => "asc-order"),
  inArray: vi.fn((_col: unknown, _vals: unknown) => "inarray-condition"),
  and: vi.fn((..._conditions: unknown[]) => "and-condition"),
}));

let app: Awaited<typeof import("../app.js")>["default"];
const APP_IMPORT_TIMEOUT_MS = Number(process.env["API_TEST_APP_IMPORT_TIMEOUT_MS"] ?? 60_000);

beforeAll(async () => {
  process.env["ADMIN_API_KEY"] = "test-secret";
  const mod = await import("../app.js");
  app = mod.default;
}, APP_IMPORT_TIMEOUT_MS);

describe("GET /api/drugs", () => {
  it("returns 200 with an array of drugs", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug, sampleDrug2]));

    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);
    expect(res.body[0].id).toBe(1);
    expect(res.body[0].name).toBe("Lisinopril");
    expect(res.body[1].id).toBe(2);
    expect(res.body[1].name).toBe("Metformin");
  });

  it("sets public cache headers and drug-list surrogate key", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug]));

    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.headers["cache-control"]).toContain("max-age=300");
    expect(res.headers["surrogate-key"]).toBe("drug-list");
    expect(res.headers["cache-tag"]).toBe("drug-list");
  });

  it("sets the Deprecation header signalling the successor endpoint", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([]));

    const res = await request(app).get("/api/drugs");

    expect(res.headers["deprecation"]).toBe("true");
    expect(res.headers["link"]).toContain("/api/drugs/categories");
  });

  it("returns an empty array when no drugs exist", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([]));

    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(0);
  });

  it("adds optional sourceReview metadata from source rows", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([sampleSourceReviewRow]));

    const res = await request(app).get("/api/drugs");

    expect(res.status).toBe(200);
    expect(res.body[0].sourceReview).toMatchObject({
      state: "reviewed",
      confidence: "high",
      checkedAt: "2026-05-10",
      checkedAtText: "Checked 10/05/2026",
      label: "Source-reviewed entry",
    });
  });
});

describe("GET /api/drugs/categories", () => {
  it("returns 200 with drugs grouped by category", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug, sampleDrug2]));

    const res = await request(app).get("/api/drugs/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);

    const cardiology = res.body.find(
      (g: { category: string }) => g.category === "Cardiology",
    );
    expect(cardiology).toBeDefined();
    expect(Array.isArray(cardiology.drugs)).toBe(true);
    expect(cardiology.drugs.length).toBe(1);
    expect(cardiology.drugs[0].name).toBe("Lisinopril");

    const endocrinology = res.body.find(
      (g: { category: string }) => g.category === "Endocrinology",
    );
    expect(endocrinology).toBeDefined();
    expect(endocrinology.drugs.length).toBe(1);
    expect(endocrinology.drugs[0].name).toBe("Metformin");
  });

  it("sets public cache headers and drug-list surrogate key", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug]));

    const res = await request(app).get("/api/drugs/categories");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.headers["cache-control"]).toContain("max-age=300");
    expect(res.headers["surrogate-key"]).toBe("drug-list");
    expect(res.headers["cache-tag"]).toBe("drug-list");
  });

  it("returns a single group when all drugs share a category", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug, { ...sampleDrug2, category: "Cardiology" }]));

    const res = await request(app).get("/api/drugs/categories");

    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].category).toBe("Cardiology");
    expect(res.body[0].drugs.length).toBe(2);
  });

  it("includes sourceReview metadata on category drug summaries", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([sampleSourceReviewRow]));

    const res = await request(app).get("/api/drugs/categories");

    expect(res.status).toBe(200);
    expect(res.body[0].drugs[0].sourceReview).toMatchObject({
      state: "reviewed",
      confidence: "high",
      checkedAtText: "Checked 10/05/2026",
    });
  });
});

describe("GET /api/drugs/:id", () => {
  it("returns 404 when the drug does not exist by numeric id", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([]));

    const res = await request(app).get("/api/drugs/9999");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Drug not found");
  });

  it("returns 404 when the drug does not exist by slug", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([]));

    const res = await request(app).get("/api/drugs/unknown-slug");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Drug not found");
  });

  it("returns 200 with the full drug shape for a known numeric id", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([sampleStat]))
      .mockReturnValueOnce(makeQueryChain([sampleSectionRow, sampleSourceReviewRow]))
      .mockReturnValueOnce(makeQueryChain([sampleQuick]));

    const res = await request(app).get("/api/drugs/1");

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
    expect(res.body.name).toBe("Lisinopril");
    expect(res.body.slug).toBe("lisinopril");
    expect(res.body.category).toBe("Cardiology");
    expect(Array.isArray(res.body.stats)).toBe(true);
    expect(res.body.stats.length).toBe(1);
    expect(res.body.stats[0].label).toBe("Onset");
    expect(Array.isArray(res.body.sections)).toBe(true);
    expect(res.body.sections.length).toBe(2);
    expect(res.body.sections[0].title).toBe("Dosing");
    expect(res.body.sections[0].rows[0].patient.factors).toEqual(["renal"]);
    expect(res.body.sourceReview).toMatchObject({
      state: "reviewed",
      confidence: "high",
      checkedAt: "2026-05-10",
    });
    expect(res.body.quick).not.toBeNull();
    expect(res.body.quick[0].label).toBe("Route");
  });

  it("sets per-drug and drug-list surrogate keys for a known id", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([]))
      .mockReturnValueOnce(makeQueryChain([]))
      .mockReturnValueOnce(makeQueryChain([]));

    const res = await request(app).get("/api/drugs/1");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.headers["cache-control"]).toContain("max-age=300");
    expect(res.headers["surrogate-key"]).toContain("drug-1");
    expect(res.headers["surrogate-key"]).toContain("drug-list");
    expect(res.headers["cache-tag"]).toContain("drug-1");
    expect(res.headers["cache-tag"]).toContain("drug-list");
  });

  it("returns 200 with the full drug shape for a known slug", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([sampleStat]))
      .mockReturnValueOnce(makeQueryChain([sampleSectionRow]))
      .mockReturnValueOnce(makeQueryChain([sampleQuick]));

    const res = await request(app).get("/api/drugs/lisinopril");

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
    expect(res.body.slug).toBe("lisinopril");
  });

  it("returns null for quick when there are no quick entries", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(makeQueryChain([]))
      .mockReturnValueOnce(makeQueryChain([]))
      .mockReturnValueOnce(makeQueryChain([]));

    const res = await request(app).get("/api/drugs/1");

    expect(res.status).toBe(200);
    expect(res.body.quick).toBeNull();
    expect(res.body.stats).toEqual([]);
    expect(res.body.sections).toEqual([]);
  });
});
