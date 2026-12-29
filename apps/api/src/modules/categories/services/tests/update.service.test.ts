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

describe("updateCategory group budget", () => {
  const stored = (over: object = {}, group: object = {}) => {
    getEditableCategoryMock.mockResolvedValue({ id: "cat-1", groupId: "g" } as never);
    prismaMock.groupMember.findFirst.mockResolvedValue({ role: "admin" } as never);
    prismaMock.category.findFirstOrThrow.mockResolvedValue({
      type: "expense",
      isArchived: false,
      group: { currency: "MXN", isArchived: false, ...group },
      ...over
    } as never);
  };

  it("stores the shared limit in the group currency, never on a member row", async () => {
    stored();

    await updateCategory("user-1", "cat-1", { monthlyBudget: "500", monthlyBudgetCurrency: "MXN" });

    expect(prismaMock.groupCategoryBudget.upsert).toHaveBeenCalledWith({
      where: { categoryId: "cat-1" },
      create: { categoryId: "cat-1", amount: "500", currency: "MXN" },
      update: { amount: "500", currency: "MXN" }
    });
    expect(prismaMock.category.update).toHaveBeenCalledWith({ where: { id: "cat-1" }, data: {} });
  });

  it.each([
    ["a currency the group no longer has", "USD", 409],
    ["no currency", undefined, 400]
  ])("refuses a limit sent with %s", async (_label, monthlyBudgetCurrency, statusCode) => {
    stored();

    await expect(updateCategory("user-1", "cat-1", { monthlyBudget: "5", monthlyBudgetCurrency })).rejects.toMatchObject({ statusCode });
    expect(prismaMock.groupCategoryBudget.upsert).not.toHaveBeenCalled();
  });

  it("checks the admin role inside the transaction", async () => {
    stored();
    prismaMock.groupMember.findFirst.mockResolvedValue(null);

    await expect(updateCategory("user-1", "cat-1", { monthlyBudget: null })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.groupCategoryBudget.deleteMany).not.toHaveBeenCalled();
  });

  it("clears the limit, even without a group currency", async () => {
    stored({}, { currency: null });

    await updateCategory("user-1", "cat-1", { monthlyBudget: null });

    expect(prismaMock.groupCategoryBudget.deleteMany).toHaveBeenCalledWith({ where: { categoryId: "cat-1" } });
  });

  it.each([
    ["no group currency", {}, { currency: null }, "5"],
    ["an archived group", {}, { isArchived: true }, "5"],
    ["an archived category", { isArchived: true }, {}, "5"],
    ["an income category", { type: "income" }, {}, "5"],
    ["too many decimals", {}, { currency: "JPY" }, "1.5"]
  ])("rejects %s without writing", async (_label, category, group, monthlyBudget) => {
    stored(category, group);

    const monthlyBudgetCurrency = (group as { currency?: string | null }).currency ?? "MXN";
    await expect(updateCategory("user-1", "cat-1", { monthlyBudget, monthlyBudgetCurrency })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.groupCategoryBudget.upsert).not.toHaveBeenCalled();
    expect(prismaMock.category.update).not.toHaveBeenCalled();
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
