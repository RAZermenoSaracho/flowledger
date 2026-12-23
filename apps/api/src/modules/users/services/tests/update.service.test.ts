import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  unlink: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn(), hash: vi.fn() }
}));

const bcrypt = (await import("bcryptjs")).default;
const { HttpError } = await import("../../../../utils/httpError.js");
const { hashRefreshToken } = await import("../../../auth/utils/tokens.js");
const { mkdir, unlink, writeFile } = await import("node:fs/promises");

const {
  maxAvatarBytes,
  updateEmail,
  updatePassword,
  updatePlan,
  updateProfile,
  updateSidebarSide,
  uploadAvatar,
  initTimeZone
} = await import("../update.service.js");

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

describe("updateProfile", () => {
  it("rejects a differing email without changing anything", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ email: "mine@example.com" } as never);
    prismaMock.user.update.mockClear();

    await expect(
      updateProfile("user-1", { name: "Ada", email: "new@example.com" })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("saves other fields when the email is unchanged, and never writes email", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ email: "mine@example.com" } as never);
    prismaMock.user.update.mockResolvedValue({} as never);

    await updateProfile("user-1", { name: "Ada", email: "mine@example.com" });

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { name: "Ada" }
    });
  });

  it("includes preferredCurrency when provided", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ email: "mine@example.com" } as never);
    prismaMock.user.update.mockResolvedValue({} as never);

    await updateProfile("user-1", {
      name: "Ada",
      email: "mine@example.com",
      preferredCurrency: "USD"
    });

    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: "Ada", preferredCurrency: "USD" } })
    );
  });
});

describe("initTimeZone", () => {
  it("writes only where the stored zone is null, so an existing zone is never overwritten", async () => {
    prismaMock.user.updateMany.mockResolvedValue({ count: 0 } as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ id: "user-1", timeZone: "Asia/Tokyo" } as never);

    const user = await initTimeZone("user-1", { timeZone: "UTC" });

    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { id: "user-1", timeZone: null },
      data: { timeZone: "UTC" }
    });
    expect(user.timeZone).toBe("Asia/Tokyo");
  });
});

describe("updateEmail", () => {
  const input = { email: "new@example.com", currentPassword: "pw" };

  function user(passwordHash: string | null = "stored-hash") {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ id: "user-1", passwordHash } as never);
    prismaMock.user.update.mockClear();
    prismaMock.refreshToken.updateMany.mockClear();
    prismaMock.$transaction.mockClear();
  }

  function expectNothingChanged() {
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  }

  it("rejects a password-less account with a 400", async () => {
    user(null);

    await expect(updateEmail("user-1", input)).rejects.toMatchObject({ statusCode: 400 });
    expectNothingChanged();
  });

  it("rejects a wrong password with a 400", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

    await expect(updateEmail("user-1", input)).rejects.toThrow("Current password is incorrect");
    expectNothingChanged();
  });

  it("returns a 409 when another account has the email in any letter case", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    prismaMock.user.findFirst.mockResolvedValue({ id: "other" } as never);

    await expect(updateEmail("user-1", input)).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: { equals: "new@example.com", mode: "insensitive" },
          id: { not: "user-1" }
        }
      })
    );
    expectNothingChanged();
  });

  it("maps a database email unique violation to a 409", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" })
    );

    await expect(updateEmail("user-1", input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("updates the email and revokes other sessions in one transaction, keeping this device", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.$transaction.mockResolvedValue([{ id: "user-1", email: input.email }, { count: 2 }] as never);

    const updated = await updateEmail("user-1", input, "this-device-token");

    expect(updated).toEqual({ id: "user-1", email: input.email });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { email: input.email }
    });
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        revokedAt: null,
        tokenHash: { not: expect.any(String) }
      },
      data: { revokedAt: expect.any(Date) }
    });
  });

  it("returns a 409 when a concurrent change takes the email first", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" })
    );

    await expect(updateEmail("user-1", input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("revokes every session when no refresh cookie identifies this device", async () => {
    user();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.$transaction.mockResolvedValue([{ id: "user-1" }, { count: 2 }] as never);

    await updateEmail("user-1", input);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) }
    });
  });
});

