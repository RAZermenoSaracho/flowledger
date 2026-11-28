import { describe, expect, it } from "vitest";
import type { SharedExpense } from "../../types/sharedExpenses.types";
import { formatSharedExpenseTotal, sharedExpenseOrigin } from "../sharedExpenseOrigin";

const attached = { transaction: { type: "income", executionCurrency: "EUR", groupId: "g1", categoryId: "c1" } as SharedExpense["transaction"] };
const detached = { transaction: null, originType: "expense", originCurrency: "MXN", originGroupId: "g2", originCategoryId: "c2" } as const;

describe("sharedExpenseOrigin", () => {
  it("reads the attached transaction", () => {
    expect(sharedExpenseOrigin(attached)).toEqual({ type: "income", currency: "EUR", groupId: "g1", categoryId: "c1", deleted: false });
  });

  it("reads the snapshot once the original is deleted", () => {
    expect(sharedExpenseOrigin(detached)).toEqual({ type: "expense", currency: "MXN", groupId: "g2", categoryId: "c2", deleted: true });
  });

  it("never invents a currency", () => {
    expect(sharedExpenseOrigin({ transaction: null }).currency).toBeNull();
  });
});

describe("formatSharedExpenseTotal", () => {
  it("formats in the origin currency and falls back to the bare amount without one", () => {
    expect(formatSharedExpenseTotal({ ...detached, totalAmount: "12.5" })).toContain("12.50");
    expect(formatSharedExpenseTotal({ transaction: null, totalAmount: "12.5" })).toBe("12.5");
  });
});
