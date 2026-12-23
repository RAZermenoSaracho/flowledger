import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { SearchBarQuery } from "../components/SearchBar";
import type { ListViewState } from "../types/recordPager.types";
import { historyOwner, ownedState } from "../utils/recordPager";
import { structuralEqual } from "../utils/structuralEqual";

function savedViews(state: unknown) {
  return ownedState<{ views?: Record<string, ListViewState> }>(state)?.views;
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

/** Keeps a list's search and page window in its own history entry, so returning to it restores them. */
export function useRememberListView(key: string, { query, offset }: ListViewState) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    // A SearchBar has not reported yet while the query has no domain.
    if (query && !query.domain) return;
    const view = { query, offset };
    if (structuralEqual(savedViews(location.state)?.[key], view)) return;
    // Deferred so a redirect or tab change made in the same commit wins: it changes `location`, which
    // cancels this write and schedules it again on top of the new entry.
    const timer = setTimeout(() => {
      navigate(location, {
        replace: true,
        state: { ...ownedState(location.state), owner: historyOwner(), views: { ...savedViews(location.state), [key]: view } }
      });
    });
    return () => clearTimeout(timer);
  }, [key, query, offset, location, navigate]);
}
