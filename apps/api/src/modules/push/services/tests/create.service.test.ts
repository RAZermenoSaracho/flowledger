import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { upsertPushSubscription } from "../create.service.js";

describe("upsertPushSubscription", () => {
  it("upserts by endpoint and re-binds it to the caller", async () => {
    prismaMock.pushSubscription.upsert.mockResolvedValue({ id: "s1" } as never);
    prismaMock.pushSubscription.findMany.mockResolvedValue([]);

    await upsertPushSubscription("user-2", {
      endpoint: "https://push.example/1",
      keys: { p256dh: "k", auth: "a" },
      userAgent: "UA"
    });

    expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { endpoint: "https://push.example/1" },
        update: { userId: "user-2", p256dh: "k", auth: "a", userAgent: "UA", createdAt: expect.any(Date) }
      })
    );
    expect(prismaMock.pushSubscription.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the user's oldest subscriptions beyond the cap", async () => {
    prismaMock.pushSubscription.upsert.mockResolvedValue({ id: "s1" } as never);
    prismaMock.pushSubscription.findMany.mockResolvedValue([{ id: "old-1" }, { id: "old-2" }] as never);

    await upsertPushSubscription("user-2", {
      endpoint: "https://push.example/1",
      keys: { p256dh: "k", auth: "a" }
    });

    expect(prismaMock.pushSubscription.findMany).toHaveBeenCalledWith({
      where: { userId: "user-2" },
      orderBy: { createdAt: "desc" },
      skip: 10,
      select: { id: true }
    });
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["old-1", "old-2"] } }
    });
  });
});
