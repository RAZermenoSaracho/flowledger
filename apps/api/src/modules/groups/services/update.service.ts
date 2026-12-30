import { prisma } from "../../../db/prisma.js";
import { notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";
import { groupInclude } from "../utils/groupInclude.js";
import { assertNotLastAdmin } from "../utils/lastAdmin.js";
import { getGroupAdmin } from "./read.service.js";

/** Updates a group's name, description or currency; stored amounts are never converted. Requires `userId` to be a group admin. */
export async function updateGroup(
  userId: string,
  groupId: string,
  input: { name?: string; description?: string | null; currency?: string }
) {
  await getGroupAdmin(userId, groupId);

  return publicizeUsers(await prisma.group.update({
    where: { id: groupId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description ?? null }
        : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {})
    },
    include: groupInclude(userId)
  }));
}

/** Marks a group archived; requires `userId` to be a group admin. */
export async function archiveGroup(userId: string, groupId: string) {
  await getGroupAdmin(userId, groupId);

  return publicizeUsers(await prisma.group.update({
    where: { id: groupId },
    data: { isArchived: true, archivedAt: new Date() },
    include: groupInclude(userId)
  }));
}

/** Un-archives a group; requires `userId` to be a group admin. */
export async function restoreGroup(userId: string, groupId: string) {
  await getGroupAdmin(userId, groupId);

  return publicizeUsers(await prisma.group.update({
    where: { id: groupId },
    data: { isArchived: false, archivedAt: null },
    include: groupInclude(userId)
  }));
}

/**
 * Sets a member's role; requires `userId` to be a group admin (others get 404). Setting the current role is idempotent.
 * Demoting the last admin is refused with 409; the count and write share one Serializable transaction.
 */
export async function updateGroupMemberRole(
  userId: string,
  groupId: string,
  memberUserId: string,
  role: "admin" | "member"
) {
  return runSerializable(async (tx) => {
    await getGroupAdmin(userId, groupId, tx);

    const member = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: memberUserId } }
    });
    if (!member) throw notFound("Group member");
    if (role === "member" && member.role === "admin") await assertNotLastAdmin(tx, groupId);

    return publicizeUsers(
      await tx.groupMember.update({
        where: { id: member.id },
        data: { role },
        include: { user: { select: publicUserSelect } }
      })
    );
  }, "Group members changed at the same time. Please retry");
}
