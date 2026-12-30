import type { RateNotes, RateStatus } from "@flowledger/shared";
import type { Prisma } from "@prisma/client";
import { getDisplayRate } from "../services/read.service.js";
import { valueInCurrency } from "./valuation.js";

/**
 * Converts amounts to `to` for one response, looking each source currency up once. An amount with no rate comes back with a
 * `null` value and status `unavailable` instead of throwing; one converted with an outdated price has status `outdated`.
 * `notes()` says what a total built from the converted values is missing or relies on.
 */
export function createDisplayConverter(to: string) {
  const rates = new Map<string, ReturnType<typeof getDisplayRate>>();
  const excluded = new Set<string>();
  const undated = new Map<string, Prisma.Decimal>();
  const undatedCategories = new Set<string | null>();
  let outdated = false;
  let oldest: string | undefined;

  return {
    currency: to,
    async convert(amount: Prisma.Decimal, from: string): Promise<{ value: Prisma.Decimal | null; status?: RateStatus; asOf?: string; rate?: Prisma.Decimal.Value }> {
      if (from === to || amount.isZero()) return { value: amount };
      let pending = rates.get(from);
      if (!pending) {
        pending = getDisplayRate(from, to);
        rates.set(from, pending);
      }
      const found = await pending;
      if (!found) {
        excluded.add(from);
        return { value: null, status: "unavailable" };
      }
      const value = valueInCurrency(amount, found.rate, to);
      const asOf = found.asOf?.toISOString();
      if (asOf && (!oldest || asOf < oldest)) oldest = asOf;
      if (!found.stale) return { value, asOf, rate: found.rate };
      outdated = true;
      return { value, status: "outdated", asOf, rate: found.rate };
    },
    /** Records an amount a dated figure had to leave out because its date is unknown. */
    addUndated(amount: Prisma.Decimal, from: string, categoryId: string | null = null) {
      undatedCategories.add(categoryId);
      undated.set(from, undated.get(from)?.plus(amount) ?? amount);
    },
    /** Whether an amount left out for its unknown date belongs to this category. */
    undatedIn(categoryId: string) {
      return undatedCategories.has(categoryId);
    },
    notes(): RateNotes {
      return {
        partial: excluded.size > 0 || undated.size > 0,
        ...(undated.size ? { undatedShares: [...undated].map(([code, amount]) => `${amount.toFixed()} ${code}`).sort() } : {}),
        excluded: [...excluded].sort(),
        ...(oldest ? { pricesAsOf: oldest } : {}),
        disclosures: [
          ...(excluded.size ? (["rates_missing"] as const) : []),
          ...(outdated ? (["stale_prices"] as const) : [])
        ]
      };
    }
  };
}

/** The converter made by {@link createDisplayConverter}. */
export type DisplayConverter = ReturnType<typeof createDisplayConverter>;
