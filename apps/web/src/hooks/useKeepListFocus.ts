import { useEffect, useRef, type FocusEvent } from "react";

/** True while the last input was a mouse, pen or touch press. A screen reader's own activation sends neither event. */
let usedPointer = false;
document.addEventListener("pointerdown", () => (usedPointer = true), true);
document.addEventListener("keydown", () => (usedPointer = false), true);

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select, textarea";

/**
 * Keeps a keyboard or screen-reader user's place when the row holding focus leaves a list: focus
 * moves to the row now at that position, else the last row, else `fallbackRef`. Mark each row with
 * `data-list-row={id}`, put `onFocus` on an ancestor of the rows and attach `listRef` to it.
 * Pointer users are left alone.
 */
export function useKeepListFocus<T extends HTMLElement>(rowIds: string[], isLoading: boolean) {
  const listRef = useRef<T>(null);
  const fallbackRef = useRef<HTMLHeadingElement>(null);
  const focused = useRef<{ id: string; index: number } | null>(null);

  // React's `onFocus` on the list never sees focus landing elsewhere. A dialog may belong to the row, so it does not count.
  useEffect(() => {
    function forget({ target }: globalThis.FocusEvent) {
      const element = target as Element;
      if (!listRef.current?.contains(element) && !element.closest("dialog")) focused.current = null;
    }
    document.addEventListener("focusin", forget);
    return () => document.removeEventListener("focusin", forget);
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
    if (usedPointer) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-list-row]");
    const row = rows?.[Math.min(last.index, rows.length - 1)];
    for (const target of row?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []) {
      target.focus();
      if (document.activeElement === target) return;
    }
    fallbackRef.current?.focus();
  });

  function onFocus(event: FocusEvent) {
    const id = event.target.closest<HTMLElement>("[data-list-row]")?.dataset.listRow;
    focused.current = id === undefined ? null : { id, index: rowIds.indexOf(id) };
  }

  return { listRef, fallbackRef, onFocus };
}
