import { describe, expect, it } from "vitest";
import { matchesWhere } from "../../../../utils/searchDomain";
import type { GroupMember } from "../../../../types/groups.types";
import { memberSearchFields, toMemberSearchRow } from "../memberSearchFields";

const member = {
  id: "m1",
  groupId: "g",
  userId: "u",
  role: "admin",
  user: { id: "u", username: "jane", nickname: "JJ", displayName: "Jane Doe" }
} as GroupMember;

describe("toMemberSearchRow", () => {
  it("flattens identity and role", () => {
    expect(toMemberSearchRow(member)).toEqual({ name: "JJ Jane Doe", username: "jane", role: "admin" });
  });

  it("leaves the name empty when no nickname or display name is shared", () => {
    const bare = { ...member, user: { ...member.user, nickname: null, displayName: null } } as GroupMember;
    expect(toMemberSearchRow(bare).name).toBe("");
  });
});

describe("memberSearchFields", () => {
  it("offers search and role", () => {
    expect(memberSearchFields.map((field) => field.name)).toEqual(["search", "role"]);
    expect(matchesWhere(toMemberSearchRow(member), undefined)).toBe(true);
  });
});
