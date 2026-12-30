import { startTransition, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, type Location } from "react-router-dom";
import type { SearchBarQuery } from "../components/SearchBar";
import type { ListViewState } from "../types/recordPager.types";
import { historyOwner, ownedState } from "../utils/recordPager";
import { structuralEqual } from "../utils/structuralEqual";

function savedViews<T = ListViewState>(state: unknown) {
  return ownedState<{ views?: Record<string, T> }>(state)?.views;
}

/**
 * The SearchBar query of the list named `key`, starting from the one saved in this history entry.
 * `searchProps` seeds a (re)mounted `<SearchBar>` with that query; spread it after the page's own
 * defaults. `initialOffset` seeds `usePagination`. Pair with {@link useRememberListView}.
 */
export function useListView(key: string) {
  const location = useLocation();
  const [saved] = useState(() => savedViews(location.state)?.[key]);
  const [query, setQuery] = useState<SearchBarQuery>(saved?.query ?? {});
  const sort = query.sort?.[0];
  const searchProps = {
    ...(query.domain ? { initialDomain: query.domain, initialGroupBy: query.groupBy } : {}),
    ...(sort ? { initialSort: sort } : {})
  };
  return { query, setQuery, searchProps, initialOffset: saved?.offset };
}

/**
 * Keeps a list's search and page window in its own history entry, so returning to it restores them. `staleParam` names a
 * URL parameter the search no longer matches, dropped in the same write.
 */
export function useRememberListView(key: string, { query, offset }: ListViewState, staleParam?: string) {
  // A SearchBar has not reported yet while the query has no domain.
  const ready = !query || Boolean(query.domain);
  const view = useMemo(() => ({ query, offset }), [query, offset]);
  useRememberView(key, ready ? view : undefined, staleParam);
}

/**
 * State of the page named `key` that lives in its history entry: going back to the entry, or following a back link that
 * carries it, restores it. `restored` says it came from there. `initial` is used otherwise.
 */
export function useHistoryState<T>(key: string, initial: T) {
  const location = useLocation();
  const [saved] = useState(() => savedViews<T>(location.state)?.[key]);
  const [value, setValue] = useState<T>(saved ?? initial);
  useRememberView(key, value);
  return [value, setValue, saved !== undefined] as const;
}

/** Writes `view`, once defined, to the current history entry. Call once per page: two writers would undo each other. */
function useRememberView<T>(key: string, view: T | undefined, staleParam?: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ location: Location; view: T }>();

  useEffect(() => {
    if (view === undefined) return;
    // In a transition, like the router's own updates: a redirect or tab change still waiting to
    // render then renders together with this, and wins over the write below.
    startTransition(() => setPending({ location, view }));
  }, [view, location]);

  useEffect(() => {
    if (pending?.location !== location) return;
    const params = new URLSearchParams(location.search);
    const stale = Boolean(staleParam && params.has(staleParam));
    if (!stale && structuralEqual(savedViews(location.state)?.[key], pending.view)) return;
    if (stale) params.delete(staleParam!);
    navigate(stale ? { ...location, search: params.toString() } : location, {
      replace: true,
      state: { ...ownedState(location.state), owner: historyOwner(), views: { ...savedViews(location.state), [key]: pending.view } }
    });
  }, [pending, key, location, navigate, staleParam]);
}
