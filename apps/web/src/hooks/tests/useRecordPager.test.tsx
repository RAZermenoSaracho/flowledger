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
    expect(fetchWindow).toHaveBeenCalledWith(snapshot.query, 0, 12);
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
});
