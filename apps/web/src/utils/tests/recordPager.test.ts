import type { PagerSnapshot } from "../../types/recordPager.types";
import { describe, expect, it } from "vitest";
import {
  MAX_PAGER_IDS,
  fetchNeighbours, neighbourWindow,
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

/** Every record id met stepping one way while `change` edits the server list after each visit. */
async function walk(options: {
  list: string[];
  limit: number;
  offset: number;
  step: "next" | "previous";
  change: (list: string[], current: string, visit: number) => void;
  group?: (id: string) => number;
}) {
  const { list, limit, step, change, group } = options;
  const shown = (ids: string[]) => (group ? [...ids].sort((a, b) => group(a) - group(b)) : ids);
  const ids = shown(list.slice(options.offset, options.offset + limit));
  let pager: PagerSnapshot = { ids, offset: options.offset, total: list.length, query: { view: "t", limit } };
  let index = step === "next" ? 0 : ids.length - 1;
  const seen = [ids[index]!];
  for (let visit = 0; visit < 500; visit += 1) {
    change(list, seen[seen.length - 1]!, visit);
    index += step === "next" ? 1 : -1;
    if (pager.ids[index] === undefined) {
      if (step === "next" ? pager.offset + pager.ids.length >= pager.total : pager.offset <= 0) break;
      const found = await fetchNeighbours(pager, step, async (_query, offset, size) => {
        const rows = list.slice(offset, offset + size);
        return { ids: shown(rows), serverIds: rows, total: list.length };
      });
      if (found.ids.length === 0) break;
      pager = { ...pager, ...found };
      index = step === "next" ? 0 : found.ids.length - 1;
    }
    seen.push(pager.ids[index]!);
  }
  return seen;
}

const numbered = (count: number, prefix = "r") => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

describe("fetchNeighbours while the list changes", () => {
  const categorize = (list: string[], current: string) => void list.splice(list.indexOf(current), 1);
  const byThirds = (id: string) => Number(id.slice(1)) % 3;

  it.each([
    ["plain", 50, undefined],
    ["grouped", 20, byThirds]
  ])("visits every record categorizing backwards (%s, pages of %i)", async (_name, limit, group) => {
    const seen = await walk({ list: numbered(200), limit, offset: 200 - limit, step: "previous", change: categorize, group });
    expect(seen).toHaveLength(200);
    expect(new Set(seen).size).toBe(200);
  });

  it("does not turn back when rows were added above the held window", async () => {
    const seen = await walk({
      list: numbered(200),
      limit: 20,
      offset: 100,
      step: "next",
      change: (list, _current, visit) => void (visit === 0 && list.unshift(...numbered(15, "n")))
    });
    expect(seen).toEqual(numbered(200).slice(100));
  });

  it.each([1, 9, 10, 20])("goes on forwards when %i new rows fill the next window (pages of 9)", async (added) => {
    const seen = await walk({
      list: numbered(200),
      limit: 9,
      offset: 99,
      step: "next",
      change: (list, _current, visit) => void (visit === 0 && list.unshift(...numbered(added, "n")))
    });
    expect(seen.filter((id) => id.startsWith("r"))).toEqual(expect.arrayContaining(numbered(200).slice(99)));
  });

  it.each([14, 15, 18])("reads on when %i rows were added above and 20 removed further down", async (added) => {
    const seen = await walk({
      list: numbered(100),
      limit: 20,
      offset: 20,
      step: "next",
      change: (list, _current, visit) => {
        if (visit !== 0) return;
        list.unshift(...numbered(added, "n"));
        list.splice(added + 60, 20);
      }
    });
    expect(seen.slice(0, 21)).toEqual(numbered(41).slice(20));
    expect(seen).toEqual(expect.arrayContaining(numbered(100).slice(80)));
  });

  it("goes on backwards in a grouped list after rows above were removed", async () => {
    const seen = await walk({
      list: numbered(200),
      limit: 5,
      offset: 100,
      step: "previous",
      change: (list, _current, visit) => void (visit === 0 && list.splice(0, 5)),
      group: byThirds
    });
    expect(new Set(seen)).toEqual(new Set(numbered(105).slice(5)));
  });
});
