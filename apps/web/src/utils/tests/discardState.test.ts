import { describe, expect, it } from "vitest";
import { discardState, discardsDraftOf } from "../discardState";

describe("discardState", () => {
  it("keeps the given state and settles only the draft of the named path", () => {
    const state = discardState("/a", { list: 1 });

    expect(state).toEqual({ list: 1, discard: "/a" });
    expect(discardsDraftOf("/a", state)).toBe(true);
    expect(discardsDraftOf("/b", state)).toBe(false);
    expect(discardsDraftOf("/a", discardState("/a"))).toBe(true);
    expect(discardsDraftOf("/a", null)).toBe(false);
  });
});
