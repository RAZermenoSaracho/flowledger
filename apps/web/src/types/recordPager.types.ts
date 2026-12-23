import type { SearchBarQuery } from "../components/SearchBar";
import type { SortDirection, WhereNode } from "../utils/searchDomain";

/** How to read more of a server-paginated list: its query, window size and the key of its saved view. */
export type PagerQuery = {
  view: string;
  where?: WhereNode;
  sort?: { field: string; direction: SortDirection }[];
  groupBy?: string[];
  limit: number;
};

/** The ids of the originating list as displayed; `ids[0]` sits at position `offset` of `total`. */
export type PagerSnapshot = {
  ids: string[];
  offset: number;
  total: number;
  /** Present only for server-paginated lists, which can fetch the neighbouring window. */
  query?: PagerQuery;
  /** No held row proved that this window follows on from the last one, so records may have been passed over. */
  unverified?: boolean;
};

/** A list's search and page window, kept in its own history entry. */
export type ListViewState = { query?: SearchBarQuery; offset?: number };

/** Router state of a record opened from a list. */
export type RecordLinkState = {
  /** The user who built this entry; another user's entry is ignored. */
  owner?: string;
  from: string;
  /** The list entry's own router state, handed back on return. */
  list?: unknown;
  pager: PagerSnapshot;
  /** Pager button to focus once the record it led to renders. */
  focus?: RecordStep;
};

/** Direction of one pager step. */
export type RecordStep = "previous" | "next";

/** One fetched window of a paginated list, in displayed order. */
export type RecordWindow = {
  ids: string[];
  total: number;
  /** The ids in server order, when `ids` are regrouped for display. */
  serverIds?: string[];
};

/** What a detail page tells `FormView` about its record so it can offer previous/next. */
export type RecordPagerConfig = {
  id: string;
  path: (id: string) => string;
  fetchWindow?: (query: PagerQuery, offset: number, limit: number) => Promise<RecordWindow>;
};
