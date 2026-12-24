import { describe, expect, it } from "vitest";
import type { Group } from "../../../../types/groups.types";
import { isGroupAdmin } from "../groupRoles";

const group = {
  members: [
    { userId: "a", role: "admin" },
    { userId: "m", role: "member" }
  ]
} as Group;

describe("isGroupAdmin", () => {
  it("is true only for an admin member", () => {
    expect(isGroupAdmin(group, "a")).toBe(true);
    expect(isGroupAdmin(group, "m")).toBe(false);
    expect(isGroupAdmin(group, "other")).toBe(false);
    expect(isGroupAdmin(group, undefined)).toBe(false);
  });
});
