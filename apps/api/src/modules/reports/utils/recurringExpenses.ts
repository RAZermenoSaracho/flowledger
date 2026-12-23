import { currencyFractionDigits, localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import type { RecurringCandidate, RecurringSeries } from "../types/reports.types.js";

const DAY_MS = 86_400_000;
const MIN_OCCURRENCES = 3;
const MIN_GAP_DAYS = 25;
const MAX_GAP_DAYS = 35;
const MAX_AGE_DAYS = 45;
const AMOUNT_TOLERANCE = "0.1";

/** Calendar day of `instant` in `timeZone`, as days since the epoch. */
function localDay(instant: Date, timeZone: string) {
  const { y, m, d } = localDateOf(instant, timeZone);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function median(values: Prisma.Decimal[]) {
  const sorted = [...values].sort((a, b) => a.comparedTo(b));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : sorted[middle - 1]!.plus(sorted[middle]!).div(2);
}

/**
 * The monthly series among `rows`: same normalized name and currency, at least 3 charges 25 to 35 local days apart,
 * each within 10% of the run's median charge, the newest at most 45 days old. Charges dated after today are ignored.
 * Matching uses the charged amount; the reported amount is the median of the user's own part, and a series whose own
 * part is zero is omitted.
 */
export function detectRecurringExpenses(
  rows: RecurringCandidate[],
  timeZone: string,
  now: Date
): RecurringSeries[] {
  const today = localDay(now, timeZone);
  const groups = new Map<string, (RecurringCandidate & { day: number })[]>();
  for (const row of rows) {
    const day = localDay(row.date, timeZone);
    if (day > today) continue;
    const key = JSON.stringify([row.name.trim().replace(/\s+/g, " ").toLowerCase(), row.currency]);
    const group = groups.get(key);
    if (group) group.push({ ...row, day });
    else groups.set(key, [{ ...row, day }]);
  }

  return [...groups.values()].flatMap((group) => {
    group.sort((a, b) => b.date.getTime() - a.date.getTime());
    const latest = group[0]!;
    if (today - latest.day > MAX_AGE_DAYS) return [];

    const end = group.findIndex((row, index) => {
      if (index === 0) return false;
      const gap = group[index - 1]!.day - row.day;
      return gap < MIN_GAP_DAYS || gap > MAX_GAP_DAYS;
    });
    // Charges at least 25 days apart within 12 months keep a run short, so shrinking it one charge at a time is cheap.
    let run = end === -1 ? group : group.slice(0, end);
    while (run.length >= MIN_OCCURRENCES) {
      const typical = median(run.map((row) => row.charged));
      const limit = typical.times(AMOUNT_TOLERANCE);
      if (run.every((row) => row.charged.minus(typical).abs().lte(limit))) break;
      run = run.slice(0, -1);
    }
    if (run.length < MIN_OCCURRENCES) return [];

    const amount = median(run.map((row) => row.own)).toDecimalPlaces(currencyFractionDigits(latest.currency));
    if (amount.lte(0)) return [];
    const { y, m, d } = localDateOf(latest.date, timeZone);
    return [
      {
        name: latest.name.trim(),
        category: latest.category,
        currency: latest.currency,
        amount,
        occurrences: run.length,
        lastDate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
      }
    ];
  });
}
