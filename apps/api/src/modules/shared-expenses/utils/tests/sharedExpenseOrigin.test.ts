import { describe, expect, it } from "vitest";
import { detachedOriginReferenceWhere, sharedExpenseOrigin } from "../sharedExpenseOrigin.js";

describe("sharedExpenseOrigin", () => {
  it("reads the attached transaction and ignores any snapshot", () => {
    expect(
      sharedExpenseOrigin({
        transaction: { type: "expense", executionCurrency: "MXN", groupId: "g1", categoryId: "c1" },
        originType: "income",
        originCurrency: "USD"
      })
    ).toEqual({ type: "expense", currency: "MXN", groupId: "g1", categoryId: "c1", date: null,
      deleted: false, deletedAt: null });
  });

  it("falls back to the snapshot once the transaction is gone", () => {
    expect(
      sharedExpenseOrigin({
        transaction: null,
        originType: "income",
        originCurrency: "EUR",
        originGroupId: "g2",
        originCategoryId: "c2",
        originTransactionDeletedAt: new Date("2026-11-28T15:30:00.000Z")
      })
    ).toEqual({
      type: "income",
      currency: "EUR",
      groupId: "g2",
      categoryId: "c2",
      date: null,
      deleted: true,
      deletedAt: new Date("2026-11-28T15:30:00.000Z")
    });
  });

  it("never invents a currency when the snapshot has none", () => {
    expect(sharedExpenseOrigin({ transaction: null })).toEqual({
      type: null,
      currency: null,
      groupId: null,
      categoryId: null,
      date: null,
      deleted: true,
      deletedAt: null
    });
  });

  it("treats a minimal attached transaction as having no group, category or currency", () => {
    expect(sharedExpenseOrigin({ transaction: { type: "expense" } })).toMatchObject({
      type: "expense",
      currency: null,
      groupId: null,
      categoryId: null,
      date: null,
      deleted: false
    });
  });
});

describe("detachedOriginReferenceWhere", () => {
  it("matches detached expenses of other owners that snapshot the group or any of the categories", () => {
    expect(detachedOriginReferenceWhere({ ownerUserId: "u1", groupId: "g1", categoryIds: ["c1", "c2"] })).toEqual({
      transactionId: null,
      ownerUserId: { not: "u1" },
      OR: [{ originGroupId: "g1" }, { originCategoryId: { in: ["c1", "c2"] } }]
    });
  });

  it("omits an absent group and an empty category list", () => {
    expect(detachedOriginReferenceWhere({ ownerUserId: "u1", categoryIds: [] }).OR).toEqual([]);
    expect(detachedOriginReferenceWhere({ ownerUserId: "u1", groupId: "g1" }).OR).toEqual([{ originGroupId: "g1" }]);
  });
});
