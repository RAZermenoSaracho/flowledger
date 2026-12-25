import { currencyFractionDigits, type SavingsGoalProgress, type ZonedLocalDate } from "@flowledger/shared";
import { Prisma } from "@prisma/client";

/**
 * Progress of an account's savings goal. `current` is the account's balance or holdings value and `today` the user's local
 * date. The monthly amount divides the remaining by the calendar months to the target date (at least 1), rounded up to the
 * currency's precision; it is null without a date, once reached and after the date. Amounts are exact decimal strings.
 */
export function goalProgress({
  target,
  targetDate,
  current,
  currency,
  today,
  partial,
  stale
}: {
  target: Prisma.Decimal;
  targetDate: Date | null;
  current: Prisma.Decimal;
  currency: string;
  today: ZonedLocalDate;
  partial: boolean;
  stale: boolean;
}): SavingsGoalProgress {
  const date = targetDate?.toISOString().slice(0, 10) ?? null;
  const reached = current.gte(target);
  const remaining = reached ? new Prisma.Decimal(0) : target.minus(current);
  const pad = (n: number) => String(n).padStart(2, "0");
  const overdue = !reached && date !== null && date < `${today.y}-${pad(today.m)}-${pad(today.d)}`;

  let requiredPerMonth: string | null = null;
  if (targetDate && !reached && !overdue) {
    const months = (targetDate.getUTCFullYear() - today.y) * 12 + targetDate.getUTCMonth() + 1 - today.m;
    requiredPerMonth = remaining
      .div(Math.max(1, months))
      .toDecimalPlaces(currencyFractionDigits(currency), Prisma.Decimal.ROUND_UP)
      .toFixed();
  }

  return {
    target: target.toFixed(),
    targetDate: date,
    current: current.toFixed(),
    remaining: remaining.toFixed(),
    percent: Prisma.Decimal.max(0, current.div(target).times(100)).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN).toNumber(),
    requiredPerMonth,
    reached,
    overdue,
    partial,
    stale
  };
}
