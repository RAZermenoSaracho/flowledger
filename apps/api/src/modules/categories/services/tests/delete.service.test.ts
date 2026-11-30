import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../read.service.js", () => ({
  getEditableCategory: vi.fn()
}));
vi.mock("../../../groups/services/references.service.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../groups/services/references.service.js")>()),
  assertNoOtherUserReferences: vi.fn()
}));

const { getEditableCategory } = await import("../read.service.js");
const { assertNoOtherUserReferences } = await import("../../../groups/services/references.service.js");
const getEditableCategoryMock = vi.mocked(getEditableCategory);
const assertMock = vi.mocked(assertNoOtherUserReferences);

const { deleteCategory } = await import("../delete.service.js");

function runInTx(tx: unknown) {
  (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
    (arg: unknown) => (arg as (tx: unknown) => unknown)(tx)
  );
}

describe("deleteCategory", () => {
  it("deletes a personal category without a reference check", async () => {
    const tx = { category: { delete: vi.fn() } };
    runInTx(tx);
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1", groupId: null } as never);

    await deleteCategory("user-1", "cat-1");

    expect(getEditableCategoryMock).toHaveBeenCalledWith("user-1", "cat-1", tx);
    expect(assertMock).not.toHaveBeenCalled();
    expect(tx.category.delete).toHaveBeenCalledWith({ where: { id: "cat-1" } });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable"
    });
  });

  it("checks other users' references for a group category before deleting", async () => {
    const tx = { category: { delete: vi.fn() } };
    runInTx(tx);
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1", groupId: "group-1" } as never);
    assertMock.mockResolvedValue(undefined);

    await deleteCategory("user-1", "cat-1");

    expect(assertMock).toHaveBeenCalledWith(tx, "user-1", { categoryIds: ["cat-1"] });
    expect(tx.category.delete).toHaveBeenCalled();
  });

  it("does not delete a group category that other members use", async () => {
    const tx = { category: { delete: vi.fn() } };
    runInTx(tx);
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1", groupId: "group-1" } as never);
    assertMock.mockRejectedValue(new Error("blocked"));

    await expect(deleteCategory("user-1", "cat-1")).rejects.toThrow("blocked");
    expect(tx.category.delete).not.toHaveBeenCalled();
  });

  it("propagates a not-found/authorization error without deleting", async () => {
    const tx = { category: { delete: vi.fn() } };
    runInTx(tx);
    getEditableCategoryMock.mockRejectedValue(new Error("Category not found"));

    await expect(deleteCategory("user-1", "missing")).rejects.toThrow("Category not found");
    expect(tx.category.delete).not.toHaveBeenCalled();
  });
});
