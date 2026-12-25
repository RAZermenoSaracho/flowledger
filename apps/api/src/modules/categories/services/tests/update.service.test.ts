import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../read.service.js", () => ({
  getEditableCategory: vi.fn()
}));

const { getEditableCategory } = await import("../read.service.js");
const getEditableCategoryMock = vi.mocked(getEditableCategory);

const { archiveCategory, restoreCategory, updateCategory } = await import(
  "../update.service.js"
);

describe("updateCategory", () => {
  it("updates the category after confirming edit access", async () => {
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1" } as never);
    prismaMock.category.update.mockResolvedValue({} as never);

    await updateCategory("user-1", "cat-1", { name: "Renamed" });

    expect(prismaMock.category.update).toHaveBeenCalledWith({
      where: { id: "cat-1" },
      data: { name: "Renamed" }
    });
  });
});

describe("updateCategory monthly budget", () => {
  const owned = { id: "cat-1", groupId: null, type: "expense", isArchived: false };

  it("stores the limit with the preferred currency on the caller's own row", async () => {
    getEditableCategoryMock.mockResolvedValue(owned as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "mxn" } as never);

    await updateCategory("user-1", "cat-1", { monthlyBudget: "500" });

    expect(prismaMock.category.update).toHaveBeenCalledWith({
      where: { id: "cat-1" },
      data: {
        users: {
          update: {
            where: { categoryId_userId: { categoryId: "cat-1", userId: "user-1" } },
            data: { monthlyBudget: "500", monthlyBudgetCurrency: "MXN" }
          }
        }
      }
    });
  });

  it.each([
    ["a group category", { ...owned, groupId: "g" }],
    ["an income category", { ...owned, type: "income" }],
    ["an archived category", { ...owned, isArchived: true }]
  ])("rejects %s without writing", async (_label, category) => {
    getEditableCategoryMock.mockResolvedValue(category as never);

    await expect(updateCategory("user-1", "cat-1", { monthlyBudget: "500" })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.category.update).not.toHaveBeenCalled();
  });

  it("rejects more decimals than the currency has", async () => {
    getEditableCategoryMock.mockResolvedValue(owned as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "JPY" } as never);

    await expect(updateCategory("user-1", "cat-1", { monthlyBudget: "1.5" })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("archiveCategory", () => {
  it("marks the category archived with a timestamp", async () => {
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1" } as never);
    prismaMock.category.update.mockResolvedValue({} as never);

    await archiveCategory("user-1", "cat-1");

    expect(prismaMock.category.update).toHaveBeenCalledWith({
      where: { id: "cat-1" },
      data: { isArchived: true, archivedAt: expect.any(Date) }
    });
  });
});

describe("restoreCategory", () => {
  it("clears the archived flag and timestamp", async () => {
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1" } as never);
    prismaMock.category.update.mockResolvedValue({} as never);

    await restoreCategory("user-1", "cat-1");

    expect(prismaMock.category.update).toHaveBeenCalledWith({
      where: { id: "cat-1" },
      data: { isArchived: false, archivedAt: null }
    });
  });
});
