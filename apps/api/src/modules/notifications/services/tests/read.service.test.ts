import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { countUnreadNotifications, listNotifications } from "../read.service.js";

describe("listNotifications", () => {
  it("fetches the user's 50 most recent notifications, newest first", async () => {
    prismaMock.notification.findMany.mockResolvedValue([]);

    expect(await listNotifications("user-1")).toEqual([]);

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: { createdAt: "desc" },
      take: 50
    });
  });
});

describe("listNotifications sender labels", () => {
  const row = (id: string, message: string, senderUserId: string | null) => ({ id, message, senderUserId });
  const sender = (identityVisibility: "username_only" | "username_and_name") => ({
    id: "s1", username: "ana", nickname: null, name: "Ana Real", identityVisibility
  });

  it("renders the sender's current label, so a switch to username-only hides the name", async () => {
    prismaMock.notification.findMany.mockResolvedValue([row("n1", "{sender} proposed $5.", "s1")] as never);
    prismaMock.user.findMany.mockResolvedValue([sender("username_and_name")] as never);
    expect((await listNotifications("u"))[0]?.message).toBe("Ana Real (@ana) proposed $5.");

    prismaMock.user.findMany.mockResolvedValue([sender("username_only")] as never);
    const [after] = await listNotifications("u");
    expect(after?.message).toBe("@ana proposed $5.");
    expect(after).not.toHaveProperty("senderUserId");
  });

  it("loads all senders in one query and leaves rows without a sender untouched", async () => {
    prismaMock.notification.findMany.mockResolvedValue([
      row("n1", "{sender} a", "s1"), row("n2", "{sender} b", "s1"), row("n3", "Ana Old (@ana) legacy", null)
    ] as never);
    prismaMock.user.findMany.mockResolvedValue([sender("username_only")] as never);
    const rows = await listNotifications("u");
    expect(rows.map((r) => r.message)).toEqual(["@ana a", "@ana b", "Ana Old (@ana) legacy"]);
    expect(prismaMock.user.findMany).toHaveBeenCalledTimes(1);
  });

  it("renders a deleted sender as Someone and skips the user query when no row has a sender", async () => {
    prismaMock.notification.findMany.mockResolvedValue([row("n1", "{sender} left", null)] as never);
    expect((await listNotifications("u"))[0]?.message).toBe("Someone left");
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });
});

describe("countUnreadNotifications", () => {
  it("counts unread notifications for the user", async () => {
    prismaMock.notification.count.mockResolvedValue(3);

    expect(await countUnreadNotifications("user-1")).toBe(3);
    expect(prismaMock.notification.count).toHaveBeenCalledWith({
      where: { userId: "user-1", readAt: null }
    });
  });
});
