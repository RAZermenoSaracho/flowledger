import { unlink } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../../db/prisma.js";

const localAvatarUrl = /^\/uploads\/avatars\/[^/\\]+$/;

/**
 * Deletes a user's previous locally stored avatar file after it was replaced.
 *
 * Only touches a file when `previousUrl` is a local avatar URL, its basename is prefixed with `${userId}-`, it resolves inside `uploadDir`, and no other user still references it. External URLs and anything else are left alone. A missing file is ignored; any other failure is logged by error code only and never thrown, so the caller's request still succeeds.
 */
export async function deletePreviousAvatar(
  userId: string,
  previousUrl: string | null | undefined,
  uploadDir: string
): Promise<void> {
  if (!previousUrl || !localAvatarUrl.test(previousUrl)) return;

  const filename = path.basename(previousUrl);
  if (!filename.startsWith(`${userId}-`)) return;

  const target = path.resolve(uploadDir, filename);
  if (!target.startsWith(path.resolve(uploadDir) + path.sep)) return;

  try {
    const stillReferenced = await prisma.user.count({
      where: { avatarUrl: previousUrl, id: { not: userId } }
    });
    if (stillReferenced > 0) return;

    await unlink(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    console.error("avatar cleanup failed", { code: code ?? "UNKNOWN" });
  }
}
