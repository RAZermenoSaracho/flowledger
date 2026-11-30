import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../read.service.js", () => ({
  getGroupAdmin: vi.fn(),
  getGroupMembership: vi.fn()
}));

vi.mock("../references.service.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../references.service.js")>()),
  assertNoOtherUserReferences: vi.fn()
}));

const { assertNoOtherUserReferences } = await import("../references.service.js");
const assertMock = vi.mocked(assertNoOtherUserReferences);
const { getGroupAdmin, getGroupMembership } = await import("../read.service.js");
const getGroupAdminMock = vi.mocked(getGroupAdmin);
const getGroupMembershipMock = vi.mocked(getGroupMembership);

const { deleteGroup, removeGroupMember, revokeGroupCategoriesFromUser } =
  await import("../delete.service.js");

describe("revokeGroupCategoriesFromUser", () => {
  it("deletes the user's CategoryUser rows scoped to the group's categories", async () => {
    const tx = { categoryUser: { deleteMany: vi.fn() } };

    await revokeGroupCategoriesFromUser(tx as never, "group-1", "user-2");

    expect(tx.categoryUser.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-2", category: { groupId: "group-1" } }
    });
  });
});

describe("deleteGroup", () => {
  function runInTx(tx: unknown) {
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
      (arg: unknown) => (arg as (tx: unknown) => unknown)(tx)
    );
  }

  it("requires admin and a clean reference check inside one Serializable transaction, then deletes", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    assertMock.mockResolvedValue(undefined);
    const tx = {
      category: { findMany: vi.fn().mockResolvedValue([{ id: "cat-1" }]) },
      group: { delete: vi.fn() }
    };
    runInTx(tx);

    await deleteGroup("user-1", "group-1");

    expect(getGroupAdminMock).toHaveBeenCalledWith("user-1", "group-1", tx);
    expect(assertMock).toHaveBeenCalledWith(tx, "user-1", { groupId: "group-1", categoryIds: ["cat-1"] });
    expect(tx.group.delete).toHaveBeenCalledWith({ where: { id: "group-1" } });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable"
    });
  });

  it("does not delete when other members' records block it", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    assertMock.mockRejectedValue(new Error("blocked"));
    const tx = { category: { findMany: vi.fn().mockResolvedValue([]) }, group: { delete: vi.fn() } };
    runInTx(tx);

    await expect(deleteGroup("user-1", "group-1")).rejects.toThrow("blocked");
    expect(tx.group.delete).not.toHaveBeenCalled();
  });

  it("does not check references or delete for a non-admin", async () => {
    getGroupAdminMock.mockRejectedValue(new Error("Group not found"));
    const tx = { category: { findMany: vi.fn() }, group: { delete: vi.fn() } };
    runInTx(tx);

    await expect(deleteGroup("user-2", "group-1")).rejects.toThrow("Group not found");
    expect(assertMock).not.toHaveBeenCalled();
    expect(tx.group.delete).not.toHaveBeenCalled();
  });
});

describe("removeGroupMember", () => {
  it("allows a member to remove themself without requiring admin", async () => {
    getGroupMembershipMock.mockResolvedValue({} as never);
    prismaMock.groupMember.findUnique.mockResolvedValue({ id: "m1" } as never);
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => unknown)({
            categoryUser: { deleteMany: vi.fn() },
            groupMember: { delete: vi.fn() }
          })
        : Promise.resolve(arg)
    );

    await removeGroupMember("user-1", "group-1", "user-1");

    expect(getGroupAdminMock).not.toHaveBeenCalled();
    expect(getGroupMembershipMock).toHaveBeenCalledWith("user-1", "group-1");
  });

  it("requires admin to remove someone else", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.groupMember.findUnique.mockResolvedValue({ id: "m1" } as never);
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => unknown)({
            categoryUser: { deleteMany: vi.fn() },
            groupMember: { delete: vi.fn() }
          })
        : Promise.resolve(arg)
    );

    await removeGroupMember("user-1", "group-1", "user-2");

    expect(getGroupAdminMock).toHaveBeenCalledWith("user-1", "group-1");
    expect(getGroupMembershipMock).not.toHaveBeenCalled();
  });

  it("throws a 404 when the target isn't a member", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.groupMember.findUnique.mockResolvedValue(null);

    await expect(
      removeGroupMember("user-1", "group-1", "user-2")
    ).rejects.toThrow("Group member not found");
  });
});
