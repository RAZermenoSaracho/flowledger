import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { RecordPagerConfig } from "../../types/recordPager.types";
import { useRecordPager } from "../useRecordPager";

function render(id: string, pager: unknown, fetchWindow?: RecordPagerConfig["fetchWindow"], guard?: (go: () => void) => void) {
  return renderHook(
    () => ({
      pager: useRecordPager({ id, path: (next) => `/r/${next}`, fetchWindow }, guard),
      location: useLocation()
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[{ pathname: `/r/${id}`, search: "?tab=x&other=1", state: pager ? { pager, views: { related: { offset: 4 } } } : null }]}>
          {children}
        </MemoryRouter>
      )
    }
  );
}

const snapshot = { ids: ["c", "d"], offset: 2, total: 6, query: { view: "v", limit: 2 } };

describe("useRecordPager", () => {
  it.each([null, { ids: ["z"], offset: 0, total: 1 }])("offers nothing without a list holding the record", (pager) => {
    expect(render("c", pager).result.current.pager).toBeNull();
  });

  it("steps inside the held ids, keeping the tab", async () => {
    const { result } = render("c", snapshot);
    await act(() => result.current.pager!.step("next"));
    expect(result.current.location.pathname).toBe("/r/d");
    expect(result.current.location.search).toBe("?tab=x");
    expect(result.current.location.state).toMatchObject({ focus: "next" });
    expect((result.current.location.state as { views?: unknown }).views).toBeUndefined();
  });

  it("fetches the preceding window at the first held id and places it", async () => {
    const fetchWindow = vi.fn().mockResolvedValue({ ids: ["a", "b", "c", "d"], total: 6 });
    const { result } = render("c", snapshot, fetchWindow);
    await act(() => result.current.pager!.step("previous"));
    expect(fetchWindow).toHaveBeenCalledWith(snapshot.query, 0, 4);
    expect(result.current.location.pathname).toBe("/r/b");
    expect(result.current.location.state).toMatchObject({ pager: { ids: ["a", "b"], offset: 0, total: 6 } });
  });

  it("cannot pass the edge of a list it cannot fetch", () => {
    const { result } = render("d", { ids: ["c", "d"], offset: 0, total: 6 });
    expect(result.current.pager).toMatchObject({ position: 2, hasNext: false, hasPrevious: true });
  });

  it("leaves the navigation to the guard", async () => {
    const guard = vi.fn();
    const { result } = render("c", snapshot, undefined, guard);
    await act(() => result.current.pager!.step("next"));
    expect(result.current.location.pathname).toBe("/r/c");
    act(() => guard.mock.calls[0]![0]());
    expect(result.current.location.pathname).toBe("/r/d");
  });

  it.each([
    ["a", "previous", "c"],
    ["c", "next", "a"]
  ] as const)("wraps a whole list it cannot fetch from %s going %s", async (id, direction, to) => {
    const fetchWindow = vi.fn();
    const { result } = render(id, { ids: ["a", "b", "c"], offset: 0, total: 3 }, fetchWindow);
    await act(() => result.current.pager!.step(direction));
    expect(result.current.location.pathname).toBe(`/r/${to}`);
    expect(fetchWindow).not.toHaveBeenCalled();
  });

  it("wraps between the two records of a list of two", () => {
    const { result } = render("a", { ids: ["a", "b"], offset: 0, total: 2 });
    expect(result.current.pager).toMatchObject({ hasPrevious: true, hasNext: true });
  });

  it("offers no step in a list of one", () => {
    const { result } = render("a", { ids: ["a"], offset: 0, total: 1 }, vi.fn());
    expect(result.current.pager).toMatchObject({ hasPrevious: false, hasNext: false });
  });

  it("does not wrap a truncated list it cannot fetch", () => {
    const { result } = render("d", { ids: ["c", "d"], offset: 4, total: 6 });
    expect(result.current.pager).toMatchObject({ position: 6, hasNext: false });
  });

  it("opens the last page's last record from the first, dropping the passed-over warning", async () => {
    const fetchWindow = vi.fn().mockResolvedValue({ ids: ["e", "f"], total: 6 });
    const { result } = render("a", { ...snapshot, ids: ["a", "b"], offset: 0, unverified: true }, fetchWindow);
    await act(() => result.current.pager!.step("previous"));
    expect(fetchWindow.mock.calls).toEqual([[snapshot.query, 4, 2]]);
    expect(result.current.location.pathname).toBe("/r/f");
    expect(result.current.location.state).toMatchObject({ pager: { ids: ["e", "f"], offset: 4, total: 6 } });
    expect((result.current.location.state as { pager: { unverified?: boolean } }).pager.unverified).toBeFalsy();
  });

  it("opens the first page's first record from the last", async () => {
    const fetchWindow = vi.fn().mockResolvedValue({ ids: ["a", "b"], total: 6 });
    const { result } = render("f", { ...snapshot, ids: ["e", "f"], offset: 4 }, fetchWindow);
    await act(() => result.current.pager!.step("next"));
    expect(fetchWindow.mock.calls).toEqual([[snapshot.query, 0, 2]]);
    expect(result.current.location.pathname).toBe("/r/a");
    expect(result.current.location.state).toMatchObject({ pager: { offset: 0, total: 6 } });
  });

  it("stays when the list keeps changing under the search for its end", async () => {
    let total = 6;
    const fetchWindow = vi.fn(async () => ({ ids: ["x", "y"], total: (total += 4) }));
    const { result } = render("a", { ...snapshot, ids: ["a", "b"], offset: 0 }, fetchWindow);
    await act(() => result.current.pager!.step("previous"));
    expect(fetchWindow).toHaveBeenCalledTimes(2);
    expect(result.current.location.pathname).toBe("/r/a");
    expect(result.current.pager!.error).toBe("Could not load the previous record.");
  });

  it.each([
    ["added", ["a", "b", "c", "d"], "previous", "d"],
    ["removed", ["b", "c"], "next", "b"]
  ] as const)("fetches a one-window list when it wraps, after a record was %s", async (_change, ids, direction, to) => {
    const fetchWindow = vi.fn().mockResolvedValue({ ids: [...ids], total: ids.length });
    const at = direction === "next" ? "c" : "a";
    const { result } = render(at, { ids: ["a", "b", "c"], offset: 0, total: 3, query: { view: "v", limit: 50 } }, fetchWindow);
    await act(() => result.current.pager!.step(direction));
    expect(fetchWindow).toHaveBeenCalledTimes(1);
    expect(result.current.location.pathname).toBe(`/r/${to}`);
    expect(result.current.location.state).toMatchObject({ pager: { total: ids.length } });
  });

  it("keeps the passed-over warning when an emptied neighbour fetch leads to a wrap", async () => {
    // Every held record and all earlier ones left, so nothing proves what the step passed.
    const fetchWindow = vi.fn(async (_query, offset: number) => ({ ids: offset === 0 ? [] : ["y", "z"], total: 4 }));
    fetchWindow.mockResolvedValueOnce({ ids: [], total: 4 });
    fetchWindow.mockResolvedValueOnce({ ids: [], total: 4 });
    const { result } = render("c", snapshot, fetchWindow);
    await act(() => result.current.pager!.step("previous"));
    expect(result.current.location.pathname).toBe("/r/z");
    expect(result.current.location.state).toMatchObject({ pager: { unverified: true } });
  });
});
