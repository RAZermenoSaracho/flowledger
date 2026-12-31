import type { RateNotes } from "@flowledger/shared";
import { formatValuationTime } from "../utils/dateTime";
import { DISCLOSURE_TEXT } from "../utils/financialDisclosures";

/** Says which currencies the totals beside it leave out, whether they use a price that is not current or lost a deleted account's currency, and how old the oldest price is. */
export function RateNotice({ notes }: { notes: (Partial<RateNotes> | undefined)[] }) {
  const excluded = [...new Set(notes.flatMap((note) => note?.excluded ?? []))].sort();
  const undated = [...new Set(notes.flatMap((note) => note?.undatedShares ?? []))].sort();
  const outdated = notes.some((note) => note?.disclosures?.includes("stale_prices"));
  const lost = notes.some((note) => note?.disclosures?.includes("deleted_account_currency_unknown"));
  const asOf = notes.flatMap((note) => note?.pricesAsOf ?? []).sort()[0];
  const time = asOf ? <p>Prices as of {formatValuationTime(asOf)}</p> : null;
  if (!excluded.length && !outdated && !lost && !undated.length) {
    return time && <div className="text-xs text-slate-500 dark:text-slate-400">{time}</div>;
  }

  return (
    <div
      role="status"
      className="break-words rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      {excluded.length ? <p>Partial total. Price unavailable: {excluded.join(", ")}</p> : null}
      {undated.length ? <p>Partial total. Shares with an unknown date are not included: {undated.join(", ")}</p> : null}
      {outdated ? <p>{DISCLOSURE_TEXT.stale_prices}</p> : null}
      {lost ? <p>{DISCLOSURE_TEXT.deleted_account_currency_unknown}</p> : null}
      {time}
    </div>
  );
}

/** The notice for one total that uses a price or rate from `asOf`, which is not current; nothing when `asOf` is empty. */
export function OutdatedNotice({ asOf }: { asOf: string | null | undefined }) {
  return asOf ? <RateNotice notes={[{ disclosures: ["stale_prices"], pricesAsOf: asOf }]} /> : null;
}
