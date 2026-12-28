import type { Group } from "../../../types/groups.types";

/** Whether `userId` is one of the group's admins. */
export function isGroupAdmin(group: Group, userId: string | undefined) {
  return group.members.some(
    (member) => member.userId === userId && member.role === "admin"
  );
}
