import { ApiError } from "../services/api.client";

/**
 * Runs a delete; when the server refuses it with 409 (other members still have records in the
 * group or category), shows the server's reason and offers to archive instead. Other errors are rethrown.
 */
export async function deleteOrOfferArchive(
  remove: () => Promise<unknown>,
  archive: () => Promise<unknown>
) {
  try {
    await remove();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    if (window.confirm(`${error.message}\n\nArchive it now?`)) await archive();
  }
}
