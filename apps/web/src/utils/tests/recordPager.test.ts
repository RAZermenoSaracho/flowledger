import { describe, expect, it } from "vitest";
import {
  MAX_PAGER_IDS,
  neighbourWindow,
  readRecordState,
  recordBackState,
  recordLinkState,
  withoutListViews
} from "../recordPager";

const location = { pathname: "/transactions", search: "?tab=transactions", state: { views: { t: { offset: 4 } } } };
const query = { view: "t", limit: 50 };

describe("recordLinkState", () => {
  it("snapshots a whole list", () => {
    const ids = ["a", "b"];
    expect(recordLinkState(location, ids, "b")).toEqual({
      from: "/transactions?tab=transactions",
      list: location.state,
      pager: { ids, offset: 0, total: 2, query: undefined }
    });
  });

  it("keeps a window's position in its list", () => {
    const { pager } = recordLinkState(location, ["c", "d"], "c", { offset: 2, total: 9, query });
    expect(pager).toEqual({ ids: ["c", "d"], offset: 2, total: 9, query });
  });

  it.each([0, 1500, 2999])("keeps a bounded slice of a long list around record %i", (index) => {
    const ids = Array.from({ length: 3000 }, (_, i) => `id-${i}`);
    const { pager } = recordLinkState(location, ids, `id-${index}`);
    expect(pager.ids).toHaveLength(MAX_PAGER_IDS);
    expect(pager.ids[index - pager.offset]).toBe(`id-${index}`);
    expect(pager.total).toBe(3000);
  });
});

describe("readRecordState", () => {
  it.each([null, undefined, {}, { from: "/x" }, { pager: {} }])("rejects %j", (state) => {
    expect(readRecordState(state)).toBeUndefined();
  });
});

describe("recordBackState", () => {
  it("moves a paginated list to the window the user ended on", () => {
    const state = { list: { views: { t: { offset: 0 }, other: { offset: 1 } } }, pager: { ids: [], offset: 50, total: 60, query } };
    expect(recordBackState(state)).toEqual({ views: { t: { offset: 50 }, other: { offset: 1 } } });
  });

  it("hands an unpaginated list its own state back", () => {
    const list = { views: {} };
    expect(recordBackState({ list, pager: { ids: [], offset: 0, total: 0 } })).toBe(list);
    expect(recordBackState(null)).toBeUndefined();
  });
});

describe("neighbourWindow", () => {
  const pager = { ids: Array.from({ length: 50 }, String), offset: 100, total: 300, query };

  it("re-reads ten rows next to either edge", () => {
    expect(neighbourWindow(pager, "next")).toEqual({ offset: 140, limit: 60 });
    expect(neighbourWindow(pager, "previous")).toEqual({ offset: 50, limit: 60 });
  });

  it("re-reads no more rows than are held", () => {
    const small = { ids: ["a", "b"], offset: 2, total: 30, query: { view: "t", limit: 2 } };
    expect(neighbourWindow(small, "next")).toEqual({ offset: 2, limit: 4 });
    expect(neighbourWindow(small, "previous")).toEqual({ offset: 0, limit: 4 });
  });

  it("never starts before the list and stays within the server's largest window", () => {
    expect(neighbourWindow({ ...pager, offset: 5 }, "previous")).toEqual({ offset: 0, limit: 15 });
    expect(neighbourWindow({ ...pager, query: { view: "t", limit: 500 } }, "next").limit).toBe(500);
  });
});

describe("withoutListViews", () => {
  it("drops only the saved views", () => {
    expect(withoutListViews({ from: "/a", views: {} })).toEqual({ from: "/a", views: undefined });
    expect(withoutListViews(null)).toBeNull();
  });
});
