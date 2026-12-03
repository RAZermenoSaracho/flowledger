import { useEffect, useState } from "react";

/**
 * Smoothly scrolls the element with id `targetId` to the viewport centre once
 * `isLoading` is false. `rerunKey` re-triggers the scroll when it changes
 * (e.g. a tab switch that re-mounts the target).
 *
 * Returns `true` when loading has finished, a target was requested and no element
 * has that id, i.e. the record is deleted or inaccessible; pair it with
 * `HighlightMissingNotice`.
 */
export function useScrollToHighlight(
  targetId: string | null,
  isLoading: boolean,
  rerunKey?: string
): boolean {
  const [isMissing, setIsMissing] = useState(false);

  useEffect(() => {
    if (!targetId || isLoading) {
      setIsMissing(false);
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      const element = document.getElementById(targetId);
      setIsMissing(!element);
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [targetId, isLoading, rerunKey]);

  return isMissing;
}
