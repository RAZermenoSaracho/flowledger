import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { useRecordPager } from "../../hooks/useRecordPager";
import type { RecordPagerConfig } from "../../types/recordPager.types";

const BUTTON =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:focus-visible:ring-emerald-400 dark:focus-visible:ring-offset-slate-950";

/**
 * Previous record, "position of total" and next record, rendered only for a record opened from a
 * list. After a step it focuses the button that was used (the other one at an end of the list).
 */
export function RecordPager({
  config,
  guard,
  disabled
}: {
  config: RecordPagerConfig | undefined;
  /** Receives the navigation of a step, to confirm or run it. */
  guard?: (go: () => void) => void;
  disabled?: boolean;
}) {
  const pager = useRecordPager(config, guard);
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const focus = pager?.focus;

  useEffect(() => {
    if (!focus) return;
    const [used, other] = focus === "next" ? [nextRef, previousRef] : [previousRef, nextRef];
    (used.current?.disabled ? other : used).current?.focus();
  }, [focus]);

  if (!pager) return null;

  return (
    <nav aria-label="Record navigation" className="flex flex-wrap items-center justify-end gap-1">
      <button
        ref={previousRef}
        type="button"
        aria-label="Previous record"
        title="Previous record"
        className={BUTTON}
        disabled={disabled || pager.isLoading || !pager.hasPrevious}
        onClick={() => void pager.step("previous")}
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className="whitespace-nowrap px-1 text-sm tabular-nums text-slate-500 dark:text-slate-400">
        {pager.position} of {pager.total}
      </span>
      <button
        ref={nextRef}
        type="button"
        aria-label="Next record"
        title="Next record"
        className={BUTTON}
        disabled={disabled || pager.isLoading || !pager.hasNext}
        onClick={() => void pager.step("next")}
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>
      {pager.error ? (
        <span role="alert" className="w-full text-right text-sm text-red-600 dark:text-red-400">
          {pager.error}
        </span>
      ) : null}
    </nav>
  );
}
