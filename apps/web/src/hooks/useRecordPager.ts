import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { PagerSnapshot, RecordPagerConfig, RecordStep } from "../types/recordPager.types";
import { fetchEndWindow, fetchNeighbours, readRecordState, withoutListViews } from "../utils/recordPager";
import { useIsMounted } from "./useIsMounted";

/**
 * Previous/next over the list the current record was opened from, or `null` when there is none.
 * Inside the held ids a step just navigates; past an edge it first fetches the neighbouring window.
 * A step past either end of the list continues from the other end; only a list of one, or one that
 * is neither wholly held nor fetchable, has a step that leads nowhere.
 * `guard` receives the navigation itself, at the moment it would happen, so a caller can confirm it
 * first. Steps replace the history entry and keep `?tab=`, so browser Back returns to the list.
 */
export function useRecordPager(config: RecordPagerConfig | undefined, guard: (go: () => void) => void = (go) => go()) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const isMounted = useIsMounted();
  const latest = useRef({ location, guard });
  latest.current = { location, guard };

  const state = readRecordState(location.state);
  const index = config && state ? state.pager.ids.indexOf(config.id) : -1;
  if (!config || !state || index < 0) return null;

  const { pager } = state;
  const position = pager.offset + index + 1;
  const total = Math.max(pager.total, pager.offset + pager.ids.length);
  const canFetch = Boolean(config.fetchWindow && pager.query);
  const whole = pager.offset === 0 && pager.ids.length >= total;

  function open(id: string, next: PagerSnapshot, focus: RecordStep) {
    // The open record is the only one left to land on: nothing to move to, so no draft is at stake.
    if (id === config!.id) {
      const current = latest.current.location;
      navigate(current, { replace: true, state: { ...(current.state as object), pager: next } });
      return;
    }
    latest.current.guard(() => {
      const current = latest.current.location;
      const tab = new URLSearchParams(current.search).get("tab");
      navigate(
        { pathname: config!.path(id), search: tab ? `?${new URLSearchParams({ tab })}` : "" },
        // The record's own sub-list views do not apply to its neighbour.
        { replace: true, state: { ...(withoutListViews(current.state) as object), pager: next, focus } }
      );
    });
  }

  async function step(direction: RecordStep) {
    if (busy.current) return;
    setError(null);
    const held = pager.ids[index + (direction === "next" ? 1 : -1)];
    if (held !== undefined) return open(held, pager, direction);
    // Where a step lands in a set of ids it has just entered.
    const entry = direction === "next" ? 0 : -1;
    if (whole && !canFetch) return open(pager.ids.at(entry)!, pager, direction);
    if (!canFetch) return;

    busy.current = true;
    setIsLoading(true);
    try {
      const beyond = direction === "next" ? pager.offset + pager.ids.length < total : pager.offset > 0;
      let found = beyond ? await fetchNeighbours(pager, direction, config!.fetchWindow!) : undefined;
      // Nothing lies beyond this edge (any more): carry on from the other end.
      // A search that found nothing may still not know what it passed, so its warning outlives the wrap.
      if (!found?.ids.length) {
        const unverified = Boolean(found?.unverified);
        found = { ...(await fetchEndWindow(pager, direction, total, config!.fetchWindow!)), unverified };
      }
      if (!isMounted()) return;
      open(found.ids.at(entry)!, { ...pager, ...found }, direction);
    } catch {
      if (isMounted()) setError(`Could not load the ${direction} record.`);
    } finally {
      busy.current = false;
      if (isMounted()) setIsLoading(false);
    }
  }

  return {
    position,
    total,
    hasPrevious: total > 1 && (index > 0 || canFetch || whole),
    hasNext: total > 1 && (index < pager.ids.length - 1 || canFetch || whole),
    isLoading,
    error,
    unverified: Boolean(pager.unverified),
    focus: state.focus,
    step
  };
}
