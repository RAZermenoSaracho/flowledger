import { localDateOf } from "@flowledger/shared";
import type { RecurringCandidate, RecurringSeries } from "../types/reports.types.js";

const DAY_MS = 86_400_000;
const MIN_OCCURRENCES = 3;
/** A series must be at least one in this many of the same-name charges dated within its run. */
const MAX_CHARGES_PER_OCCURRENCE = 3;
const MIN_GAP_DAYS = 25;
const MAX_GAP_DAYS = 35;
const MAX_AGE_DAYS = 45;
const AMOUNT_TOLERANCE = "0.1";

/** Calendar day of `instant` in `timeZone`, as days since the epoch. */
function localDay(instant: Date, timeZone: string) {
  const { y, m, d } = localDateOf(instant, timeZone);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

type DatedCharge = RecurringCandidate & { day: number };

/** Splits same-name charges (newest first) into sets within 10% of each set's latest charge, dropping same-day duplicates. */
function groupByAmount(charges: DatedCharge[]) {
  const groups: DatedCharge[][] = [];
  for (const charge of charges) {
    const group = groups.find(([latest]) =>
      charge.amount.minus(latest!.amount).abs().lte(latest!.amount.times(AMOUNT_TOLERANCE))
    );
    if (!group) groups.push([charge]);
    else if (!group.some((other) => other.day === charge.day && other.amount.eq(charge.amount))) group.push(charge);
  }
  return groups;
}

/**
 * The monthly series among `rows`: same normalized name and currency, amounts within 10% of the series' latest charge,
 * at least 3 charges 25 to 35 local days apart, the newest at most 45 days old. Charges of another size under the same
 * name form their own series, but a series must be at least a third of the same-name charges dated within its run, so
 * frequent spending at one place is not read as monthly. Charges dated after today are ignored. The reported amount is
 * the latest charge.
 */
export function detectRecurringExpenses(
  rows: RecurringCandidate[],
  timeZone: string,
  now: Date
): RecurringSeries[] {
  const today = localDay(now, timeZone);
  const byName = new Map<string, DatedCharge[]>();
  for (const row of rows) {
    const day = localDay(row.date, timeZone);
    if (day > today) continue;
    const key = JSON.stringify([row.name.trim().replace(/\s+/g, " ").toLowerCase(), row.currency]);
    const charges = byName.get(key);
    if (charges) charges.push({ ...row, day });
    else byName.set(key, [{ ...row, day }]);
  }

  return [...byName.values()]
    .flatMap((charges) => {
      const groups = groupByAmount(charges.sort((a, b) => b.date.getTime() - a.date.getTime()));
      const distinct = groups.flat();
      return groups.map((group) => ({ group, distinct }));
    })
    .flatMap(({ group, distinct }) => {
      const latest = group[0]!;
      if (today - latest.day > MAX_AGE_DAYS) return [];

      const end = group.findIndex((row, index) => {
        if (index === 0) return false;
        const gap = group[index - 1]!.day - row.day;
        return gap < MIN_GAP_DAYS || gap > MAX_GAP_DAYS;
      });
      const occurrences = end === -1 ? group.length : end;
      if (occurrences < MIN_OCCURRENCES) return [];
      const oldest = group[occurrences - 1]!.day;
      const inRun = distinct.filter((charge) => charge.day >= oldest && charge.day <= latest.day).length;
      if (inRun > occurrences * MAX_CHARGES_PER_OCCURRENCE) return [];

      const { y, m, d } = localDateOf(latest.date, timeZone);
      // A latest charge others cover entirely does not end a series: the one before it says what the user pays.
      const shown = latest.net?.isZero() ? group[1]! : latest;
      return [
        {
          name: latest.name.trim(),
          category: latest.category,
          currency: latest.currency,
          amount: shown.net ?? shown.amount,
          value: shown.value,
          occurrences,
          lastDate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
        }
      ];
    });
}
