import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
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
  function setup(member: { id: string; role: "admin" | "member" } | null, admins = 2) {
    const tx = {
      groupMember: {
        findUnique: vi.fn().mockResolvedValue(member),
        count: vi.fn().mockResolvedValue(admins),
        delete: vi.fn()
      },
      categoryUser: { deleteMany: vi.fn() }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
      (arg: unknown) => (arg as (tx: unknown) => unknown)(tx)
    );
    getGroupAdminMock.mockResolvedValue({} as never);
    getGroupMembershipMock.mockResolvedValue({} as never);
    return tx;
  }

  it("allows a member to remove themself without requiring admin", async () => {
    const tx = setup({ id: "m1", role: "member" });

    await removeGroupMember("user-1", "group-1", "user-1");

    expect(getGroupAdminMock).not.toHaveBeenCalled();
    expect(getGroupMembershipMock).toHaveBeenCalledWith("user-1", "group-1");
    expect(tx.groupMember.delete).toHaveBeenCalledWith({ where: { id: "m1" } });
    expect(tx.groupMember.count).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("requires admin, inside the transaction, to remove someone else", async () => {
    const tx = setup({ id: "m2", role: "member" });

    await removeGroupMember("user-1", "group-1", "user-2");

    expect(getGroupAdminMock).toHaveBeenCalledWith("user-1", "group-1", tx);
    expect(getGroupMembershipMock).not.toHaveBeenCalled();
    expect(tx.groupMember.delete).toHaveBeenCalled();
  });

  it("does not remove anyone when the caller is not an admin", async () => {
    const tx = setup({ id: "m2", role: "member" });
    getGroupAdminMock.mockRejectedValue(new Error("Group not found"));

    await expect(removeGroupMember("user-3", "group-1", "user-2")).rejects.toThrow("Group not found");
    expect(tx.groupMember.delete).not.toHaveBeenCalled();
  });

  it("throws a 404 when the target isn't a member", async () => {
    setup(null);

    await expect(removeGroupMember("user-1", "group-1", "user-2")).rejects.toThrow("Group member not found");
  });

  it("lets an admin leave while another admin remains", async () => {
    const tx = setup({ id: "m1", role: "admin" }, 2);

    await removeGroupMember("user-1", "group-1", "user-1");

    expect(tx.groupMember.delete).toHaveBeenCalledWith({ where: { id: "m1" } });
  });

  it.each([
    ["the only admin leaving while members remain", "user-1", "user-1"],
    ["the only admin being removed by themself", "user-1", "user-1"],
    ["a sole member who is the last admin leaving", "user-1", "user-1"]
  ])("refuses with 409 and changes nothing for %s", async (_name, actor, target) => {
    const tx = setup({ id: "m1", role: "admin" }, 1);

    await expect(removeGroupMember(actor, "group-1", target)).rejects.toMatchObject({
      statusCode: 409,
      message: LAST_GROUP_ADMIN_MESSAGE
    });
    expect(tx.groupMember.delete).not.toHaveBeenCalled();
    expect(tx.categoryUser.deleteMany).not.toHaveBeenCalled();
  });
});
