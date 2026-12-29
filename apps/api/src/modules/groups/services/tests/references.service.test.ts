import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import {
  assertNoOtherUserReferences,
  runGuardedDelete
} from "../references.service.js";

function fakeTx(found: { transaction?: unknown; imported?: unknown; settlement?: unknown; detached?: unknown } = {}) {
  return {
    transaction: { findFirst: vi.fn().mockResolvedValue(found.transaction ?? null) },
    providerImportedTransaction: { findFirst: vi.fn().mockResolvedValue(found.imported ?? null) },
    settlementRequest: { findFirst: vi.fn().mockResolvedValue(found.settlement ?? null) },
    sharedExpense: { findFirst: vi.fn().mockResolvedValue(found.detached ?? null) },
    sharedExpenseParticipant: { findFirst: vi.fn().mockResolvedValue(null) }
  };
}

describe("assertNoOtherUserReferences", () => {
  it("passes when nothing owned by another user references the scope", async () => {
    const tx = fakeTx();

    await expect(
      assertNoOtherUserReferences(tx as never, "u1", { groupId: "g1", categoryIds: ["c1"] })
    ).resolves.toBeUndefined();
  });

  it("scopes every lookup to other users and to the group and category ids", async () => {
    const tx = fakeTx();

    await assertNoOtherUserReferences(tx as never, "u1", { groupId: "g1", categoryIds: ["c1"] });

    expect(tx.transaction.findFirst).toHaveBeenCalledWith({
      where: {
        userId: { not: "u1" },
        OR: [{ categoryId: { in: ["c1"] } }, { expenseOffsetCategoryId: { in: ["c1"] } }, { groupId: "g1" }]
      },
      select: { id: true }
    });
    expect(tx.providerImportedTransaction.findFirst).toHaveBeenCalledWith({
      where: { userId: { not: "u1" }, categoryId: { in: ["c1"] } },
      select: { id: true }
    });
    expect(tx.settlementRequest.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { debtorCategoryId: { in: ["c1"] }, debtorUserId: { not: "u1" } },
          { creditorCategoryId: { in: ["c1"] }, creditorUserId: { not: "u1" } }
        ]
      },
      select: { id: true }
    });
  });

  it("looks for detached shared expenses owned by others whose origin points at the scope", async () => {
    const tx = fakeTx();

    await assertNoOtherUserReferences(tx as never, "u1", { groupId: "g1", categoryIds: ["c1"] });

    const origin = [{ originGroupId: "g1" }, { originCategoryId: { in: ["c1"] } }];
    expect(tx.sharedExpense.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { transactionId: null, ownerUserId: { not: "u1" }, OR: origin },
          { transactionId: null, ownerUserId: undefined, OR: origin, participants: { some: { userId: { not: "u1" } } } }
        ]
      },
      select: { id: true }
    });
  });

  it("omits the group clause when checking a single category", async () => {
    const tx = fakeTx();

    await assertNoOtherUserReferences(tx as never, "u1", { categoryIds: ["c1"] });

    expect(tx.transaction.findFirst.mock.calls[0]?.[0].where.OR).toHaveLength(2);
  });

  it.each([
    ["transaction", { transaction: { id: "t" } }],
    ["imported transaction", { imported: { id: "i" } }],
    ["settlement request", { settlement: { id: "s" } }],
    ["detached shared expense", { detached: { id: "d" } }]
  ])("refuses with 409 and the shared message when another user's %s references it", async (_label, found) => {
    await expect(
      assertNoOtherUserReferences(fakeTx(found) as never, "u1", { categoryIds: ["c1"] })
    ).rejects.toMatchObject({ statusCode: 409, message: OTHER_USERS_CATEGORY_RECORDS_MESSAGE });
  });

  it("uses the group message when the scope includes a group", async () => {
    await expect(
      assertNoOtherUserReferences(fakeTx({ transaction: { id: "t" } }) as never, "u1", { groupId: "g1", categoryIds: [] })
    ).rejects.toMatchObject({ statusCode: 409, message: OTHER_USERS_GROUP_RECORDS_MESSAGE });
  });
});

describe("runGuardedDelete", () => {
  it("runs the work in a Serializable transaction", async () => {
    const work = vi.fn();
    prismaMock.$transaction.mockResolvedValue(undefined as never);

    await runGuardedDelete(work);

    expect(prismaMock.$transaction).toHaveBeenCalledWith(work, { isolationLevel: "Serializable" });
  });

  it("maps a serialization failure to a retry 409", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(runGuardedDelete(vi.fn())).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rethrows other errors unchanged", async () => {
    const boom = new Error("boom");
    prismaMock.$transaction.mockRejectedValue(boom);

    await expect(runGuardedDelete(vi.fn())).rejects.toBe(boom);
  });
});
