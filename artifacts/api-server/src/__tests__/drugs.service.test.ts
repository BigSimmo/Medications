import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeQueryChain } from "./helpers.js";
import {
  createDrug,
  deleteDrugById,
  getDrugByIdentifier,
  getDrugCategories,
  getDrugList,
  updateDrug,
} from "../services/drugs.js";

const mockDb = vi.hoisted(() => ({
    select: vi.fn(),
    transaction: vi.fn(),
    delete: vi.fn(),
}));

const eqMock = vi.hoisted(() => vi.fn());
const ascMock = vi.hoisted(() => vi.fn());
const inArrayMock = vi.hoisted(() => vi.fn());
const andMock = vi.hoisted(() => vi.fn());

vi.mock("@workspace/db", () => ({ db: mockDb }));

vi.mock("@workspace/db/schema", () => ({
  drugs: {
    id: "drugs.id",
    slug: "drugs.slug",
    name: "drugs.name",
    class: "drugs.class",
    subclass: "drugs.subclass",
    category: "drugs.category",
    accent: "drugs.accent",
    tag: "drugs.tag",
    schedule: "drugs.schedule",
  },
  drugStats: {
    drugId: "drugStats.drugId",
    label: "drugStats.label",
    value: "drugStats.value",
    cls: "drugStats.cls",
    flag: "drugStats.flag",
    sortOrder: "drugStats.sortOrder",
  },
  drugSections: {
    drugId: "drugSections.drugId",
    sectionTitle: "drugSections.sectionTitle",
    sectionType: "drugSections.sectionType",
    sectionSort: "drugSections.sectionSort",
    rowKey: "drugSections.rowKey",
    rowVal: "drugSections.rowVal",
    rowTags: "drugSections.rowTags",
    rowPatient: "drugSections.rowPatient",
    rowSort: "drugSections.rowSort",
  },
  drugQuick: {
    drugId: "drugQuick.drugId",
    label: "drugQuick.label",
    value: "drugQuick.value",
    sortOrder: "drugQuick.sortOrder",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: (...args: unknown[]) => eqMock(...args),
  asc: (...args: unknown[]) => ascMock(...args),
  inArray: (...args: unknown[]) => inArrayMock(...args),
  and: (...args: unknown[]) => andMock(...args),
}));

const sampleDrug = {
  id: 1,
  slug: "lisinopril",
  name: "Lisinopril",
  class: "ACE Inhibitor",
  subclass: "Sub",
  category: "Cardiology",
  accent: "#2563eb",
  tag: "ACE",
  schedule: "Schedule 4",
};

const secondDrug = {
  id: 2,
  slug: "amlodipine",
  name: "Amlodipine",
  class: "CCB",
  subclass: "Sub",
  category: "Cardiology",
  accent: "#059669",
  tag: "AML",
  schedule: "Schedule 4",
};

const missingSourceReview = {
  state: "missing",
  confidence: "unknown",
  checkedAt: null,
  checkedAtText: "Review date not provided",
  label: "Source and review date required before clinical use",
  detail: "No source review row was found for this medicine.",
};

function makeTx() {
  return {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("drugs service", () => {
  it("returns a sorted drug index list", async () => {
    mockDb.select.mockReturnValue(makeQueryChain([sampleDrug, secondDrug]));

    const result = await getDrugList();

    expect(result).toEqual([
      { ...sampleDrug, sourceReview: missingSourceReview },
      { ...secondDrug, sourceReview: missingSourceReview },
    ]);
    expect(mockDb.select).toHaveBeenCalledTimes(2);
    expect(ascMock).toHaveBeenCalledTimes(4);
  });

  it("builds category payloads with indications and summaries", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug, secondDrug]))
      .mockReturnValueOnce(
        makeQueryChain([
          {
            drugId: 1,
            sectionType: "ind",
            rowVal: "Hypertension",
          },
          {
            drugId: 1,
            sectionType: "summary",
            rowVal: "ACE inhibitor used for blood pressure.",
          },
          {
            drugId: 2,
            sectionType: "ind",
            rowVal: "Angina",
          },
          {
            drugId: 2,
            sectionType: "summary",
            rowVal: "Calcium channel blocker.",
          },
        ]),
      );

    const result = await getDrugCategories();

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      category: "Cardiology",
      drugs: [
        {
          ...sampleDrug,
          indications: ["Hypertension"],
          summary: "ACE inhibitor used for blood pressure.",
          sourceReview: missingSourceReview,
        },
        {
          ...secondDrug,
          indications: ["Angina"],
          summary: "Calcium channel blocker.",
          sourceReview: missingSourceReview,
        },
      ],
    });
  });

  it("resolves full drug data by numeric id", async () => {
    mockDb.select
      .mockReturnValueOnce(makeQueryChain([sampleDrug]))
      .mockReturnValueOnce(
        makeQueryChain([
          { label: "Onset", value: "1 hour", cls: "", flag: "" },
        ]),
      )
      .mockReturnValueOnce(
        makeQueryChain([
          {
            sectionTitle: "Dosing",
            sectionType: "table",
            sectionSort: 0,
            rowKey: "adult",
            rowVal: "10mg once daily",
            rowTags: ["renal"],
            rowPatient: null,
            rowSort: 1,
          },
          {
            sectionTitle: "Dosing",
            sectionType: "table",
            sectionSort: 0,
            rowKey: "pediatric",
            rowVal: "5mg once daily",
            rowTags: [],
            rowPatient: null,
            rowSort: 0,
          },
        ]),
      )
      .mockReturnValueOnce(makeQueryChain([{ label: "Route", value: "oral" }]));

    const result = await getDrugByIdentifier("1");

    expect(eqMock).toHaveBeenCalledWith("drugs.id", 1);
    expect(result?.id).toBe(1);
    expect(result?.sections).toEqual([
      {
        title: "Dosing",
        type: "table",
        rows: [
          {
            key: "pediatric",
            val: "5mg once daily",
            tags: [],
          },
          {
            key: "adult",
            val: "10mg once daily",
            tags: ["renal"],
          },
        ],
      },
    ]);
  });

  it.each(["0", "2147483648", "9".repeat(400)])("rejects out-of-range IDs before lookup (%s)", async (id) => {
    expect(await getDrugByIdentifier(id)).toBeNull();
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("returns null for missing identifier in getDrugByIdentifier", async () => {
    mockDb.select.mockReturnValueOnce(makeQueryChain([]));

    const result = await getDrugByIdentifier("missing-slug");

    expect(result).toBeNull();
  });

  it("creates a drug and retries after a unique violation", async () => {
    const createTx = makeTx();
    const returning = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("unique violation"), { code: "23505" }))
      .mockResolvedValueOnce([
        {
          id: 99,
          slug: "lisinopril",
          name: "Lisinopril",
        },
      ]);

    createTx.insert.mockReturnValue({
      values: vi.fn(() => ({
        returning,
      })),
    });
    createTx.select.mockReturnValue(makeQueryChain([]));
    createTx.delete.mockReturnValue({ where: () => makeQueryChain([]) });

    mockDb.transaction.mockImplementation(async (callback: (tx: Record<string, unknown>) => Promise<unknown>) =>
      callback(createTx));

    const result = await createDrug({
      name: "Lisinopril",
      class: "ACE Inhibitor",
      subclass: "Sub",
      category: "Cardiology",
      accent: "#2563eb",
      tag: "ACE",
      schedule: "Schedule 4",
    });

    expect(result).toEqual({ id: 99, slug: "lisinopril", name: "Lisinopril" });
    expect(createTx.select).toHaveBeenCalledTimes(2);
    expect(createTx.insert).toHaveBeenCalledTimes(2);
  });

  it("returns updated id/slug/name when the drug exists", async () => {
    const updateTx = makeTx();
    const updated = {
      id: 1,
      slug: "lisinopril-new",
      name: "Lisinopril New",
    };

    mockDb.select.mockReturnValueOnce(makeQueryChain([{ id: 1 }]));
    updateTx.select
      .mockReturnValueOnce(makeQueryChain([]))
      .mockReturnValueOnce(makeQueryChain([updated]));
    updateTx.update.mockReturnValue({
      set: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve()),
      })),
    });
    updateTx.delete.mockReturnValue({ where: () => Promise.resolve() });
    updateTx.insert.mockReturnValue({
      values: vi.fn(() => ({
        returning: vi.fn(() => makeQueryChain([])),
      })),
    });

    mockDb.transaction.mockImplementation(async (callback: (tx: Record<string, unknown>) => Promise<unknown>) =>
      callback(updateTx));

    const result = await updateDrug(1, { name: "Lisinopril New" });

    expect(result).toEqual({ id: 1, slug: "lisinopril-new", name: "Lisinopril New" });
    expect(updateTx.update).toHaveBeenCalled();
    expect(updateTx.delete).not.toHaveBeenCalled();
    expect(updateTx.insert).not.toHaveBeenCalled();
  });

  it("returns null for missing drug on update", async () => {
    mockDb.select.mockReturnValueOnce(makeQueryChain([]));

    const result = await updateDrug(999, { name: "Noop" });

    expect(result).toBeNull();
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  it("reports deletion result as boolean based on DB delete returning payload", async () => {
    mockDb.delete.mockReturnValue({ where: () => makeQueryChain([{ id: 1 }]) });
    const removed = await deleteDrugById(1);
    expect(removed).toBe(true);

    mockDb.delete.mockReset();
    mockDb.delete.mockReturnValue({ where: () => makeQueryChain([]) });
    const missing = await deleteDrugById(2);
    expect(missing).toBe(false);
  });
});