describe("uploadAvatar", () => {
  it("throws a 400 when no filename is given", async () => {
    await expect(
      uploadAvatar("user-1", { data: pngBytes })
    ).rejects.toThrow("Avatar image file is required");
  });

  it("throws a 400 for an unsupported content type", async () => {
    await expect(
      uploadAvatar("user-1", { filename: "a.bmp", contentType: "image/bmp", data: pngBytes })
    ).rejects.toThrow("Avatar must be a JPG, PNG, WebP, or GIF image");
  });

  it("throws a 400 for an empty file", async () => {
    await expect(
      uploadAvatar("user-1", { filename: "a.png", contentType: "image/png", data: Buffer.alloc(0) })
    ).rejects.toThrow("Avatar must be between 1 byte and 2 MB");
  });

  it("throws a 400 for a file over the max size", async () => {
    await expect(
      uploadAvatar("user-1", {
        filename: "a.png",
        contentType: "image/png",
        data: Buffer.alloc(maxAvatarBytes + 1)
      })
    ).rejects.toThrow("Avatar must be between 1 byte and 2 MB");
  });

  it("throws a 400 when the file content doesn't match the claimed type", async () => {
    await expect(
      uploadAvatar("user-1", {
        filename: "a.png",
        contentType: "image/png",
        data: Buffer.from("not a real png")
      })
    ).rejects.toThrow("Avatar file content is not a supported image");
  });

  it("writes the file and updates avatarUrl on success", async () => {
    prismaMock.user.update.mockResolvedValue({
      avatarUrl: "/uploads/avatars/x.png"
    } as never);

    const result = await uploadAvatar("user-1", {
      filename: "a.png",
      contentType: "image/png",
      data: pngBytes
    });

    expect(mkdir).toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalled();
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          avatarUrl: expect.stringMatching(/^\/uploads\/avatars\/user-1-\d+\.png$/)
        })
      })
    );
    expect(result.avatarUrl).toBe("/uploads/avatars/x.png");
  });

  describe("previous avatar cleanup", () => {
    const upload = () =>
      uploadAvatar("user-1", { filename: "a.png", contentType: "image/png", data: pngBytes });
    const previous = (avatarUrl: string | null) =>
      prismaMock.user.findUnique.mockResolvedValue({ avatarUrl } as never);

    beforeEach(() => {
      vi.mocked(unlink).mockReset().mockResolvedValue(undefined);
      prismaMock.user.count.mockReset().mockResolvedValue(0 as never);
      prismaMock.user.update.mockResolvedValue({ avatarUrl: "/uploads/avatars/new" } as never);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    it("deletes the replaced file after the database update", async () => {
      previous("/uploads/avatars/user-1-1.png");

      await upload();

      expect(unlink).toHaveBeenCalledTimes(1);
      expect(vi.mocked(unlink).mock.calls[0]![0]).toMatch(/user-1-1\.png$/);
    });

    it.each([
      ["an external URL", "https://lh3.googleusercontent.com/a/pic"],
      ["a traversal value", "/uploads/avatars/../../.env"],
      ["another user's filename", "/uploads/avatars/user-2-1.png"]
    ])("leaves %s untouched", async (_label, url) => {
      previous(url);

      await upload();

      expect(unlink).not.toHaveBeenCalled();
    });

    it("leaves a file still referenced by another user", async () => {
      previous("/uploads/avatars/user-1-1.png");
      prismaMock.user.count.mockResolvedValue(1 as never);

      await upload();

      expect(unlink).not.toHaveBeenCalled();
    });

    it("does not fail the request when unlink fails", async () => {
      previous("/uploads/avatars/user-1-1.png");
      vi.mocked(unlink).mockRejectedValue(Object.assign(new Error("x"), { code: "EACCES" }));

      await expect(upload()).resolves.toMatchObject({ avatarUrl: "/uploads/avatars/new" });
    });
  });
});

