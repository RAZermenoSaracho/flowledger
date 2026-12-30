import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { getExchangeRate } from "../../../currencies/services/read.service.js";
import {
  assertCategory,
  getGroupAdmin,
  getGroupById,
  getGroupMembership,
  getMemberGroup,
  listGroups
} from "../read.service.js";

vi.mock("../../../currencies/services/read.service.js", async () =>
  (await import("../../../../tests/helpers/rateServiceMock.js")).rateServiceMock()
);

/**
 * `transaction.groupBy` is Prisma's most heavily overloaded generic method —
 * `vitest-mock-extended`'s typing can't express `.mockResolvedValue(...)` on
 * it directly, so this narrows it to a plain mock-like shape for test use.
 */
interface GroupByMock {
  mockResolvedValue: (value: unknown) => GroupByMock;
  mockResolvedValueOnce: (value: unknown) => GroupByMock;
}
const groupByMock = prismaMock.transaction.groupBy as unknown as GroupByMock;

describe("getGroupMembership", () => {
  it("returns null when no groupId is given", async () => {
    expect(await getGroupMembership("user-1", undefined)).toBeNull();
    expect(await getGroupMembership("user-1", null)).toBeNull();
  });

  it("returns the membership row when found", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({
      id: "member-1"
    } as never);
    expect(await getGroupMembership("user-1", "group-1")).toMatchObject({
      id: "member-1"
    });
  });

  it("throws a 404 when the user isn't a member", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue(null);
    await expect(getGroupMembership("user-1", "group-1")).rejects.toMatchObject({
      statusCode: 404
    });
  });
});

describe("getGroupAdmin", () => {
  it("returns the admin membership row", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({
      id: "member-1",
      role: "admin"
    } as never);
    expect(await getGroupAdmin("user-1", "group-1")).toMatchObject({
      id: "member-1"
    });
  });

  it("reads through a supplied transaction client", async () => {
    const tx = { groupMember: { findFirst: vi.fn().mockResolvedValue({ id: "member-2" }) } };

    expect(await getGroupAdmin("user-1", "group-1", tx as never)).toMatchObject({ id: "member-2" });
    expect(prismaMock.groupMember.findFirst).not.toHaveBeenCalled();
  });

  it("throws a 404 (not 403, to avoid leaking existence) when not an admin", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue(null);
    await expect(getGroupAdmin("user-1", "group-1")).rejects.toThrow(
      "Group not found"
    );
  });
});

describe("assertCategory", () => {
  it("returns null when no categoryId is given", async () => {
    expect(await assertCategory("user-1", "group-1", undefined)).toBeNull();
  });

  it("throws a 400 when categoryId is given without a groupId", async () => {
    await expect(
      assertCategory("user-1", undefined, "cat-1")
    ).rejects.toThrow("Group category requires a group");
  });

  it("throws when the user isn't a group member", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue(null);
    await expect(
      assertCategory("user-1", "group-1", "cat-1")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it.each([
    [false, { isArchived: false, group: { isArchived: false } }],
    [true, {}]
  ])("unchanged=%s applies the archived filters %j and always scopes to group and user", async (unchanged, archivedFilters) => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.category.findFirst.mockResolvedValue({ id: "cat-1" } as never);
    await assertCategory("user-1", "group-1", "cat-1", unchanged);
    expect(prismaMock.category.findFirst).toHaveBeenLastCalledWith({
      where: { id: "cat-1", groupId: "group-1", ...archivedFilters, users: { some: { userId: "user-1" } } }
    });
  });

  it("returns the category when it's active and accessible", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.category.findFirst.mockResolvedValue({ id: "cat-1" } as never);

    expect(await assertCategory("user-1", "group-1", "cat-1")).toMatchObject({
      id: "cat-1"
    });
  });

  it("throws a 400 when the category doesn't exist or is archived", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.category.findFirst.mockResolvedValue(null);

    await expect(
      assertCategory("user-1", "group-1", "cat-1")
    ).rejects.toThrow("Group category does not exist or is archived");
  });
});

describe("listGroups", () => {
  it("scopes to groups the user is a member of", async () => {
    prismaMock.group.findMany.mockResolvedValue([{ id: "group-1" }] as never);

    await listGroups("user-1", undefined);

    expect(prismaMock.group.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { members: { some: { userId: "user-1" } } }
      })
    );
  });

  it("rejects an invalid query param", async () => {
    await expect(listGroups("user-1", "not json")).rejects.toThrow(
      "Invalid groups query: not valid JSON"
    );
  });
});

describe("getGroupById", () => {
  it("throws a 404 when the user isn't a member", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue(null);
    await expect(getGroupById("user-1", "group-1")).rejects.toMatchObject({
      statusCode: 404,
      message: "Group not found"
    });
  });

  it("throws a 404 when the group doesn't exist", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.group.findUnique.mockResolvedValue(null);
    groupByMock.mockResolvedValue([] as never);

    await expect(getGroupById("user-1", "group-1")).rejects.toThrow(
      "Group not found"
    );
  });

  it("includes only the provider transactionDate of each recent transaction's linked import", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.group.findUnique.mockResolvedValue({ id: "group-1" } as never);
    groupByMock.mockResolvedValue([] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "USD" } as never);

    await getGroupById("user-1", "group-1");

    const call = prismaMock.group.findUnique.mock.calls[0]?.[0] as {
      include: { transactions: { include: Record<string, unknown> } };
    };
    expect(call.include.transactions.include.providerImportedTransaction).toEqual({
      select: { transactionDate: true }
    });
  });

  it("converts each currency's totals to the viewer's preferred currency instead of summing native amounts", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ id: "m1" } as never);
    prismaMock.group.findUnique.mockResolvedValue({ id: "group-1" } as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "USD" } as never);
    vi.mocked(getExchangeRate).mockImplementation(async (from: string) =>
      ({ USD: 1, MXN: 0.05, BTC: 60000 })[from] ?? 1
    );
    groupByMock.mockResolvedValue([
      { type: "income", executionCurrency: "USD", _sum: { amount: new Prisma.Decimal("1000") } },
      { type: "income", executionCurrency: "BTC", _sum: { amount: new Prisma.Decimal("0.01") } },
      { type: "expense", executionCurrency: "MXN", _sum: { amount: new Prisma.Decimal("8000") } },
      { type: "income", expenseOffsetCategoryId: "food", executionCurrency: "USD", _sum: { amount: new Prisma.Decimal("100") } }
    ] as never);

    const result = await getGroupById("user-1", "group-1");

    expect(result.summary).toEqual({
      totalIncome: 1600,
      totalExpenses: 300,
      currency: "USD",
      balance: 1300,
      partial: false,
      excluded: [],
      disclosures: []
    });
  });
});

describe("getMemberGroup", () => {
  it("404s for a non-member without loading the group", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue(null);

    await expect(getMemberGroup("user-1", "g1")).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.group.findUnique).not.toHaveBeenCalled();
  });
});
