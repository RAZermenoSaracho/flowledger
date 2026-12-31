import { Prisma } from "@prisma/client";
import { getDisplayRate } from "../../currencies/services/read.service.js";
import { valueInCurrency } from "../../currencies/utils/valuation.js";
import { assertAmountPrecision } from "../../shared-expenses/utils/assertions.js";
import { fieldError } from "../../shared-expenses/utils/shareGuards.js";

/**
 * Looks up the execution-to-preferred rate and values `amount` (a decimal string, number or Decimal) in the preferred currency as an
 * exact `Decimal` rounded half-up to that currency's minor units; valuation only, never used for native balances. Without a current
 * price both `exchangeRate` and `amountInPreferredCurrency` are `null`: never zero, never an old rate.
 *
 * `valueCurrency` names the currency of the returned value (`null` without one): the preferred currency, or for a value entered by hand
 * the `valueCurrency` it was entered in when the caller states it.
 *
 * A value entered by hand (`amountInPreferredCurrency`) is taken as is and the rate derived from it; it is a 400 when it has too many
 * decimals, has another sign than `amount`, differs from it in the same currency or gives a rate that does not fit the column.
 */
export async function resolveTransactionCurrencyFields(input: {
  executionCurrency: string;
  amount: Prisma.Decimal.Value;
  preferredCurrency: string | null;
  amountInPreferredCurrency?: string;
  valueCurrency?: string;
}) {
  const executionCurrency = input.executionCurrency.trim().toUpperCase();
  const preferredCurrency = preferredCurrencyOrFallback(
    input.preferredCurrency,
    executionCurrency
  );

  if (input.amountInPreferredCurrency !== undefined) {
    const field = "amountInPreferredCurrency";
    const valueCurrency = input.valueCurrency ?? preferredCurrency;
    assertAmountPrecision(input.amountInPreferredCurrency, valueCurrency, field);
    const value = new Prisma.Decimal(input.amountInPreferredCurrency);
    const amount = new Prisma.Decimal(input.amount);
    if (valueCurrency === executionCurrency && !value.equals(amount)) {
      throw fieldError(field, `${field} must equal amount when the currencies match`);
    }
    if (!value.isZero() && !amount.isZero() && value.isNegative() !== amount.isNegative()) {
      throw fieldError(field, `${field} must have the same sign as amount`);
    }
    const rate = amount.isZero() ? null : value.div(amount);
    // `exchangeRate` is Decimal(38,18); a nonzero value whose rate rounds to 0 would turn a later amount edit into 0.
    if (rate && (rate.abs().gte("1e20") || (!value.isZero() && rate.toDecimalPlaces(18).isZero()))) {
      throw fieldError(field, `${field} is out of range for this amount`);
    }
    return { executionCurrency, exchangeRate: rate, amountInPreferredCurrency: value, valueCurrency };
  }

  const found = await getDisplayRate(executionCurrency, preferredCurrency);
  const exchangeRate = found && !found.stale ? found.rate : null;

  return {
    executionCurrency,
    exchangeRate,
    amountInPreferredCurrency:
      exchangeRate === null ? null : valueInCurrency(input.amount, exchangeRate, preferredCurrency),
    valueCurrency: exchangeRate === null ? null : preferredCurrency
  };
}

/**
 * Value fields after only the amount of a saved transaction changes. The value stays in its own currency, scaled by its own rate
 * (an unknown currency stays unknown), and a record saved without a price stays without one. The exception: when the preferred
 * currency is the transaction's own, the value is the new amount itself. No rate of another currency is ever applied.
 */
export function revalueForAmount(
  existing: {
    executionCurrency: string;
    exchangeRate: Prisma.Decimal | null;
    valueCurrency: string | null;
    amountInPreferredCurrency: Prisma.Decimal | null;
  },
  amount: Prisma.Decimal.Value,
  preferredCurrency: string | null
) {
  const preferred = preferredCurrency?.trim().toUpperCase();
  if (preferred === existing.executionCurrency) {
    return { exchangeRate: new Prisma.Decimal(1), amountInPreferredCurrency: new Prisma.Decimal(amount), valueCurrency: preferred };
  }
  if (existing.exchangeRate === null) return { amountInPreferredCurrency: null, valueCurrency: null };
  // An unknown currency has no minor units of its own: keep the stored value's precision, at least two decimals.
  const value = existing.valueCurrency
    ? valueInCurrency(amount, existing.exchangeRate, existing.valueCurrency)
    : new Prisma.Decimal(amount)
        .times(existing.exchangeRate)
        .toDecimalPlaces(Math.max(2, existing.amountInPreferredCurrency?.decimalPlaces() ?? 0));
  return {
    amountInPreferredCurrency: value,
    valueCurrency: existing.valueCurrency
  };
}

function preferredCurrencyOrFallback(
  preferredCurrency: string | null,
  executionCurrency: string
) {
  return preferredCurrency?.trim().toUpperCase() || executionCurrency;
}