describe("updatePassword", () => {
  const input = {
    currentPassword: "correct",
    newPassword: "newpassword",
    confirmPassword: "newpassword"
  };

  it("throws a 400 HttpError when the current password is wrong and touches neither password nor tokens", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      passwordHash: "hash"
    } as never);
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

    const error = await updatePassword("user-1", { ...input, currentPassword: "wrong" }).catch(
      (caught) => caught
    );

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 400, message: "Current password is incorrect" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("throws a 400 for a Google-only account with no password set", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      passwordHash: null
    } as never);

    await expect(updatePassword("user-1", input)).rejects.toMatchObject({ statusCode: 400 });
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("stores the new hash and revokes every other live token in one transaction", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      passwordHash: "hash"
    } as never);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    vi.mocked(bcrypt.hash).mockResolvedValue("new-hash" as never);

    await updatePassword("user-1", input, "current-plaintext");

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { passwordHash: "new-hash" }
    });
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        revokedAt: null,
        tokenHash: { not: hashRefreshToken("current-plaintext") }
      },
      data: { revokedAt: expect.any(Date) }
    });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prismaMock.$transaction).mock.calls[0]![0]).toHaveLength(2);
  });

  it("revokes all of the user's live tokens when there is no current token", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      passwordHash: "hash"
    } as never);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    vi.mocked(bcrypt.hash).mockResolvedValue("new-hash" as never);

    await updatePassword("user-1", input);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) }
    });
  });
});

describe("updatePassword with revokeAccess", () => {
  const input = { currentPassword: "correct", newPassword: "newpassword", confirmPassword: "newpassword", revokeAccess: true };
  const activeOfUser = { where: { userId: "user-1", revokedAt: null }, data: { revokedAt: expect.any(Date) } };

  beforeEach(() => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ passwordHash: "hash" } as never);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    vi.mocked(bcrypt.hash).mockResolvedValue("new-hash" as never);
    prismaMock.$transaction.mockClear();
    prismaMock.apiKey.updateMany.mockClear();
    prismaMock.oAuthGrant.updateMany.mockClear();
  });

  it("revokes the user's API keys and OAuth grants in the password transaction", async () => {
    await updatePassword("user-1", input);

    expect(prismaMock.apiKey.updateMany).toHaveBeenCalledWith(activeOfUser);
    expect(prismaMock.oAuthGrant.updateMany).toHaveBeenCalledWith(activeOfUser);
    expect(vi.mocked(prismaMock.$transaction).mock.calls[0]![0]).toHaveLength(4);
  });

  it.each([undefined, false])("leaves keys and grants alone when revokeAccess is %s", async (revokeAccess) => {
    await updatePassword("user-1", { ...input, revokeAccess });

    expect(prismaMock.apiKey.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.oAuthGrant.updateMany).not.toHaveBeenCalled();
  });

  it("revokes nothing when the current password is wrong", async () => {
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

    await expect(updatePassword("user-1", input)).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.apiKey.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.oAuthGrant.updateMany).not.toHaveBeenCalled();
  });
});

describe("updatePlan", () => {
  it("updates the user's plan type", async () => {
    prismaMock.user.update.mockResolvedValue({} as never);

    await updatePlan("user-1", { planType: "flowledger_one" });

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { planType: "flowledger_one" }
    });
  });
});

describe("updateSidebarSide", () => {
  it("updates the mobile sidebar side", async () => {
    prismaMock.user.update.mockResolvedValue({} as never);

    await updateSidebarSide("user-1", { mobileSidebarSide: "right" });

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { mobileSidebarSide: "right" }
    });
  });
});

describe("profile nickname", () => {
  it.each(["Sunny", null])("writes nickname %j including explicit clears", async (nickname) => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ email: "a@b.com" } as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    await updateProfile("u1", { name: "Ada", email: "a@b.com", nickname });
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { name: "Ada", nickname } });
  });
});
