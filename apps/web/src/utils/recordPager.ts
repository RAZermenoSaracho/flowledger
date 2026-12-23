import { MAX_LIST_WINDOW } from "../constants/listWindow";
import type { ListViewState, PagerSnapshot, RecordLinkState, RecordStep } from "../types/recordPager.types";

/** Most ids kept in one history entry (about 40 KB of UUIDs); longer unpaginated lists keep those around the opened record. */
export const MAX_PAGER_IDS = 1000;

/** Rows a neighbouring window re-reads, so records that left the filter do not cause a skip. */
const WINDOW_OVERLAP = 10;

type StateRecord = Record<string, unknown>;

/** The router state of a record opened from a list, or `undefined`. */
export function readRecordState(state: unknown): RecordLinkState | undefined {
  const candidate = state as Partial<RecordLinkState> | null | undefined;
  return Array.isArray(candidate?.pager?.ids) ? (candidate as RecordLinkState) : undefined;
}

/**
 * Router state for a link from a list to record `id`. `ids` are the rows in displayed order;
 * `page` describes the window of a server-paginated list.
 */
export function recordLinkState(
  location: { pathname: string; search: string; state: unknown },
  ids: string[],
  id: string,
  page?: Partial<Pick<PagerSnapshot, "offset" | "query">> & { total?: number | null }
): RecordLinkState {
  const start =
    ids.length > MAX_PAGER_IDS
      ? Math.min(Math.max(0, ids.indexOf(id) - MAX_PAGER_IDS / 2), ids.length - MAX_PAGER_IDS)
      : 0;
  const offset = page?.offset ?? 0;
  return {
    from: location.pathname + location.search,
    list: location.state,
    pager: {
      ids: ids.length > MAX_PAGER_IDS ? ids.slice(start, start + MAX_PAGER_IDS) : ids,
      offset: offset + start,
      total: page?.total ?? offset + ids.length,
      query: page?.query
    }
  };
}

/** Router state to hand back to the list: its own, moved to the page window the user ended on. */
export function recordBackState(state: unknown): unknown {
  const current = state as Partial<RecordLinkState> | null | undefined;
  const view = current?.pager?.query?.view;
  if (!view) return current?.list;
  const list = (current.list ?? {}) as { views?: Record<string, ListViewState> };
  return { ...list, views: { ...list.views, [view]: { ...list.views?.[view], offset: current.pager!.offset } } };
}

/** The window to request beyond the held one, widened so it re-reads rows next to the edge. */
export function neighbourWindow(pager: PagerSnapshot, step: RecordStep) {
  const size = Math.min(MAX_LIST_WINDOW, pager.query!.limit + WINDOW_OVERLAP);
  if (step === "next") {
    return { offset: Math.max(0, pager.offset + pager.ids.length - WINDOW_OVERLAP), limit: size };
  }
  const offset = Math.max(0, pager.offset + WINDOW_OVERLAP - size);
  return { offset, limit: pager.offset - offset + WINDOW_OVERLAP };
}

/** Adds the router state of the page with `extra`, dropping saved list views so a link's own filters apply. */
export function withoutListViews(state: unknown) {
  return state ? { ...(state as StateRecord), views: undefined } : state;
}
