import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { PagerSnapshot, RecordPagerConfig, RecordStep } from "../types/recordPager.types";
import { neighbourWindow, readRecordState, withoutListViews } from "../utils/recordPager";

/**
 * Previous/next over the list the current record was opened from, or `null` when there is none.
 * Inside the held ids a step just navigates; past an edge it first fetches the neighbouring window.
 * `guard` receives the navigation itself, at the moment it would happen, so a caller can confirm it
 * first. Steps replace the history entry and keep `?tab=`, so browser Back returns to the list.
 */
export function useRecordPager(config: RecordPagerConfig | undefined, guard: (go: () => void) => void = (go) => go()) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latest = useRef({ location, guard });
  latest.current = { location, guard };

  const state = readRecordState(location.state);
  const index = config && state ? state.pager.ids.indexOf(config.id) : -1;
  if (!config || !state || index < 0) return null;

  const { pager } = state;
  const position = pager.offset + index + 1;
  const total = Math.max(pager.total, pager.offset + pager.ids.length);
  const canFetch = Boolean(config.fetchWindow && pager.query);

  function open(id: string, next: PagerSnapshot, focus: RecordStep) {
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
    if (!canFetch) return;

    busy.current = true;
    setIsLoading(true);
    try {
      // ponytail: more than 10 records leaving the filter within one window can still skip rows.
      const request = neighbourWindow(pager, direction);
      const fetched = await config!.fetchWindow!(pager.query!, request.offset, request.limit);
      if (!mounted.current) return;
      const ids = fetched.ids.filter((id) => !pager.ids.includes(id));
      if (ids.length === 0) {
        // Nothing lies beyond this edge any more: record that, so the button disables.
        const offset = direction === "previous" ? 0 : pager.offset;
        const shrunk = direction === "next" ? pager.offset + pager.ids.length : total - pager.offset;
        navigate(location, {
          replace: true,
          state: { ...(location.state as object), pager: { ...pager, offset, total: shrunk } }
        });
        return;
      }
      // Held rows come first in a following window; a preceding window starts with the new ones.
      const offset = direction === "next" ? request.offset + fetched.ids.length - ids.length : request.offset;
      open(ids[direction === "next" ? 0 : ids.length - 1]!, { ...pager, ids, offset, total: fetched.total }, direction);
    } catch {
      if (mounted.current) setError(`Could not load the ${direction} record.`);
    } finally {
      busy.current = false;
      if (mounted.current) setIsLoading(false);
    }
  }

  return {
    position,
    total,
    hasPrevious: position > 1 && (index > 0 || canFetch),
    hasNext: position < total && (index < pager.ids.length - 1 || canFetch),
    isLoading,
    error,
    focus: state.focus,
    step
  };
}
