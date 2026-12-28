import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/create.service.js", () => ({
  createTransaction: vi.fn()
}));
vi.mock("../../services/importedTransactionCreate.service.js", () => ({
  batchImportProviderImportedTransactions: vi.fn(),
  importProviderImportedTransaction: vi.fn()
}));

const { createTransaction } = await import("../../services/create.service.js");
const {
  batchImportProviderImportedTransactions,
  importProviderImportedTransaction
} = await import("../../services/importedTransactionCreate.service.js");
const { postBatchImport, postImportedTransactionImport, postTransaction } =
  await import("../create.controller.js");

describe("postTransaction", () => {
  it("creates the transaction and responds 201", async () => {
    vi.mocked(createTransaction).mockResolvedValue({ id: "txn-1" } as never);
    const res = mockResponse();

    await postTransaction(mockRequest({ body: { name: "Coffee" }, header: vi.fn() }), res);

    expect(createTransaction).toHaveBeenCalledWith("user-1", { name: "Coffee" }, undefined, undefined);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("passes the Idempotency-Key header on", async () => {
    vi.mocked(createTransaction).mockResolvedValue({ id: "txn-1" } as never);
    const header = vi.fn().mockReturnValue("key-1");

    await postTransaction(mockRequest({ body: {}, header }), mockResponse());

    expect(header).toHaveBeenCalledWith("Idempotency-Key");
    expect(createTransaction).toHaveBeenCalledWith("user-1", {}, undefined, "key-1");
  });

  it.each(["", "k".repeat(129)])("rejects a key outside 1 to 128 characters", async (key) => {
    await expect(
      postTransaction(mockRequest({ header: vi.fn().mockReturnValue(key) }), mockResponse())
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("postImportedTransactionImport", () => {
  it("imports the pending row and responds 201", async () => {
    vi.mocked(importProviderImportedTransaction).mockResolvedValue({
      id: "it-1"
    } as never);
    const res = mockResponse();

    await postImportedTransactionImport(
      mockRequest({ params: { id: "it-1" }, body: { categoryId: "cat-1" } }),
      res
    );

    expect(importProviderImportedTransaction).toHaveBeenCalledWith({
      id: "it-1",
      userId: "user-1",
      categoryId: "cat-1"
    });
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("throws a 404 with no id param", async () => {
    await expect(
      postImportedTransactionImport(mockRequest({ params: {} }), mockResponse())
    ).rejects.toThrow("Imported transaction not found");
  });
});

describe("postBatchImport", () => {
  it("imports the selection and responds 201", async () => {
    vi.mocked(batchImportProviderImportedTransactions).mockResolvedValue({
      importedTransactions: [],
      importedCount: 0,
      errors: []
    } as never);
    const res = mockResponse();

    await postBatchImport(
      mockRequest({ body: { selection: { mode: "ids", ids: ["it-1"] } } }),
      res
    );

    expect(batchImportProviderImportedTransactions).toHaveBeenCalledWith("user-1", {
      selection: { mode: "ids", ids: ["it-1"] },
      categoryId: undefined
    });
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
