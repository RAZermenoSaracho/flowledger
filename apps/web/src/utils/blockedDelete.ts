import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { ApiError } from "../services/api.client";

const BLOCKED_MESSAGES: string[] = [
  OTHER_USERS_GROUP_RECORDS_MESSAGE,
  OTHER_USERS_CATEGORY_RECORDS_MESSAGE
];

/**
 * Runs a delete; when the server refuses it with the "other users have records" 409, shows the
 * reason and offers to archive instead. Any other error, including the retry 409, is rethrown.
 */
export async function deleteOrOfferArchive(
  remove: () => Promise<unknown>,
  archive: () => Promise<unknown>
) {
  try {
    await remove();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409 || !BLOCKED_MESSAGES.includes(error.message)) {
      throw error;
    }
    if (window.confirm(`${error.message}\n\nArchive it now?`)) await archive();
  }
}
