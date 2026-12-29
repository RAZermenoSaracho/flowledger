import { useEffect, useRef, type FocusEvent } from "react";
import { readRecordState, recordBackState } from "../utils/recordPager";

type FocusedRow = { id: string; index: number };

/** A record deleted on its own page, for the list the user returns to. Any further input cancels it. */
let removedElsewhere: FocusedRow | null = null;
const cancelRemoved = () => (removedElsewhere = null);
document.addEventListener("pointerdown", cancelRemoved, true);
document.addEventListener("keydown", cancelRemoved, true);

/**
 * For a record page that has just deleted record `id`: the router state to hand back to its list
 * (see `recordBackState`), after which that list focuses the record that took its place.
 */
export function removedRecordBackState(id: string, state: unknown) {
  removedElsewhere = { id, index: Math.max(0, readRecordState(state)?.pager.ids.indexOf(id) ?? 0) };
  return recordBackState(state);
}

/** Draws the ring even when the last input was a mouse; TypeScript's `FocusOptions` does not list the option yet. */
const VISIBLE: FocusOptions & { focusVisible: boolean } = { focusVisible: true };

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select, textarea";

/**
 * Keeps the user's place when the row holding focus leaves a list, or was deleted on its own page
 * (see `removedRecordBackState`): focus moves, with a visible ring even after mouse use, to the row
 * now at that position, else the last row, else `fallbackRef`. Mark each row with
 * `data-list-row={id}`, put `onFocus` on an ancestor of the rows and attach `listRef` to it.
 */
export function useKeepListFocus<T extends HTMLElement>(rowIds: string[], isLoading: boolean) {
  const listRef = useRef<T>(null);
  const fallbackRef = useRef<HTMLHeadingElement>(null);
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
    if (!removedElsewhere) return;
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
    for (const target of row?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []) {
      target.focus(VISIBLE);
      if (document.activeElement === target) return;
    }
    fallbackRef.current?.focus(VISIBLE);
  });

  function onFocus(event: FocusEvent) {
    const id = event.target.closest<HTMLElement>("[data-list-row]")?.dataset.listRow;
    focused.current = id === undefined ? null : { id, index: rowIds.indexOf(id) };
  }

  return { listRef, fallbackRef, onFocus };
}
