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
  let outdated = false;

  return {
    currency: to,
    async convert(amount: Prisma.Decimal, from: string): Promise<{ value: Prisma.Decimal | null; status?: RateStatus }> {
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
      if (!found.stale) return { value };
      outdated = true;
      return { value, status: "outdated" };
    },
    notes(): RateNotes {
      return {
        partial: excluded.size > 0,
        excluded: [...excluded].sort(),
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
