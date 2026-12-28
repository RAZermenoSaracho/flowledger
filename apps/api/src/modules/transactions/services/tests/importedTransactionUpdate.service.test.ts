import { HttpError } from "../../../../utils/httpError.js";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../importedTransactionValidation.service.js", () => ({
  assertImportedTransactionCategory: vi.fn(),
  clearProviderPendingNotifications: vi.fn()
}));

vi.mock("../../utils/importedTransactionQuery.js", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../utils/importedTransactionQuery.js")
  >();
  return { ...actual, resolveImportedTransactionSelectionIds: vi.fn() };
});

const { assertImportedTransactionCategory } = await import(
  "../importedTransactionValidation.service.js"
);

const { resolveImportedTransactionSelectionIds } = await import(
  "../../utils/importedTransactionQuery.js"
);

const assertImportedTransactionCategoryMock = vi.mocked(
  assertImportedTransactionCategory
);
const resolveImportedTransactionSelectionIdsMock = vi.mocked(
  resolveImportedTransactionSelectionIds
);

const {
  batchIgnoreImportedTransactions,
  batchUnignoreImportedTransactions,
  ignoreImportedTransaction,
  unignoreImportedTransaction,
  updateImportedTransactionCategory
} = await import("../importedTransactionUpdate.service.js");

describe("updateImportedTransactionCategory", () => {
  it.each([
    ["unchanged staged category", "arch-cat", true],
    ["changed category", "cat-2", false]
  ])("passes unchanged=%s correctly to validation", async (_name, categoryId, unchanged) => {
    prismaMock.providerImportedTransaction.findFirst.mockResolvedValue({
      id: "it-1",
      status: "pending",
      categoryId: "arch-cat",
      amount: { toNumber: () => -1, lessThan: () => true, greaterThan: () => false }
    } as never);
    assertImportedTransactionCategoryMock.mockClear();
    assertImportedTransactionCategoryMock.mockResolvedValue(null);
    prismaMock.providerImportedTransaction.update.mockResolvedValue({} as never);

    await updateImportedTransactionCategory("user-1", "it-1", { categoryId });

    expect(assertImportedTransactionCategoryMock).toHaveBeenCalledWith(expect.objectContaining({ categoryId, unchanged }));
  });

  it("throws a 404 when not owned by the user", async () => {
    prismaMock.providerImportedTransaction.findFirst.mockResolvedValue(null);

    await expect(
      updateImportedTransactionCategory("user-1", "it-1", { categoryId: "cat-1" })
    ).rejects.toThrow("Imported transaction not found");
  });

  it("throws a 400 when the row isn't pending", async () => {
    prismaMock.providerImportedTransaction.findFirst.mockResolvedValue({
      id: "it-1",
      status: "processed",
      amount: { toNumber: () => -1, lessThan: () => true, greaterThan: () => false }
    } as never);

    await expect(
      updateImportedTransactionCategory("user-1", "it-1", { categoryId: "cat-1" })
    ).rejects.toThrow("Only pending imported transactions can be updated");
  });

  it("updates the category after validating it", async () => {
    prismaMock.providerImportedTransaction.findFirst.mockResolvedValue({
      id: "it-1",
      status: "pending",
      amount: { toNumber: () => -1, lessThan: () => true, greaterThan: () => false }
    } as never);
    assertImportedTransactionCategoryMock.mockResolvedValue(null);
    prismaMock.providerImportedTransaction.update.mockResolvedValue({
      id: "it-1",
      categoryId: "cat-1"
    } as never);

    const result = await updateImportedTransactionCategory("user-1", "it-1", {
      categoryId: "cat-1"
    });

    expect(result).toMatchObject({ categoryId: "cat-1" });
  });
});

