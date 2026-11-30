import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { upsertPushSubscription } from "../create.service.js";

describe("upsertPushSubscription", () => {
  it("upserts by endpoint and re-binds it to the caller", async () => {
    prismaMock.pushSubscription.upsert.mockResolvedValue({ id: "s1" } as never);

    await upsertPushSubscription("user-2", {
      endpoint: "https://push.example/1",
      keys: { p256dh: "k", auth: "a" },
      userAgent: "UA"
    });

    expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { endpoint: "https://push.example/1" },
        update: { userId: "user-2", p256dh: "k", auth: "a", userAgent: "UA" }
      })
    );
  });
});
