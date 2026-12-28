import {
  currencyFractionDigits,
  exceedsCurrencyPrecision,
  type BillingPeriod,
  type UpdateBillingPeriodInput
} from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { badRequest, notFound } from "../../../utils/httpError.js";
import type {
  LocalDate,
  PeriodOverride
} from "../types/creditCardBilling.types.js";
import { toCycleConfig } from "../utils/creditCardBilling.js";
import {
  enumeratePeriodIndexes,
  monthIndexOfKey,
  parseLocalDate,
  periodIndexContaining,
  validateCycleSequence
} from "../utils/creditCardCycle.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import {
  getBillingPeriod,
  loadCardOverrides
} from "./creditCard.read.service.js";

function toDbDate(date: LocalDate | undefined) {
  return date ? new Date(Date.UTC(date.y, date.m - 1, date.d)) : null;
}

function amountError(message: string) {
  return badRequest(message, { issues: { formErrors: [], fieldErrors: { statementAmount: [message] } } });
}

/** Applies a patch field: absent keeps `current`, `null` resets to the default (`undefined`), a string sets it. */
function patchDate(
  current: LocalDate | undefined,
  value: string | null | undefined
) {
  if (value === undefined) return current;
  return value === null ? undefined : parseLocalDate(value);
}

/**
 * Sets or resets (null) the closing date, due date and/or bank-reported statement amount of one billing period of an owned credit card,
 * then returns the recomputed period. An amount with more decimals than the card currency allows, or set on the open period, is a 400.
 * Overrides are pure billing inputs: no ledger row or balance is touched. Throws a 404 when the card isn't owned by `userId`, and a 400 when
 * the card has no cycle, the period is outside the first-to-open range (a reset of a stored value is exempt), or the new dates would break the period sequence (see `validateCycleSequence`).
 * The row is deleted when none of the three values remains. The validation and write run in one Serializable transaction, so concurrent edits cannot jointly leave an invalid sequence; a serialization failure is a 409.
 */
export async function updateBillingPeriodOverride(
  userId: string,
  accountId: string,
  key: string,
  body: UpdateBillingPeriodInput,
  now: Date = new Date()
): Promise<BillingPeriod> {
  const monthIndex = monthIndexOfKey(key);
  let resetsStored = false;

  await runSerializable(
      async (tx) => {
        const account = await tx.account.findFirst({
          where: { id: accountId, userId, type: "credit_card" }
        });
        if (!account) throw notFound("Account");

        const overrides = (
          await loadCardOverrides(userId, [accountId], tx)
        ).get(accountId)!;
        const config = toCycleConfig(account, overrides);
        if (!config)
          throw badRequest(
            "Configure the card's billing cycle before adjusting periods"
          );

        const [firstRow, firstIncoming] = await Promise.all([
          tx.transaction.findFirst({
            where: { userId, accountId },
            orderBy: { date: "asc" },
            select: { date: true }
          }),
          tx.transaction.findFirst({
            where: { userId, type: "transfer", transferToAccountId: accountId },
            orderBy: { date: "asc" },
            select: { date: true }
          })
        ]);
        const earliest = [
          account.createdAt,
          firstRow?.date,
          firstIncoming?.date
        ]
          .filter((date): date is Date => date != null)
          .reduce((min, date) => (date < min ? date : min));
        // A stored value can always be reset, even once its month left the card's periods.
        resetsStored = overrides.has(monthIndex) && Object.values(body).every((value) => value == null);
        if (
          !resetsStored &&
          (monthIndex > periodIndexContaining(config, now) ||
            monthIndex < enumeratePeriodIndexes(config, earliest, now)[0]!)
        ) {
          throw badRequest(
            `Period ${key} is outside the card's billing periods`
          );
        }

        const current = overrides.get(monthIndex) ?? {};
        const next: PeriodOverride = {};
        const closingDate = patchDate(current.closingDate, body.closingDate);
        const dueDate = patchDate(current.dueDate, body.dueDate);
        if (closingDate) next.closingDate = closingDate;
        if (dueDate) next.dueDate = dueDate;

        const statementAmount =
          body.statementAmount === undefined
            ? current.statementAmount
            : body.statementAmount === null
              ? undefined
              : new Prisma.Decimal(body.statementAmount);
        if (statementAmount) next.statementAmount = statementAmount;
        if (body.statementAmount != null && exceedsCurrencyPrecision(body.statementAmount, account.currency)) {
          throw amountError(`${account.currency} allows at most ${currencyFractionDigits(account.currency)} decimals and 20 integer digits`);
        }
        const keepRow = Boolean(closingDate || dueDate || statementAmount);

        const nextOverrides = new Map(overrides);
        if (keepRow) nextOverrides.set(monthIndex, next);
        else nextOverrides.delete(monthIndex);
        const problem = validateCycleSequence(
          { ...config, overrides: nextOverrides },
          [monthIndex - 1, monthIndex, monthIndex + 1]
        );
        if (problem) throw badRequest(problem);
        if (body.statementAmount != null && monthIndex >= periodIndexContaining({ ...config, overrides: nextOverrides }, now)) {
          throw amountError(`Period ${key} is still open; its statement amount can be confirmed after it closes`);
        }

        if (!keepRow) {
          await tx.creditCardPeriodOverride.deleteMany({
            where: { accountId, userId, monthIndex }
          });
          return;
        }
        const data = {
          closingDate: toDbDate(closingDate),
          dueDate: toDbDate(dueDate),
          statementAmount: statementAmount ?? null
        };
        await tx.creditCardPeriodOverride.upsert({
          where: { accountId_monthIndex: { accountId, monthIndex } },
          create: { userId, accountId, monthIndex, ...data },
          update: data
        });
      },
      "Billing dates changed at the same time. Please retry"
    );

  const period = await getBillingPeriod(userId, accountId, key, now, resetsStored);
  if (!period)
    throw badRequest(`Period ${key} is outside the card's billing periods`);
  return period;
}
