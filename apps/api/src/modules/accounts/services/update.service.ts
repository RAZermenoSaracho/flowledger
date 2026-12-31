import {
  exceedsCurrencyPrecision,
  HOLDING_ACCOUNT_TYPES,
  refineCreditCardAccount,
  type UpdateAccountInput
} from "@flowledger/shared";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { badRequest, notFound } from "../../../utils/httpError.js";
import type { CardBillingAccount } from "../types/creditCardBilling.types.js";
import { toCycleConfig } from "../utils/creditCardBilling.js";
import { validateCycleSequence } from "../utils/creditCardCycle.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { loadCardOverrides } from "./creditCard.read.service.js";
import { recordOpeningBalanceChange } from "./openingBalance.service.js";

const CARD_FIELDS = [
  "creditLimit",
  "statementClosingDay",
  "paymentDueRule",
  "paymentDueValue",
  "billingTimeZone",
  "annualInterestRate"
] as const;

const CYCLE_FIELDS = ["statementClosingDay", "paymentDueRule", "paymentDueValue", "billingTimeZone"] as const;

const mergedCardRulesSchema = z.object({}).passthrough().superRefine(refineCreditCardAccount);

/** Rejects (400 on `type`) a type change that existing holdings would violate; reads through `tx` so the check and the write share one snapshot. */
async function assertTypeAcceptsHoldings(
  tx: Prisma.TransactionClient,
  existing: { id: string; type: string },
  userId: string,
  type: string
) {
  let message: string | null = null;
  if (
    !(HOLDING_ACCOUNT_TYPES as readonly string[]).includes(type) &&
    (await tx.holding.count({ where: { accountId: existing.id, userId } })) > 0
  ) {
    message = "Remove the account's holdings before changing it to a type that cannot hold them";
  } else if (
    type === "crypto" &&
    existing.type !== "crypto" &&
    (await tx.holding.count({ where: { accountId: existing.id, userId, kind: { not: "crypto" } } })) > 0
  ) {
    message = "Remove non-crypto holdings before changing the account type to Crypto";
  }
  if (message) throw badRequest(message, { issues: { formErrors: [], fieldErrors: { type: [message] } } });
}

/** Rejects (400 on `currency`) a currency change that would change the meaning of a stored confirmed statement amount. */
async function assertNoStatementAmount(tx: Prisma.TransactionClient, accountId: string, userId: string) {
  const stored = await tx.creditCardPeriodOverride.findFirst({
    where: { accountId, userId, statementAmount: { not: null } },
    select: { id: true }
  });
  if (!stored) return;
  const message = "Reset the card's confirmed statement amounts before changing its currency";
  throw badRequest(message, { issues: { formErrors: [], fieldErrors: { currency: [message] } } });
}

function goalError(field: "goalAmount" | "goalDate", message: string) {
  return badRequest(message, { issues: { formErrors: [], fieldErrors: { [field]: [message] } } });
}

/**
 * The goal columns this update writes, or nothing when it leaves them alone. A change of currency or to a credit card
 * clears the goal (its amount would change meaning) unless the request states a new one, and clearing the amount clears
 * the date.
 */
function goalPatch(
  existing: { type: string; currency: string; goalAmount: Prisma.Decimal | null },
  body: UpdateAccountInput,
  changesCurrency: boolean
): Prisma.AccountUpdateInput {
  const type = body.type ?? existing.type;
  if (type === "credit_card" && (body.goalAmount != null || body.goalDate != null)) {
    throw goalError("goalAmount", "A credit card cannot have a savings goal");
  }
  const clears = changesCurrency || (type === "credit_card" && existing.type !== "credit_card");
  const amount = body.goalAmount !== undefined ? body.goalAmount : clears ? null : existing.goalAmount;
  if (body.goalDate != null && amount == null) {
    throw goalError(
      "goalDate",
      changesCurrency && body.goalAmount === undefined && existing.goalAmount != null
        ? "Changing the currency removes the savings goal: enter a new target amount to keep a target date"
        : "Set a target amount before a target date"
    );
  }
  const currency = body.currency ?? existing.currency;
  if (body.goalAmount && exceedsCurrencyPrecision(body.goalAmount, currency)) {
    throw goalError("goalAmount", `The target has more decimal places than ${currency} allows`);
  }

  const patch: Prisma.AccountUpdateInput = {};
  if (body.goalAmount !== undefined || clears) patch.goalAmount = body.goalAmount ?? null;
  if (body.goalDate !== undefined) patch.goalDate = body.goalDate && new Date(`${body.goalDate}T00:00:00Z`);
  else if (body.goalAmount === null || (clears && body.goalAmount === undefined)) patch.goalDate = null;
  return patch;
}

/**
 * Updates an account's editable fields, throwing a 404 if it isn't owned by `userId`, a 400 naming `currency` when the currency changes
 * while any transaction references the account or a confirmed statement amount is stored (unless the account also stops being a card), and a 400 naming the offending field when the merged stored + patched account breaks the credit-card rules.
 * Changing to a type that cannot hold holdings while holdings exist is a 400 naming `type`. Moving the type away from `credit_card` clears the six card fields
 * and deletes the card's billing period overrides. A change of the card's cycle fields is a 400 naming the period when it would invalidate an existing period override;
 * that check and the write run in one Serializable transaction, and a serialization failure is a 409.
 * A type change runs its holdings check and the write in one Serializable transaction too, so it cannot interleave with a concurrent holdings edit (409 on a serialization failure).
 * The savings goal follows {@link goalPatch}: 400 naming `goalAmount`/`goalDate` for a goal on a card, a date without an amount or excess precision.
 * A request with a goal field re-reads the row and writes in one Serializable transaction (409 on a serialization failure).
 */
