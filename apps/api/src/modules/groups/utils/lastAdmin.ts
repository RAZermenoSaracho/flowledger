import type { Prisma } from "@prisma/client";
import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
import { conflict } from "../../../utils/httpError.js";

/** Throws a 409 when `groupId` has no admin other than the member being removed or demoted; counts inside `tx` so a Serializable transaction sees concurrent changes. */
export async function assertNotLastAdmin(tx: Prisma.TransactionClient, groupId: string) {
  const admins = await tx.groupMember.count({ where: { groupId, role: "admin" } });
  if (admins <= 1) throw conflict(LAST_GROUP_ADMIN_MESSAGE);
}
