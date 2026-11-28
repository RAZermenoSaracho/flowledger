import {
  assertNoOtherUserReferences,
  runGuardedDelete
} from "../../groups/services/references.service.js";
import { getEditableCategory } from "./read.service.js";

/** Deletes a category after confirming `userId` may edit it; a group category used by other members' records is refused with 409. */
export async function deleteCategory(userId: string, categoryId: string) {
  await runGuardedDelete(async (tx) => {
    const existing = await getEditableCategory(userId, categoryId, tx);
    if (existing.groupId) {
      await assertNoOtherUserReferences(tx, userId, { categoryIds: [existing.id] });
    }
    await tx.category.delete({ where: { id: existing.id } });
  });
}
