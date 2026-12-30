import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/read.service.js", () => ({
  listCategories: vi.fn()
}));

vi.mock("../../services/budget.read.service.js", () => ({
  listCategoryBudgets: vi.fn()
}));

const { listCategoryBudgets } = await import("../../services/budget.read.service.js");
const { listCategories } = await import("../../services/read.service.js");
const { getCategories, getCategoryBudgets } = await import("../read.controller.js");

describe("getCategories", () => {
  it("passes scope filters and the query param through to the service", async () => {
    vi.mocked(listCategories).mockResolvedValue([{ id: "cat-1" }] as never);
    const res = mockResponse();

    await getCategories(
      mockRequest({ query: { groupId: "group-1", scope: "all", query: "{}" } }),
      res
    );

    expect(listCategories).toHaveBeenCalledWith(
      "user-1",
      { groupId: "group-1", scope: "all" },
      "{}"
    );
    expect(res.json).toHaveBeenCalledWith({ categories: [{ id: "cat-1" }] });
  });
});

describe("getCategoryBudgets", () => {
  it("passes the time zone through and serializes Decimals as numbers", async () => {
    vi.mocked(listCategoryBudgets).mockResolvedValue({ month: "2026-12", total: { limit: "10.5" }, budgets: [{ percent: new Prisma.Decimal("10.5") }] } as never);
    const res = mockResponse();

    await getCategoryBudgets(mockRequest({ query: { timeZone: "UTC" } }), res);

    expect(listCategoryBudgets).toHaveBeenCalledWith("user-1", "UTC", undefined);
    expect(res.json).toHaveBeenCalledWith({ month: "2026-12", total: { limit: "10.5" }, budgets: [{ percent: 10.5 }] });
  });
});
