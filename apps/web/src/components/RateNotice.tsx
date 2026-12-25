import type { RateNotes } from "@flowledger/shared";
import { DISCLOSURE_TEXT } from "../utils/financialDisclosures";

/** Says which currencies the totals beside it leave out and whether they use an outdated price; renders nothing when neither. */
export function RateNotice({ notes }: { notes: (Partial<RateNotes> | undefined)[] }) {
  const excluded = [...new Set(notes.flatMap((note) => note?.excluded ?? []))].sort();
  const outdated = notes.some((note) => note?.disclosures?.includes("stale_prices"));
  if (!excluded.length && !outdated) return null;

  return (
    <div
      role="status"
      className="break-words rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      {excluded.length ? <p>Partial: excluded for a missing price or exchange rate: {excluded.join(", ")}</p> : null}
      {outdated ? <p>{DISCLOSURE_TEXT.stale_prices}</p> : null}
    </div>
  );
}
