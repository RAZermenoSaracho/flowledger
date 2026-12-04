import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../../components/Button";
import type { ReversalFeedback } from "../types/debts.types";

/**
 * Sticky, dismissible outcome of the latest reversal decision (`role="status"` on success, `role="alert"` on error).
 * It stays pinned near the top of the viewport and takes focus when a new outcome arrives, so it is seen and announced
 * wherever the user had scrolled (below the sticky app header), even after the decided card has left the list.
 * The parent's `onDismiss` moves focus somewhere sensible, since the banner unmounts.
 */
export function ReversalFeedbackBanner({
  feedback,
  onDismiss
}: {
  feedback: ReversalFeedback | null;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback) ref.current?.focus();
  }, [feedback]);
  if (!feedback) return null;
  const error = feedback.kind === "error";
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={error ? "alert" : "status"}
      className={`sticky top-[calc(var(--mobile-top-nav-height,5rem)+0.5rem)] z-30 flex min-w-0 flex-col gap-2 break-words rounded-md border bg-white p-3 text-sm shadow-md outline-none sm:flex-row sm:items-center sm:justify-between dark:bg-slate-900 ${
        error
          ? "border-coral text-coral dark:text-orange-300"
          : "border-pine dark:border-emerald-500"
      }`}
    >
      <div className="min-w-0">
        <p>{feedback.message}</p>
        {feedback.link ? (
          <Link
            className="font-semibold text-pine underline dark:text-emerald-400"
            to={feedback.link.to}
          >
            {feedback.link.label}
          </Link>
        ) : null}
      </div>
      <Button variant="secondary" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