describe("ignoreImportedTransaction", () => {
  it("marks a pending row ignored", async () => {
    const tx = {
      providerImportedTransaction: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn(),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "it-1", status: "ignored" })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    const result = await ignoreImportedTransaction("user-1", "it-1");
    expect(result).toMatchObject({ status: "ignored" });
  });

  it("throws a 404 when the row doesn't exist at all", async () => {
    const tx = {
      providerImportedTransaction: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findFirst: vi.fn().mockResolvedValue(null)
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await expect(ignoreImportedTransaction("user-1", "it-1")).rejects.toThrow(
      "Imported transaction not found"
    );
  });

  it("throws a 400 when the row exists but isn't pending", async () => {
    const tx = {
      providerImportedTransaction: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findFirst: vi.fn().mockResolvedValue({ id: "it-1", status: "processed" })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await expect(ignoreImportedTransaction("user-1", "it-1")).rejects.toThrow(
      "Only pending imported transactions can be ignored"
    );
  });
});

describe("unignoreImportedTransaction", () => {
  it("reverts an ignored row back to pending", async () => {
    const tx = {
      providerImportedTransaction: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "it-1", status: "pending" })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    const result = await unignoreImportedTransaction("user-1", "it-1");
    expect(result).toMatchObject({ status: "pending" });
  });

  it("throws a 400 when the row isn't currently ignored", async () => {
    const tx = {
      providerImportedTransaction: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findFirst: vi.fn().mockResolvedValue({ id: "it-1", status: "pending" })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await expect(unignoreImportedTransaction("user-1", "it-1")).rejects.toThrow(
      "Only ignored imported transactions can be unignored"
    );
  });
});

describe("batchIgnoreImportedTransactions", () => {
  it("fails on an unknown id from the resolver without opening a transaction", async () => {
    resolveImportedTransactionSelectionIdsMock.mockRejectedValueOnce(
      new HttpError(400, "Some imported transactions were not found", { errors: [{ id: "x", message: "Imported transaction not found" }] })
    );

    await expect(batchIgnoreImportedTransactions("user-1", { mode: "ids", ids: ["x"] })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("throws a 400 collecting errors for every non-pending row, ignoring none", async () => {
    resolveImportedTransactionSelectionIdsMock.mockResolvedValue(["it-1"]);
    const tx = {
      providerImportedTransaction: {
        findMany: vi.fn().mockResolvedValue([{ id: "it-1", status: "processed" }]),
        updateMany: vi.fn()
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await expect(
      batchIgnoreImportedTransactions("user-1", { mode: "ids", ids: ["it-1"] })
    ).rejects.toMatchObject({
      statusCode: 400,
      details: {
        errors: [{ id: "it-1", message: "Only pending imported transactions can be ignored" }]
      }
    });
    expect(tx.providerImportedTransaction.updateMany).not.toHaveBeenCalled();
  });

  it("ignores every pending row in the selection", async () => {
    resolveImportedTransactionSelectionIdsMock.mockResolvedValue(["it-1", "it-2"]);
    const tx = {
      providerImportedTransaction: {
        findMany: vi.fn().mockResolvedValue([
          { id: "it-1", status: "pending" },
          { id: "it-2", status: "pending" }
        ]),
        updateMany: vi.fn().mockResolvedValue({ count: 2 })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    const count = await batchIgnoreImportedTransactions("user-1", {
      mode: "ids",
      ids: ["it-1", "it-2"]
    });

    expect(count).toBe(2);
  });
});

describe("batchUnignoreImportedTransactions", () => {
  it("fails on an unknown id from the resolver without opening a transaction", async () => {
    resolveImportedTransactionSelectionIdsMock.mockRejectedValueOnce(
      new HttpError(400, "Some imported transactions were not found", { errors: [{ id: "x", message: "Imported transaction not found" }] })
    );

    await expect(batchUnignoreImportedTransactions("user-1", { mode: "ids", ids: ["x"] })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("throws a 400 when a selected row isn't ignored", async () => {
    resolveImportedTransactionSelectionIdsMock.mockResolvedValue(["it-1"]);
    const tx = {
      providerImportedTransaction: {
        findMany: vi.fn().mockResolvedValue([{ id: "it-1", status: "pending" }]),
        updateMany: vi.fn()
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await expect(
      batchUnignoreImportedTransactions("user-1", { mode: "ids", ids: ["it-1"] })
    ).rejects.toMatchObject({
      statusCode: 400,
      details: {
        errors: [{ id: "it-1", message: "Only ignored imported transactions can be unignored" }]
      }
    });
  });

  it("unignores every ignored row in the selection", async () => {
    resolveImportedTransactionSelectionIdsMock.mockResolvedValue(["it-1"]);
    const tx = {
      providerImportedTransaction: {
        findMany: vi.fn().mockResolvedValue([{ id: "it-1", status: "ignored" }]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    const count = await batchUnignoreImportedTransactions("user-1", {
      mode: "ids",
      ids: ["it-1"]
    });

    expect(count).toBe(1);
  });
});