export async function updateAccount(userId: string, id: string, body: UpdateAccountInput) {
  const existing = await prisma.account.findFirst({
    where: { id, userId }
  });
  if (!existing) throw notFound("Account");

  const changesCurrency = body.currency !== undefined && body.currency !== existing.currency;
  if (changesCurrency) {
    const referenced = await prisma.transaction.findFirst({
      where: { OR: [{ accountId: existing.id }, { transferToAccountId: existing.id }] },
      select: { id: true }
    });
    if (referenced) {
      const message = "Account currency cannot change once it has transactions";
      throw badRequest(message, {
        issues: { formErrors: [], fieldErrors: { currency: [message] } }
      });
    }
  }

  const leavesCard =
    body.type !== undefined && body.type !== "credit_card" && existing.type === "credit_card";
  // Leaving the card type deletes the stored amounts, so their currency no longer matters.
  const changesCardCurrency = changesCurrency && existing.type === "credit_card" && !leavesCard;
  const cleared = leavesCard ? Object.fromEntries(CARD_FIELDS.map((field) => [field, null])) : {};
  const setsGoal = body.goalAmount !== undefined || body.goalDate !== undefined;
  // A goal is checked against the row as the transaction sees it, so a concurrent change of type, currency or amount
  // cannot slip between the check and the write.
  const write = async (tx: Prisma.TransactionClient) => {
    const row = setsGoal ? await tx.account.findFirst({ where: { id: existing.id, userId } }) : existing;
    if (!row) throw notFound("Account");
    const currencyChanges = body.currency !== undefined && body.currency !== row.currency;
    if (body.initialBalance !== undefined) {
      const { initialBalance } = await tx.account.findFirstOrThrow({
        where: { id: existing.id, userId },
        select: { initialBalance: true }
      });
      if (!initialBalance.equals(body.initialBalance)) {
        await recordOpeningBalanceChange(tx, userId, existing.id, initialBalance, new Prisma.Decimal(body.initialBalance), "manual_edit");
      }
    }
    return tx.account.update({
      where: { id: existing.id },
      data: { ...cleared, ...body, ...goalPatch(row, body, currencyChanges) }
    });
  };
  const patch = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
  const merged = { ...existing, ...cleared, ...patch };

  const parsed = mergedCardRulesSchema.safeParse(merged);
  if (!parsed.success) {
    const { formErrors, fieldErrors } = parsed.error.flatten();
    throw badRequest(parsed.error.issues[0]?.message ?? "Invalid account", {
      issues: { formErrors, fieldErrors }
    });
  }

  if (existing.type === "credit_card" && !leavesCard && CYCLE_FIELDS.some((field) => body[field] !== undefined)) {
    return runSerializable(
        async (tx) => {
          if (changesCardCurrency) await assertNoStatementAmount(tx, existing.id, userId);
          if (body.type !== undefined) await assertTypeAcceptsHoldings(tx, existing, userId, body.type);
          const overrides = (await loadCardOverrides(userId, [existing.id], tx)).get(existing.id)!;
          const config = overrides.size > 0 ? toCycleConfig(merged as CardBillingAccount, overrides) : null;
          const problem = config
            ? validateCycleSequence(config, [...overrides.keys()].flatMap((index) => [index - 1, index, index + 1]))
            : null;
          if (problem) {
            throw badRequest(`${problem}. Reset the period's adjusted dates before changing the card's billing cycle`);
          }
          return write(tx);
        },
        "Billing dates changed at the same time. Please retry"
      );
  }

  if (leavesCard || body.type !== undefined || changesCardCurrency || setsGoal) {
    return runSerializable(
      async (tx) => {
        if (changesCardCurrency) await assertNoStatementAmount(tx, existing.id, userId);
        if (body.type !== undefined) await assertTypeAcceptsHoldings(tx, existing, userId, body.type);
        if (leavesCard) await tx.creditCardPeriodOverride.deleteMany({ where: { accountId: existing.id, userId } });
        return write(tx);
      },
      "The account was changed at the same time. Please retry"
    );
  }

  // The recorded "before" must be the value this write replaces.
  return body.initialBalance !== undefined
    ? runSerializable(write, "The account was changed at the same time. Please retry")
    : write(prisma);
}

/** Marks an account archived, throwing a 404 if it isn't owned by `userId`. */
export async function archiveAccount(userId: string, id: string) {
  const existing = await prisma.account.findFirst({
    where: { id, userId }
  });
  if (!existing) throw notFound("Account");

  return prisma.account.update({
    where: { id: existing.id },
    data: { isArchived: true, archivedAt: new Date() }
  });
}

/** Un-archives a previously archived account, throwing a 404 if it isn't owned by `userId`. */
export async function restoreAccount(userId: string, id: string) {
  const existing = await prisma.account.findFirst({
    where: { id, userId }
  });
  if (!existing) throw notFound("Account");

  return prisma.account.update({
    where: { id: existing.id },
    data: { isArchived: false, archivedAt: null }
  });
}
