import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { useListView, useRememberListView } from "../useListView";

function render(state?: unknown) {
  return renderHook(
    () => {
      const view = useListView("list");
      useRememberListView("list", { query: view.query, offset: 2 });
      return { view, location: useLocation() };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[{ pathname: "/x", state }]}>{children}</MemoryRouter>
      )
    }
  );
}

const domain = { type: "group" as const, id: "g", connector: "and" as const, children: [] };

describe("useListView", () => {
  it("saves the query and window in the history entry once the search bar reports", async () => {
    const { result } = render({ kept: true });
    expect(result.current.location.state).toEqual({ kept: true });

    act(() => result.current.view.setQuery({ domain }));

    await waitFor(() => expect(result.current.location.state).toHaveProperty("views"));
    expect(result.current.location.state).toEqual({ kept: true, views: { list: { query: { domain }, offset: 2 } } });
  });

  it("starts from the saved view and seeds the search bar with it", () => {
    const query = { domain, groupBy: ["type"], sort: [{ field: "name", direction: "asc" }] };
    const { result } = render({ views: { list: { query, offset: 6 } } });

    expect(result.current.view.initialOffset).toBe(6);
    expect(result.current.view.query).toEqual(query);
    expect(result.current.view.searchProps).toEqual({
      initialDomain: domain,
      initialGroupBy: ["type"],
      initialSort: query.sort[0]
    });
  });

  it("leaves the search bar's defaults alone without a saved view", () => {
    expect(render().result.current.view.searchProps).toEqual({});
  });
});
