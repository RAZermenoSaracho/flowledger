import { act, render as renderTree, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { useHistoryState, useListView, useRememberListView } from "../useListView";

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

  it("does not undo a navigation that has not rendered yet when the view is written", async () => {
    let redirect = () => {};
    function Page() {
      const location = useLocation();
      const navigate = useNavigate();
      redirect = () => void navigate("/y");
      useRememberListView("list", { offset: 2 });
      return <p>{location.pathname}</p>;
    }
    // From Node's check phase the due timer runs before React's scheduled render.
    await new Promise((resolve) => setImmediate(resolve));
    renderTree(
      <MemoryRouter initialEntries={["/x"]}>
        <Page />
      </MemoryRouter>
    );
    // Outside act, React schedules the navigation as it does in a browser.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      redirect();
      // A loaded machine: the write is due before React renders the redirect.
      const until = Date.now() + 20;
      while (Date.now() < until);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.getByText("/y")).toBeInTheDocument();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });
});

describe("useRememberListView with a stale URL parameter", () => {
  it("drops it in the write that saves the search, keeping the others", async () => {
    const query = { domain };
    const { result } = renderHook(
      () => {
        useRememberListView("list", { query, offset: 0 }, "filters");
        return useLocation();
      },
      { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/x?tab=a&filters=b"]}>{children}</MemoryRouter> }
    );

    await waitFor(() => expect(result.current.search).toBe("?tab=a"));
    expect(result.current.state).toMatchObject({ views: { list: { offset: 0 } } });
  });
});

describe("useHistoryState", () => {
  const read = (state?: unknown) =>
    renderHook(
      () => ({ page: useHistoryState("page", { mode: "net" }), location: useLocation() }),
      { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[{ pathname: "/x", state }]}>{children}</MemoryRouter> }
    );

  it("starts from the entry's saved state, and writes changes to it", async () => {
    const fresh = read();
    expect(fresh.result.current.page[2]).toBe(false);
    act(() => fresh.result.current.page[1]({ mode: "gross" }));
    await waitFor(() => expect(fresh.result.current.location.state).toEqual({ views: { page: { mode: "gross" } } }));

    const returned = read(fresh.result.current.location.state);

    expect([returned.result.current.page[0], returned.result.current.page[2]]).toEqual([{ mode: "gross" }, true]);
  });

  it("ignores state another user left", () => {
    expect(read({ owner: "someone-else", views: { page: { mode: "gross" } } }).result.current.page[0]).toEqual({ mode: "net" });
  });
});
