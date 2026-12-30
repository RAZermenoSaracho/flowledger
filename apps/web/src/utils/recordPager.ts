import { MAX_LIST_WINDOW } from "../constants/listWindow";
import type {
  ListViewState,
  PagerSnapshot,
  RecordLinkState,
  RecordPagerConfig,
  RecordStep
} from "../types/recordPager.types";
import { withoutDiscard } from "./discardState";

/** Most ids kept in one history entry (about 40 KB of UUIDs); longer unpaginated lists keep those around the opened record. */
export const MAX_PAGER_IDS = 1000;

/** Rows a neighbouring window re-reads, so records that left the filter do not cause a skip. */
const WINDOW_OVERLAP = 10;

type StateRecord = Record<string, unknown>;

let owner: string | undefined;

/** Names the signed-in user whose lists history entries describe; set by `AuthProvider`. */
export function setHistoryOwner(userId: string | undefined) {
  owner = userId;
}

/** The signed-in user to stamp on a history entry. */
export function historyOwner() {
  return owner;
}

/**
 * `state` unless another user left it: history outlives a sign-out in the same tab. State with no
 * owner, such as a notification's highlight, holds no list and is kept.
 */
export function ownedState<T = StateRecord>(state: unknown): T | undefined {
  const stamped = (state as { owner?: string } | null | undefined)?.owner;
  return state && (stamped === undefined || stamped === owner) ? (state as T) : undefined;
}

/** The router state of a record opened from a list, or `undefined`. */
export function readRecordState(state: unknown): RecordLinkState | undefined {
  const candidate = ownedState<Partial<RecordLinkState>>(state);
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
    owner,
    from: location.pathname + location.search,
    list: ownedState(location.state),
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
  const current = ownedState<Partial<RecordLinkState>>(state);
  const view = current?.pager?.query?.view;
  if (!view) return withoutDiscard(current?.list);
  const list = withoutDiscard(current.list ?? {}) as { views?: Record<string, ListViewState> };
  return { ...list, owner, views: { ...list.views, [view]: { ...list.views?.[view], offset: current.pager!.offset } } };
}

/** The window to request beyond the held one, widened so it re-reads rows next to the edge. */
export function neighbourWindow(pager: PagerSnapshot, step: RecordStep) {
  // Never more rows than are held, or the request would start outside the held window.
  const overlap = Math.min(WINDOW_OVERLAP, pager.ids.length);
  const size = Math.min(MAX_LIST_WINDOW, pager.query!.limit + overlap);
  if (step === "next") {
    return { offset: Math.max(0, pager.offset + pager.ids.length - overlap), limit: size };
  }
  const offset = Math.max(0, pager.offset + overlap - size);
  return { offset, limit: pager.offset - offset + overlap };
}

/**
 * The records beyond the held window in `step` direction, their position, and whether that is
 * `unverified`. A window is proven to follow on when a held row borders the new ones. When records
 * left the list and no held row does, it reads once more, further back by the number that left;
 * if still unproven, the position is worked out from the totals, which is exact only if nothing
 * changed beyond the held window.
 */
export async function fetchNeighbours(
  pager: PagerSnapshot,
  step: RecordStep,
  fetchWindow: NonNullable<RecordPagerConfig["fetchWindow"]>
) {
  const held = new Set(pager.ids);
  const request = neighbourWindow(pager, step);
  const read = async (offset: number) => {
    const window = await fetchWindow(pager.query!, offset, request.limit);
    return { ...window, serverIds: window.serverIds ?? window.ids, offset };
  };
  let window = await read(request.offset);
  const removed = Math.max(0, pager.total - window.total);
  let unseen: string[];
  let unverified: boolean;

  if (step === "next") {
    let from = 0;
    if (window.offset > 0 && removed > 0 && !held.has(window.serverIds[0]!)) {
      window = await read(Math.max(0, request.offset - removed));
      const firstHeld = window.serverIds.findIndex((id) => held.has(id));
      const estimate = Math.max(0, pager.offset + pager.ids.length - removed - window.offset);
      // Rows before the first held one, or before where the held window now ends, were already behind.
      from = firstHeld < 0 ? estimate : Math.min(firstHeld, estimate);
    }
    // With nothing removed, rows added above only push the held ones down: go on from the first of them.
    if (removed === 0) from = Math.max(from, window.serverIds.findIndex((id) => held.has(id)));
    // New rows can fill the window up to the held ones: read on from the last held row.
    const full = window.offset + window.serverIds.length < window.total;
    if (full && window.serverIds.slice(from).every((id) => held.has(id))) {
      window = await read(window.offset + window.serverIds.length - 1);
      from = 0;
    }
    unverified = window.offset + from > 0 && window.serverIds.findIndex((id) => held.has(id)) !== from;
    unseen = window.serverIds.slice(from).filter((id) => !held.has(id));
  } else {
    // The earliest held record still listed, taken in held order so one that moved cannot stand in.
    // Held rows right before it belong to the same run: a grouped list holds them out of server order.
    const anchorOf = (ids: string[]) => {
      let index = pager.ids.map((id) => ids.indexOf(id)).find((found) => found >= 0) ?? -1;
      while (index > 0 && held.has(ids[index - 1]!)) index -= 1;
      return index;
    };
    let anchor = anchorOf(window.serverIds);
    const first = window;
    if (window.offset > 0 && (anchor === 0 || (anchor < 0 && removed > 0))) {
      window = await read(Math.max(0, request.offset - Math.max(removed, pager.query!.limit)));
      anchor = anchorOf(window.serverIds);
    }
    // No held row further back either, so they left: only the other departures moved earlier rows.
    if (anchor < 0) window = first;
    const end = anchor < 0 ? Math.max(0, pager.offset - Math.max(0, removed - pager.ids.length) - window.offset) : anchor;
    unverified = anchor < 0 || window.offset + anchor < pager.offset - removed;
    unseen = window.serverIds.slice(0, end).filter((id) => !held.has(id));
  }

  const found = new Set(unseen);
  return {
    ids: window.ids.filter((id) => found.has(id)),
    offset: window.offset + window.serverIds.indexOf(unseen[0]!),
    total: window.total,
    unverified
  };
}

/**
 * The first window of the list (for a "next" step past its end) or its last one (for "previous"
 * before its start). The last window is found from `total`, and read once more when the list turns
 * out to have changed size. Throws rather than return a window that does not reach that end.
 */
export async function fetchEndWindow(
  pager: PagerSnapshot,
  step: RecordStep,
  total: number,
  fetchWindow: NonNullable<RecordPagerConfig["fetchWindow"]>
) {
  const { limit } = pager.query!;
  const lastPage = (count: number) => Math.max(0, Math.floor((count - 1) / limit) * limit);
  let offset = step === "next" ? 0 : lastPage(total);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const window = await fetchWindow(pager.query!, offset, limit);
    const reachesEnd = step === "next" || offset + window.ids.length >= window.total;
    if (window.ids.length > 0 && reachesEnd) {
      return { ids: window.ids, offset, total: window.total, unverified: false };
    }
    if (window.total === 0) break;
    offset = step === "next" ? 0 : lastPage(window.total);
  }
  throw new Error("The list has no reachable end.");
}

/** Adds the router state of the page with `extra`, dropping saved list views so a link's own filters apply. */
export function withoutListViews(state: unknown) {
  return state ? { ...(withoutDiscard(state) as StateRecord), views: undefined } : state;
}
