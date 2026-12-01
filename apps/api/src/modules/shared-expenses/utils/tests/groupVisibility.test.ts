import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { redactGroupForNonMembers } from "../groupVisibility.js";

const shared = (ownerUserId: string, groupId: string | null) => ({ ownerUserId, transaction: { groupId, amount: 1 } });

describe("redactGroupForNonMembers", () => {
  it("nulls groupId for a non-owner outside the Group, including nested rows", async () => {
    prismaMock.groupMember.findMany.mockResolvedValue([]);
    const value = { rows: [{ sharedExpense: shared("owner", "g1") }] };

    await redactGroupForNonMembers("viewer", value);

    expect(value.rows[0]?.sharedExpense.transaction.groupId).toBeNull();
    expect(prismaMock.groupMember.findMany).toHaveBeenCalledWith({
      where: { userId: "viewer", groupId: { in: ["g1"] } },
      select: { groupId: true }
    });
  });

  it("keeps groupId for Group members and for the owner", async () => {
    prismaMock.groupMember.findMany.mockResolvedValue([{ groupId: "g1" }] as never);
    const value = [shared("owner", "g1"), shared("viewer", "g2")];

    await redactGroupForNonMembers("viewer", value);

    expect(value.map((v) => v.transaction.groupId)).toEqual(["g1", "g2"]);
  });

  it("keeps owner category ids only for a Group expense the viewer can see", async () => {
    prismaMock.groupMember.findMany.mockResolvedValue([{ groupId: "g1" }] as never);
    const withCategories = (ownerUserId: string, groupId: string | null) => ({
      ownerUserId,
      transaction: { groupId, categoryId: "c1", expenseOffsetCategoryId: "c2" }
    });
    const value = [
      withCategories("owner", "g1"),
      withCategories("owner", null),
      withCategories("owner", "g-hidden"),
      withCategories("viewer", null)
    ];

    await redactGroupForNonMembers("viewer", value);

    expect(value[0]?.transaction).toMatchObject({ categoryId: "c1", expenseOffsetCategoryId: "c2" });
    for (const hidden of [value[1], value[2]]) {
      expect(hidden?.transaction).not.toHaveProperty("categoryId");
      expect(hidden?.transaction).not.toHaveProperty("expenseOffsetCategoryId");
    }
    expect(value[3]?.transaction).toMatchObject({ categoryId: "c1", expenseOffsetCategoryId: "c2" });
  });

  it("does not query when there is no Group data", async () => {
    await redactGroupForNonMembers("viewer", [shared("owner", null)]);
    expect(prismaMock.groupMember.findMany).not.toHaveBeenCalled();
  });

  describe("detached shared expenses", () => {
    const detached = (ownerUserId: string, originGroupId: string | null) => ({
      ownerUserId,
      transactionId: null,
      transaction: null,
      originGroupId,
      originCategoryId: "cat-1"
    });

    it("hides the snapshot group and category from a non-member outside the Group", async () => {
      prismaMock.groupMember.findMany.mockResolvedValue([]);
      const value = [detached("owner", "g1")];

      await redactGroupForNonMembers("participant-c", value);

      expect(value[0]).toMatchObject({ originGroupId: null, originCategoryId: null, originTransactionDeleted: true });
    });

    it("keeps the snapshot for Group members and for the owner", async () => {
      prismaMock.groupMember.findMany.mockResolvedValue([{ groupId: "g1" }] as never);
      const value = [detached("owner", "g1"), detached("viewer", "g2")];

      await redactGroupForNonMembers("viewer", value);

      expect(value.map((v) => [v.originGroupId, v.originCategoryId])).toEqual([["g1", "cat-1"], ["g2", "cat-1"]]);
    });

    it("hides a personal-category snapshot from a non-owner but not from the owner", async () => {
      const value = [detached("owner", null), detached("viewer", null)];

      await redactGroupForNonMembers("viewer", value);

      expect(value.map((v) => v.originCategoryId)).toEqual([null, "cat-1"]);
      expect(prismaMock.groupMember.findMany).not.toHaveBeenCalled();
    });
  });

  it("stamps originTransactionDeleted false on an attached shared expense", async () => {
    const value = [{ ownerUserId: "owner", transactionId: "t1", transaction: { groupId: null } }];

    await redactGroupForNonMembers("viewer", value);

    expect(value[0]).toMatchObject({ originTransactionDeleted: false });
  });
});
