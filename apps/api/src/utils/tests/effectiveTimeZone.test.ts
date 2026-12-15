import { beforeEach, describe, expect, it } from "vitest";
import { prismaMock } from "../../tests/helpers/prismaMock.js";
import { resolveEffectiveTimeZone } from "../effectiveTimeZone.js";

describe("resolveEffectiveTimeZone", () => {
  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: "America/Mexico_City" } as never);
  });

  it("prefers the request zone and skips the profile lookup", async () => {
    await expect(resolveEffectiveTimeZone("u1", "Pacific/Tongatapu")).resolves.toBe("Pacific/Tongatapu");
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("falls back to the profile zone scoped to the user", async () => {
    await expect(resolveEffectiveTimeZone("u1")).resolves.toBe("America/Mexico_City");
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { id: "u1" }, select: { timeZone: true } });
  });

  it("falls back to UTC when the profile has no zone", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: null } as never);
    await expect(resolveEffectiveTimeZone("u1")).resolves.toBe("UTC");
  });
});
