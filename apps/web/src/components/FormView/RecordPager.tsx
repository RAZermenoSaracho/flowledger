import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useRecordPager } from "../../hooks/useRecordPager";
import type { RecordPagerConfig, RecordStep } from "../../types/recordPager.types";

const BUTTON =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:focus-visible:ring-emerald-400 dark:focus-visible:ring-offset-slate-950";

/**
 * Previous record, "position of total" and next record, rendered only for a record opened from a
 * list. The record's name and position describe both buttons. After a step, or a fetch that led nowhere, it focuses
 * the button that was used (the other one if that is disabled).
 */
export function RecordPager({
  config,
  guard,
  disabled,
  titleId
}: {
  config: RecordPagerConfig | undefined;
  /** Receives the navigation of a step, to confirm or run it. */
  guard?: (go: () => void) => void;
  disabled?: boolean;
  /** Id of the record's heading; the buttons announce it so a step says where it landed. */
  titleId?: string;
}) {
  const pager = useRecordPager(config, guard);
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const positionId = useId();
  const warningId = useId();
  const clicked = useRef<RecordStep | null>(null);
  const focus = pager?.focus;
  const isLoading = pager?.isLoading;

  function focusStep(step: RecordStep) {
    const [used, other] = step === "next" ? [nextRef, previousRef] : [previousRef, nextRef];
    (used.current?.disabled ? other : used).current?.focus();
  }

  useEffect(() => {
    if (focus) focusStep(focus);
  }, [focus]);

  // Disabling a button, while its window loads or once nothing lies beyond it, drops focus; hand it
  // back unless the user moved it elsewhere.
  useEffect(() => {
    if (isLoading || !clicked.current) return;
    const active = document.activeElement;
    const lost =
      active === document.body ||
      ((active === previousRef.current || active === nextRef.current) && (active as HTMLButtonElement).disabled);
    if (lost) focusStep(clicked.current);
  }, [isLoading, pager?.hasPrevious, pager?.hasNext]);

  function step(direction: RecordStep) {
    clicked.current = direction;
    void pager!.step(direction);
  }

  if (!pager) return null;

  const describedBy = [titleId, positionId, pager.unverified && warningId].filter(Boolean).join(" ");

  return (
    <nav aria-label="Record navigation" className="flex flex-wrap items-center justify-end gap-1">
      <button
        ref={previousRef}
        type="button"
        aria-label="Previous record"
        title="Previous record"
        className={BUTTON}
        disabled={disabled || pager.isLoading || !pager.hasPrevious}
        aria-describedby={describedBy}
        onClick={() => step("previous")}
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <span id={positionId} className="whitespace-nowrap px-1 text-sm tabular-nums text-slate-500 dark:text-slate-400">
        {pager.position} of {pager.total}
      </span>
      <button
        ref={nextRef}
        type="button"
        aria-label="Next record"
        title="Next record"
        className={BUTTON}
        disabled={disabled || pager.isLoading || !pager.hasNext}
        aria-describedby={describedBy}
        onClick={() => step("next")}
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>
      {pager.unverified ? (
        <span id={warningId} role="status" className="w-full text-right text-sm text-amber-700 dark:text-amber-300">
          The list changed, so some records may have been passed over. Return to the list to check.
        </span>
      ) : null}
      {pager.error ? (
        <span role="alert" className="w-full text-right text-sm text-red-600 dark:text-red-400">
          {pager.error}
        </span>
      ) : null}
    </nav>
  );
}
