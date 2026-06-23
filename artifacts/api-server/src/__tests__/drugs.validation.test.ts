import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import { makeQueryChain } from "./helpers.js";

const insertedDrug = {
  id: 1,
  slug: "test-drug",
  name: "Test Drug",
  class: "ACE Inhibitor",
  subclass: "Sub",
  category: "Cardiology",
  accent: "#2563eb",
  tag: "ACE",
  schedule: "Schedule 4",
};

const mockTx = {
  insert: vi.fn(() => makeQueryChain([insertedDrug])),
  delete: vi.fn(() => ({ where: () => Promise.resolve() })),
  update: vi.fn(() => ({ set: () => ({ where: () => Promise.resolve() }) })),
  select: vi.fn(() => ({ from: () => ({ where: () => Promise.resolve([{ id: 1 }]) }) })),
};

const mockDb = {
  select: vi.fn(() => ({ from: () => ({ where: () => Promise.resolve([]) }) })),
  transaction: vi.fn((fn: (tx: typeof mockTx) => unknown) => fn(mockTx)),
  delete: vi.fn(),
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

beforeEach(() => {
  vi.clearAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
});

const validDrugBody = {
  name: "Test Drug",
  class: "ACE Inhibitor",
  subclass: "Subclass A",
  category: "Cardiology",
  accent: "#2563eb",
  tag: "ACE",
  schedule: "Schedule 4",
};

describe("POST /api/drugs — auth", () => {
  it("returns 401 when the server admin API key is missing", async () => {
    const previous = process.env["ADMIN_API_KEY"];
    delete process.env["ADMIN_API_KEY"];

    let res: request.Response;
    try {
      res = await request(app)
        .post("/api/drugs")
        .set("Authorization", "Bearer test-secret")
        .send(validDrugBody);
    } finally {
      if (previous === undefined) delete process.env["ADMIN_API_KEY"];
      else process.env["ADMIN_API_KEY"] = previous;
    }

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });

  it("returns 401 when the bearer token is empty", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer ")
      .send(validDrugBody);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });

  it("returns 401 when Authorization header is missing", async () => {
    const res = await request(app).post("/api/drugs").send(validDrugBody);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });

  it("returns 401 when an invalid API key is provided", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer wrong-key")
      .send(validDrugBody);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });
});

describe("POST /api/drugs — validation", () => {
  it("returns 400 with field-level errors when `name` is missing", async () => {
    const { name: _name, ...bodyWithoutName } = validDrugBody;
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer test-secret")
      .send(bodyWithoutName);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields).toBeDefined();
    expect(res.body.fields.name).toBeDefined();
    expect(Array.isArray(res.body.fields.name)).toBe(true);
    expect(res.body.fields.name.length).toBeGreaterThan(0);
  });

  it("returns 400 with colour error when accent is not a hex value", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer test-secret")
      .send({ ...validDrugBody, accent: "red" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields).toBeDefined();
    expect(res.body.fields.accent).toBeDefined();
    const accentErrors: string[] = res.body.fields.accent;
    expect(accentErrors.some((msg) => msg.toLowerCase().includes("hex"))).toBe(true);
  });

  it("returns 400 with palette error when accent is a valid hex but not in the renderer palette", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer test-secret")
      .send({ ...validDrugBody, accent: "#ffffff" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields).toBeDefined();
    expect(res.body.fields.accent).toBeDefined();
    const accentErrors: string[] = res.body.fields.accent;
    expect(accentErrors.some((msg) => msg.toLowerCase().includes("palette"))).toBe(true);
  });

  it("returns 201 with id, slug, and name when the body is fully valid", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer test-secret")
      .send(validDrugBody);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(1);
    expect(res.body.slug).toBe("test-drug");
    expect(res.body.name).toBe("Test Drug");
  });

  it("returns 400 instead of truncating oversized stats or quick rows", async () => {
    const res = await request(app)
      .post("/api/drugs")
      .set("Authorization", "Bearer test-secret")
      .send({
        ...validDrugBody,
        stats: [
          { label: "A", value: "1" },
          { label: "B", value: "2" },
          { label: "C", value: "3" },
          { label: "D", value: "4" },
          { label: "E", value: "5" },
        ],
        quick: Array.from({ length: 12 }, (_, i) => ({ label: `Q${i}`, value: "x" })),
      });

    expect(res.status).toBe(400);
    expect(res.body.fields.stats).toBeDefined();
    expect(res.body.fields.quick).toBeDefined();
  });
});

describe("PUT /api/drugs/:id — validation", () => {
  it("rejects malformed numeric IDs instead of parsing their numeric prefix", async () => {
    const res = await request(app)
      .put("/api/drugs/1abc")
      .set("Authorization", "Bearer test-secret")
      .send({ accent: "#abc123" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Drug id must be a numeric value");
    expect(mockDb.select).not.toHaveBeenCalled();
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  it("returns 400 with field-level errors when accent is not a valid hex colour", async () => {
    const res = await request(app)
      .put("/api/drugs/1")
      .set("Authorization", "Bearer test-secret")
      .send({ accent: "blue" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields).toBeDefined();
    expect(res.body.fields.accent).toBeDefined();
    const accentErrors: string[] = res.body.fields.accent;
    expect(accentErrors.some((msg) => msg.toLowerCase().includes("hex"))).toBe(true);
  });

  it("returns 400 when id is not numeric", async () => {
    const res = await request(app)
      .put("/api/drugs/not-a-number")
      .set("Authorization", "Bearer test-secret")
      .send({ accent: "#123456" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields.id).toBeDefined();
  });
});

describe("DELETE /api/drugs/:id — validation and outcomes", () => {
  it("returns 401 when auth is missing", async () => {
    const previous = process.env["ADMIN_API_KEY"];
    delete process.env["ADMIN_API_KEY"];

    let res: request.Response;
    try {
      res = await request(app).delete("/api/drugs/1");
    } finally {
      if (previous === undefined) delete process.env["ADMIN_API_KEY"];
      else process.env["ADMIN_API_KEY"] = previous;
    }

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });

  it("returns 400 when id is not numeric", async () => {
    const res = await request(app)
      .delete("/api/drugs/not-a-number")
      .set("Authorization", "Bearer test-secret");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.fields.id).toBeDefined();
  });

  it("returns 404 when the drug does not exist", async () => {
    mockDb.delete.mockReturnValue({ where: () => makeQueryChain([]) });

    const res = await request(app)
      .delete("/api/drugs/9999")
      .set("Authorization", "Bearer test-secret");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Drug not found");
  });

  it("returns 204 when the drug is deleted", async () => {
    mockDb.delete.mockReturnValue({ where: () => makeQueryChain([{ id: 1 }]) });

    const res = await request(app)
      .delete("/api/drugs/1")
      .set("Authorization", "Bearer test-secret");

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
  });
});

describe("DELETE /api/drugs/:id — validation", () => {
  it("rejects malformed numeric IDs instead of parsing their numeric prefix", async () => {
    const res = await request(app)
      .delete("/api/drugs/1abc")
      .set("Authorization", "Bearer test-secret");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Drug id must be a numeric value");
    expect(mockDb.select).not.toHaveBeenCalled();
    expect(mockTx.delete).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/drugs/:id — validation", () => {
  it("rejects malformed numeric IDs instead of parsing their numeric prefix", async () => {
    const res = await request(app)
      .delete("/api/drugs/1abc")
      .set("Authorization", "Bearer test-secret");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Drug id must be a numeric value");
    expect(mockDb.select).not.toHaveBeenCalled();
    expect(mockTx.delete).not.toHaveBeenCalled();
  });
});
