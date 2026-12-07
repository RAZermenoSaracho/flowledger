import type { Prisma } from "@prisma/client";
import { notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { assertNotLastAdmin } from "../utils/lastAdmin.js";
import { assertNoOtherUserReferences, runGuardedDelete } from "./references.service.js";
import { getGroupAdmin, getGroupMembership } from "./read.service.js";

/** Removes a departing member's `CategoryUser` access to all of the group's categories. */
export async function revokeGroupCategoriesFromUser(
  tx: Prisma.TransactionClient,
  groupId: string,
  userId: string
) {
  await tx.categoryUser.deleteMany({
    where: {
      userId,
      category: { groupId }
    }
  });
}

/** Deletes a group; requires `userId` to be a group admin and refuses with 409 while other members' records reference the group or its categories. */
export async function deleteGroup(userId: string, groupId: string) {
  await runGuardedDelete(async (tx) => {
    await getGroupAdmin(userId, groupId, tx);
    const categories = await tx.category.findMany({
      where: { groupId },
      select: { id: true }
    });
    await assertNoOtherUserReferences(tx, userId, {
      groupId,
      categoryIds: categories.map((category) => category.id)
    });
    await tx.group.delete({ where: { id: groupId } });
  });
}

/**
 * Removes a member from a group and revokes their category access; a member may remove themself, otherwise `userId` must be a group admin.
 * Refuses with 409 when the member is the last admin, in one Serializable transaction so concurrent departures cannot leave the group without an admin.
 */
export async function removeGroupMember(
  userId: string,
  groupId: string,
  memberUserId: string
) {
  await runSerializable(async (tx) => {
    if (memberUserId !== userId) {
      await getGroupAdmin(userId, groupId, tx);
    } else {
      await getGroupMembership(userId, groupId);
    }

    const member = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: memberUserId } }
    });
    if (!member) throw notFound("Group member");
    if (member.role === "admin") await assertNotLastAdmin(tx, groupId);

    await revokeGroupCategoriesFromUser(tx, groupId, memberUserId);
    await tx.groupMember.delete({ where: { id: member.id } });
  }, "Group members changed at the same time. Please retry");
}
