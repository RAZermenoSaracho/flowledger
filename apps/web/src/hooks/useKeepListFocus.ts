import { useEffect, useRef, type FocusEvent } from "react";
import { readRecordState, recordBackState } from "../utils/recordPager";

type FocusedRow = { id: string; index: number };

/** A record deleted on its own page, for the list it was opened from (`from`). Any further input cancels it. */
let removedElsewhere: (FocusedRow & { from: string }) | null = null;
/** The user has scrolled away since their last press, so moving focus must not pull the page back. */
let scrolled = false;
function pressed() {
  removedElsewhere = null;
  scrolled = false;
}
document.addEventListener("pointerdown", pressed, true);
document.addEventListener("keydown", pressed, true);
for (const type of ["wheel", "touchmove"]) {
  document.addEventListener(type, () => (scrolled = true), { capture: true, passive: true });
}

/**
 * For a record page that has just deleted record `id`: the router state to hand back to its list
 * (see `recordBackState`). If the user returns to the list they opened it from, that list focuses the
 * record that took its place.
 */
export function removedRecordBackState(id: string, state: unknown) {
  const opened = readRecordState(state);
  removedElsewhere = opened?.from
    ? { id, index: Math.max(0, opened.pager.ids.indexOf(id)), from: opened.from }
    : null;
  return recordBackState(state);
}

/** Targets where a stray Enter changes nothing; a row without one is focused itself, never an action button. */
const SAFE_TARGETS = 'a[href], [data-card-target], [aria-haspopup="menu"], input[type="checkbox"]';

/**
 * Focuses `target` and marks it until blur, so `index.css` draws the ring: browsers may draw none for
 * focus placed by script after a mouse click. Returns whether the target took focus.
 */
function focusWithRing(target: HTMLElement) {
  target.focus({ preventScroll: scrolled });
  if (document.activeElement !== target) return false;
  target.setAttribute("data-focus-restored", "");
  target.addEventListener("blur", () => target.removeAttribute("data-focus-restored"), { once: true });
  return true;
}

/**
 * Keeps the user's place when the row holding focus leaves a list, or was deleted on its own page
 * (see `removedRecordBackState`): focus moves, with a visible ring even after mouse use, to the row
 * now at that position, else the last row, else `fallbackRef`. Mark each row with
 * `data-list-row={id}`, put `onFocus` on an ancestor of the rows and attach `listRef` to it.
 */
export function useKeepListFocus<T extends HTMLElement, F extends HTMLElement = HTMLHeadingElement>(
  rowIds: string[],
  isLoading: boolean
) {
  const listRef = useRef<T>(null);
  const fallbackRef = useRef<F>(null);
  const focused = useRef<FocusedRow | null>(null);

  // React's `onFocus` on the list never sees focus landing elsewhere, nor a press on something that takes no
  // focus. A dialog may belong to the row, so it does not count.
  useEffect(() => {
    function forget({ target }: Event) {
      const element = target as Element;
      if (!listRef.current?.contains(element) && !element.closest("dialog")) focused.current = null;
    }
    document.addEventListener("focusin", forget);
    document.addEventListener("pointerdown", forget, true);
    return () => {
      document.removeEventListener("focusin", forget);
      document.removeEventListener("pointerdown", forget, true);
    };
  }, []);

  useEffect(() => {
    if (removedElsewhere?.from !== window.location.pathname + window.location.search) return;
    focused.current = removedElsewhere;
    removedElsewhere = null;
  }, []);

  // Runs after every render: the row may go while a dialog still holds focus, and the dialog closes later.
  useEffect(() => {
    const last = focused.current;
    if (!last || isLoading) return;
    const index = rowIds.indexOf(last.id);
    if (index >= 0) {
      last.index = index;
      return;
    }
    // The page behind a modal dialog is inert, so nothing there can take focus until it closes.
    if (document.querySelector("dialog[open]")) return;
    if (document.activeElement && document.activeElement !== document.body) {
      focused.current = null;
      return;
    }
    focused.current = null;
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-list-row]");
    const row = rows?.[Math.min(last.index, rows.length - 1)];
    if (row) {
      for (const target of row.querySelectorAll<HTMLElement>(SAFE_TARGETS)) {
        if (focusWithRing(target)) return;
      }
      row.tabIndex = -1;
      if (focusWithRing(row)) return;
    }
    if (fallbackRef.current) focusWithRing(fallbackRef.current);
  });

  function onFocus(event: FocusEvent) {
    const id = event.target.closest<HTMLElement>("[data-list-row]")?.dataset.listRow;
    focused.current = id === undefined ? null : { id, index: rowIds.indexOf(id) };
  }

  return { listRef, fallbackRef, onFocus };
}
