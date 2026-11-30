import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { deletePushSubscription } from "../delete.service.js";

describe("deletePushSubscription", () => {
  it("scopes the delete to the caller's own endpoint", async () => {
    await deletePushSubscription("user-1", "https://push.example/1");

    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", endpoint: "https://push.example/1" }
    });
  });
});
