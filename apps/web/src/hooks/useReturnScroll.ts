import { useEffect, useRef } from "react";

const left = new Map<string, number>();

/**
 * Scrolls a page named `key` back to where it was left, once, when the user returned to it (`returning`) and its content
 * is there (`ready`). The router restores no scroll of its own.
 */
export function useReturnScroll(key: string, { returning, ready }: { returning: boolean; ready: boolean }) {
  const pending = useRef(returning);

  useEffect(() => {
    const top = left.get(key);
    if (!pending.current || !ready) return;
    pending.current = false;
    if (top !== undefined) window.scrollTo(0, top);
  }, [key, ready]);

  useEffect(() => {
    const remember = () => left.set(key, window.scrollY);
    // Not on mount: the position of the page just left is still in place then.
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [key]);
}
