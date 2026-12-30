import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../read.service.js", () => ({
  getGroupAdmin: vi.fn()
}));

const { getGroupAdmin } = await import("../read.service.js");
const getGroupAdminMock = vi.mocked(getGroupAdmin);

const { archiveGroup, restoreGroup, updateGroup, updateGroupMemberRole } = await import(
  "../update.service.js"
);

describe("updateGroup", () => {
  it("requires admin, then updates only the given fields", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.group.update.mockResolvedValue({} as never);

    await updateGroup("user-1", "group-1", { name: "Renamed" });

    expect(prismaMock.group.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "group-1" },
        data: { name: "Renamed" }
      })
    );
  });

  it("clears description when explicitly set to null", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.group.update.mockResolvedValue({} as never);

    await updateGroup("user-1", "group-1", { description: null });

    expect(prismaMock.group.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { description: null } })
    );
  });

  it("omits fields that weren't provided", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.group.update.mockResolvedValue({} as never);

    await updateGroup("user-1", "group-1", {});

    expect(prismaMock.group.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: {} })
    );
  });
});

describe("updateGroup currency", () => {
  it("writes only the group's currency", async () => {
    prismaMock.groupMember.findFirst.mockResolvedValue({ role: "admin" } as never);
    prismaMock.group.update.mockResolvedValue({ members: [] } as never);

    await updateGroup("user-1", "group-1", { currency: "USD" });

    expect(prismaMock.group.update.mock.calls[0]![0].data).toEqual({ currency: "USD" });
    expect(prismaMock.groupCategoryBudget.updateMany).not.toHaveBeenCalled();
  });
});

describe("archiveGroup", () => {
  it("marks the group archived with a timestamp", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.group.update.mockResolvedValue({} as never);

    await archiveGroup("user-1", "group-1");

    expect(prismaMock.group.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { isArchived: true, archivedAt: expect.any(Date) }
      })
    );
  });
});

describe("restoreGroup", () => {
  it("clears the archived flag and timestamp", async () => {
    getGroupAdminMock.mockResolvedValue({} as never);
    prismaMock.group.update.mockResolvedValue({} as never);

    await restoreGroup("user-1", "group-1");

    expect(prismaMock.group.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { isArchived: false, archivedAt: null }
      })
    );
  });
});

describe("updateGroupMemberRole", () => {
  function setup(member: { id: string; role: "admin" | "member" } | null, admins = 2) {
    const tx = {
      groupMember: {
        findUnique: vi.fn().mockResolvedValue(member),
        count: vi.fn().mockResolvedValue(admins),
        update: vi.fn().mockResolvedValue({ id: member?.id, user: {} })
      }
    };
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
      (arg: unknown) => (arg as (tx: unknown) => unknown)(tx)
    );
    getGroupAdminMock.mockResolvedValue({} as never);
    return tx;
  }

  it("promotes a member inside a Serializable transaction after the admin check", async () => {
    const tx = setup({ id: "m2", role: "member" }, 1);

    await updateGroupMemberRole("user-1", "group-1", "user-2", "admin");

    expect(getGroupAdminMock).toHaveBeenCalledWith("user-1", "group-1", tx);
    expect(tx.groupMember.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "m2" }, data: { role: "admin" } }));
    expect(tx.groupMember.count).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("demotes an admin while another admin remains", async () => {
    const tx = setup({ id: "m2", role: "admin" }, 2);

    await updateGroupMemberRole("user-1", "group-1", "user-2", "member");

    expect(tx.groupMember.update).toHaveBeenCalledWith(expect.objectContaining({ data: { role: "member" } }));
  });

  it("refuses with 409 to demote the last admin and changes nothing", async () => {
    const tx = setup({ id: "m1", role: "admin" }, 1);

    await expect(updateGroupMemberRole("user-1", "group-1", "user-1", "member")).rejects.toMatchObject({
      statusCode: 409,
      message: LAST_GROUP_ADMIN_MESSAGE
    });
    expect(tx.groupMember.update).not.toHaveBeenCalled();
  });

  it("does not count admins when setting a plain member to member", async () => {
    const tx = setup({ id: "m2", role: "member" }, 1);

    await updateGroupMemberRole("user-1", "group-1", "user-2", "member");

    expect(tx.groupMember.count).not.toHaveBeenCalled();
  });

  it("returns the not-found shape to a non-admin and changes nothing", async () => {
    const tx = setup({ id: "m2", role: "member" });
    getGroupAdminMock.mockRejectedValue(new Error("Group not found"));

    await expect(updateGroupMemberRole("user-3", "group-1", "user-2", "admin")).rejects.toThrow("Group not found");
    expect(tx.groupMember.update).not.toHaveBeenCalled();
  });

  it("throws a 404 when the target isn't a member", async () => {
    setup(null);

    await expect(updateGroupMemberRole("user-1", "group-1", "user-9", "admin")).rejects.toThrow("Group member not found");
  });
});
