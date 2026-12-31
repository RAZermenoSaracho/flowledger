import {
  ACCEPTS_CRYPTO_TYPE_MESSAGE,
  allowedHoldingKinds,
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

/**
 * The `acceptsCrypto` value this update writes, or nothing when it leaves it alone, after rejecting (400) a change of
 * type or flag that holdings would violate. `row` and the holding counts are read through `tx`, so the check and the
 * write share one snapshot.
 */
async function assetPatch(
  tx: Prisma.TransactionClient,
  row: { id: string; type: string; acceptsCrypto: boolean },
  userId: string,
  body: UpdateAccountInput
): Promise<{ acceptsCrypto?: boolean }> {
  const type = body.type ?? row.type;
  if (body.acceptsCrypto && type !== "investment") {
    throw badRequest(ACCEPTS_CRYPTO_TYPE_MESSAGE, {
      issues: { formErrors: [], fieldErrors: { acceptsCrypto: [ACCEPTS_CRYPTO_TYPE_MESSAGE] } }
    });
  }
  let acceptsCrypto = body.acceptsCrypto;
  if (type !== "investment") acceptsCrypto = body.type === undefined ? acceptsCrypto : false;
  else if (row.type === "crypto") acceptsCrypto ??= true;

  const holdings = { accountId: row.id, userId };
  const next = allowedHoldingKinds({ type, acceptsCrypto: acceptsCrypto ?? row.acceptsCrypto });
  const lost = allowedHoldingKinds(row).filter((kind) => !next.includes(kind));
  let message: string | null = null;
  if (!(HOLDING_ACCOUNT_TYPES as readonly string[]).includes(type)) {
    if (body.type !== undefined && (await tx.holding.count({ where: holdings })) > 0) {
      message = "Remove the account's holdings before changing it to a type that cannot hold them";
    }
  } else if (lost.length > 0 && (await tx.holding.count({ where: { ...holdings, kind: { in: lost } } })) > 0) {
    message =
      type === "crypto"
        ? "Remove the holdings a Crypto account cannot keep (stocks, ETFs and other assets) before changing the account type"
        : "Remove the account's crypto holdings before it stops accepting crypto";
  }
  if (message) {
    const field = type === "investment" ? "acceptsCrypto" : "type";
    throw badRequest(message, { issues: { formErrors: [], fieldErrors: { [field]: [message] } } });
  }
  return acceptsCrypto === undefined ? {} : { acceptsCrypto };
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
 * Changing to a type that cannot hold holdings while holdings exist is a 400 naming `type`; a change of `type` or `acceptsCrypto`
 * that would stop accepting a held kind is a 400 naming the field, and `acceptsCrypto` follows {@link assetPatch}. Moving the type away from `credit_card` clears the six card fields
 * and deletes the card's billing period overrides. A change of the card's cycle fields is a 400 naming the period when it would invalidate an existing period override;
 * that check and the write run in one Serializable transaction, and a serialization failure is a 409.
 * A type or `acceptsCrypto` change runs its holdings check and the write in one Serializable transaction too, so it cannot interleave with a concurrent holdings edit (409 on a serialization failure).
 * The savings goal follows {@link goalPatch}: 400 naming `goalAmount`/`goalDate` for a goal on a card, a date without an amount or excess precision.
 * A currency change to one the account holds as cash is a 400 naming `currency`, checked in a Serializable transaction.
 * `removeHoldingIds` deletes those holdings first, in that same transaction (404 for one that is not this account's),
 * so nothing is saved unless the whole request is.
 * A request with a goal field re-reads the row and writes in one Serializable transaction (409 on a serialization failure).
 */
export async function updateAccount(userId: string, id: string, input: UpdateAccountInput) {
  const { removeHoldingIds = [], ...body } = input;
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
  const setsAssets = body.type !== undefined || body.acceptsCrypto !== undefined;
  // Goal and asset rules are checked against the row as the transaction sees it, so a concurrent change of type,
  // currency, amount or flag cannot slip between the check and the write.
  const write = async (tx: Prisma.TransactionClient) => {
    const row =
      setsGoal || setsAssets ? await tx.account.findFirst({ where: { id: existing.id, userId } }) : existing;
    if (!row) throw notFound("Account");
    // Removed first, so one request can drop the cash of the currency the account is changing to.
    if (removeHoldingIds.length > 0) {
      const ids = [...new Set(removeHoldingIds)];
      const { count } = await tx.holding.deleteMany({ where: { id: { in: ids }, accountId: existing.id, userId } });
      if (count !== ids.length) throw notFound("Holding");
    }
    const currencyChanges = body.currency !== undefined && body.currency !== row.currency;
    if (
      currencyChanges &&
      (await tx.holding.count({ where: { accountId: existing.id, userId, kind: "fiat", code: body.currency } })) > 0
    ) {
      const message = `This account holds ${body.currency} cash; remove that holding before changing the account to ${body.currency}`;
      throw badRequest(message, { issues: { formErrors: [], fieldErrors: { currency: [message] } } });
    }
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
      data: {
        ...cleared,
        ...body,
        ...goalPatch(row, body, currencyChanges),
        ...(setsAssets ? await assetPatch(tx, row, userId, body) : {})
      }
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

  if (leavesCard || setsAssets || changesCurrency || setsGoal || removeHoldingIds.length > 0) {
    return runSerializable(
      async (tx) => {
        if (changesCardCurrency) await assertNoStatementAmount(tx, existing.id, userId);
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
