import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("node:fs/promises", () => ({ unlink: vi.fn() }));

const { unlink } = await import("node:fs/promises");
const { deletePreviousAvatar } = await import("../avatarFile.js");

const dir = path.resolve("/srv/uploads/avatars");

describe("deletePreviousAvatar", () => {
  beforeEach(() => {
    vi.mocked(unlink).mockReset().mockResolvedValue(undefined);
    prismaMock.user.count.mockReset().mockResolvedValue(0 as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("deletes the user's own previous file", async () => {
    await deletePreviousAvatar("u1", "/uploads/avatars/u1-1.png", dir);

    expect(unlink).toHaveBeenCalledWith(path.join(dir, "u1-1.png"));
    expect(prismaMock.user.count).toHaveBeenCalledWith({
      where: { avatarUrl: "/uploads/avatars/u1-1.png", id: { not: "u1" } }
    });
  });

  it.each([
    ["null", null],
    ["an external URL", "https://lh3.googleusercontent.com/a/pic"],
    ["a traversal value", "/uploads/avatars/../../.env"],
    ["a nested path", "/uploads/avatars/sub/u1-1.png"],
    ["a backslash path", "/uploads/avatars/..\\u1-1.png"],
    ["another user's file", "/uploads/avatars/u2-1.png"],
    ["a prefix-only match", "/uploads/avatars/u10-1.png"]
  ])("never touches %s", async (_label, url) => {
    await deletePreviousAvatar("u1", url, dir);

    expect(unlink).not.toHaveBeenCalled();
  });

  it("keeps a file another user still references", async () => {
    prismaMock.user.count.mockResolvedValue(1 as never);

    await deletePreviousAvatar("u1", "/uploads/avatars/u1-1.png", dir);

    expect(unlink).not.toHaveBeenCalled();
  });

  it("ignores a missing file silently", async () => {
    vi.mocked(unlink).mockRejectedValue(Object.assign(new Error("gone"), { code: "ENOENT" }));

    await expect(deletePreviousAvatar("u1", "/uploads/avatars/u1-1.png", dir)).resolves.toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs only the error code on other failures and does not throw", async () => {
    vi.mocked(unlink).mockRejectedValue(
      Object.assign(new Error("denied /srv/uploads/avatars/u1-1.png"), { code: "EACCES" })
    );

    await expect(deletePreviousAvatar("u1", "/uploads/avatars/u1-1.png", dir)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("avatar cleanup failed", { code: "EACCES" });
  });
});
