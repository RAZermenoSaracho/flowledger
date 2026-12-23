import { describe, expect, it } from "vitest";
import { recordBackState, recordLinkState, withoutListViews } from "../recordPager";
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

  it("does not survive into the state of a record opened later", () => {
    const list = { pathname: "/groups", search: "", state: discardState("/groups/g") };
    const record = recordLinkState(list, ["g"], "g");

    expect(discardsDraftOf("/groups/g", recordBackState(record))).toBe(false);
    const view = { ...record, pager: { ...record.pager, query: { view: "v", limit: 2 } } };
    expect(discardsDraftOf("/groups/g", recordBackState(view))).toBe(false);
    expect(discardsDraftOf("/groups/g", withoutListViews(list.state))).toBe(false);
  });
});
