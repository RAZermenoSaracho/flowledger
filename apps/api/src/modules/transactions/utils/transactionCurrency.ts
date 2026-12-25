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
 * A value entered by hand (`amountInPreferredCurrency`) is taken as is and the rate derived from it; it is a 400 when it has too many
 * decimals or differs from `amount` in the same currency.
 */
export async function resolveTransactionCurrencyFields(input: {
  executionCurrency: string;
  amount: Prisma.Decimal.Value;
  preferredCurrency: string | null;
  amountInPreferredCurrency?: string;
}) {
  const executionCurrency = input.executionCurrency.trim().toUpperCase();
  const preferredCurrency = preferredCurrencyOrFallback(
    input.preferredCurrency,
    executionCurrency
  );

  if (input.amountInPreferredCurrency !== undefined) {
    const field = "amountInPreferredCurrency";
    assertAmountPrecision(input.amountInPreferredCurrency, preferredCurrency, field);
    const value = new Prisma.Decimal(input.amountInPreferredCurrency);
    const amount = new Prisma.Decimal(input.amount);
    if (preferredCurrency === executionCurrency && !value.equals(amount)) {
      throw fieldError(field, `${field} must equal amount when the currencies match`);
    }
    return { executionCurrency, exchangeRate: amount.isZero() ? null : value.div(amount), amountInPreferredCurrency: value };
  }

  const found = await getDisplayRate(executionCurrency, preferredCurrency);
  const exchangeRate = found && !found.stale ? found.rate : null;

  return {
    executionCurrency,
    exchangeRate,
    amountInPreferredCurrency:
      exchangeRate === null ? null : valueInCurrency(input.amount, exchangeRate, preferredCurrency)
  };
}

function preferredCurrencyOrFallback(
  preferredCurrency: string | null,
  executionCurrency: string
) {
  return preferredCurrency?.trim().toUpperCase() || executionCurrency;
}
