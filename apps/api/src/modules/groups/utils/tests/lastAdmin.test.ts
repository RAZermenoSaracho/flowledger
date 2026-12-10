import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
import { describe, expect, it, vi } from "vitest";
import { assertNotLastAdmin } from "../lastAdmin.js";

function txWithAdmins(count: number) {
  return { groupMember: { count: vi.fn().mockResolvedValue(count) } };
}

describe("assertNotLastAdmin", () => {
  it("throws a 409 with the shared message when only one admin remains", async () => {
    const tx = txWithAdmins(1);

    await expect(assertNotLastAdmin(tx as never, "group-1")).rejects.toMatchObject({
      statusCode: 409,
      message: LAST_GROUP_ADMIN_MESSAGE
    });
    expect(tx.groupMember.count).toHaveBeenCalledWith({ where: { groupId: "group-1", role: "admin" } });
  });

  it("passes while another admin exists", async () => {
    await expect(assertNotLastAdmin(txWithAdmins(2) as never, "group-1")).resolves.toBeUndefined();
  });
});
