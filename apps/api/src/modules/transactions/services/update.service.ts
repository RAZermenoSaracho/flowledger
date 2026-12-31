import { isTradeType, TRADE_READ_ONLY_MESSAGE } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { isBareDate, resolveDateInput, type UpdateTransactionInput } from "@flowledger/shared";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { prisma } from "../../../db/prisma.js";
import { badRequest, notFound } from "../../../utils/httpError.js";
import {
  assertExpenseOffsetAllowed,
  assertGroupRelations,
  assertOwnedRelations,
  assertTransferAllowed,
  findAccountCurrencies,
  resolveCreditCardKind
} from "./transactionValidation.service.js";
import { isCancelled } from "../../shared-expenses/utils/corrections.js";
import { resolveAppliedAmounts } from "../utils/appliedAmounts.js";
import { keepingBankBalances } from "../../accounts/services/openingBalance.service.js";
import { financialFieldsChanged, financialSnapshot } from "../utils/transactionCorrection.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { applySharedExpenseToTransaction } from "../../shared-expenses/services/apply.service.js";
import { assertCurrencyMovable, fieldError } from "../../shared-expenses/utils/shareGuards.js";
import { resolveTransactionCurrencyFields, revalueForAmount } from "../utils/transactionCurrency.js";
import { isSettlementLinked } from "./transactionWhere.service.js";

/** Updates a transaction's fields (a bare `date` becomes 12:00 local in the effective time zone: `input.timeZone`, else the profile zone, else UTC), re-validating relations, re-resolving applied amounts (a cross-currency edit must restate them, else 400) and currency fields when amount/currency/type/account change, appending a `TransactionCorrection` when a financial field changes, and applying `sharedExpense` (enable/edit/disable) atomically through `applySharedExpenseToTransaction`; a type change re-proposes or removes sharing under the same guards. An account or destination account equal to the stored one is not re-validated, so a link to an archived account survives unrelated edits (a changed one must be active). Removing the group clears the group-scoped category and expense-offset category unless new ones are supplied. Throws a 400 addressed to `amount` when the new amount is below the sum of existing participant shares, and one to `executionCurrency` when a shared transaction changes currency without restating them. */
export async function updateTransaction(userId: string, id: string, input: UpdateTransactionInput) {
  const { sharedExpense: sharedExpenseInput, timeZone: requestTimeZone, confirm, ...body } = input;
  const existing = await prisma.transaction.findFirst({
    where: { id, userId },
    include: {
      providerImportedTransaction: { select: { id: true } },
      sharedExpense: {
        include: {
          participants: {
            include: { settlementRequests: true }
          }
        }
      }
    }
  });
  if (!existing) throw notFound("Transaction");
  if (isTradeType(existing.type)) throw badRequest(TRADE_READ_ONLY_MESSAGE);

  // Shares are stored in the currency they were proposed in, so it only moves when the same edit restates them.
  const currencyChanged =
    body.executionCurrency !== undefined && body.executionCurrency !== existing.executionCurrency;
  const liveShares = (existing.sharedExpense?.participants ?? []).filter((share) => !isCancelled(share));
  if (currencyChanged && liveShares.length && body.type !== "transfer" && sharedExpenseInput?.enabled !== false) {
    liveShares.forEach(assertCurrencyMovable);
    if (!sharedExpenseInput?.participants) {
      throw fieldError("executionCurrency", "Enter the shares again in the new currency.");
    }
  }

  if (body.amount !== undefined && existing.sharedExpense && !sharedExpenseInput) {
    const shares = existing.sharedExpense.participants.reduce(
      (sum, participant) => sum.plus(participant.shareAmount),
      new Prisma.Decimal(0)
    );
    if (new Prisma.Decimal(body.amount).lt(shares)) {
      throw badRequest("Amount cannot be below the sum of participant shares", {
        issues: {
          formErrors: [],
          fieldErrors: { amount: ["Amount cannot be below the sum of participant shares"] }
        }
      });
    }
  }

  const isSettlement = body.isSettlement ?? existing.isSettlement;
  if (isSettlement !== existing.isSettlement && (await isSettlementLinked(userId, existing.id))) {
    throw fieldError("isSettlement", "This record belongs to a settlement, so its mark cannot be changed");
  }
  const staysShared = sharedExpenseInput ? sharedExpenseInput.enabled : Boolean(existing.sharedExpense);
  if (isSettlement && (staysShared || (body.type ?? existing.type) === "transfer")) {
    throw fieldError("isSettlement", "Only an income or expense that is not shared can be a settlement");
  }

  const removesGroup = body.groupId === null && existing.groupId !== null;
  const clearsCategory = removesGroup && body.categoryId === undefined;
  const relationInput = {
    accountId:
      body.accountId !== undefined ? body.accountId : existing.accountId,
    transferToAccountId:
      body.transferToAccountId !== undefined
        ? body.transferToAccountId
        : existing.transferToAccountId,
    groupId: body.groupId !== undefined ? body.groupId : existing.groupId,
    categoryId: clearsCategory
      ? null
      : body.categoryId !== undefined
        ? body.categoryId
        : existing.categoryId,
    expenseOffsetCategoryId: removesGroup && body.expenseOffsetCategoryId === undefined
      ? null
      : body.expenseOffsetCategoryId !== undefined
        ? body.expenseOffsetCategoryId
        : existing.expenseOffsetCategoryId
  };

  assertExpenseOffsetAllowed({
    type: body.type !== undefined ? body.type : existing.type,
    expenseOffsetCategoryId: relationInput.expenseOffsetCategoryId
  });
  assertTransferAllowed({
    type: body.type !== undefined ? body.type : existing.type,
    accountId: relationInput.accountId,
    transferToAccountId: relationInput.transferToAccountId,
    categoryId: relationInput.categoryId,
    expenseOffsetCategoryId: relationInput.expenseOffsetCategoryId,
    groupId: relationInput.groupId
  });
  const groupStays = relationInput.groupId === existing.groupId;
  const categoryUnchanged = groupStays && relationInput.categoryId === existing.categoryId;
  const offsetUnchanged =
    groupStays && relationInput.expenseOffsetCategoryId === existing.expenseOffsetCategoryId;
  await assertOwnedRelations(userId, {
    accountId: body.accountId === existing.accountId ? undefined : body.accountId,
    transferToAccountId:
      body.transferToAccountId === existing.transferToAccountId ? undefined : body.transferToAccountId,
    categoryId: categoryUnchanged ? undefined : body.categoryId,
    expenseOffsetCategoryId:
      !offsetUnchanged &&
      (body.expenseOffsetCategoryId !== undefined || body.groupId !== undefined)
        ? relationInput.expenseOffsetCategoryId
        : undefined,
    groupId: relationInput.groupId
  });
  await assertGroupRelations(userId, {
    ...relationInput,
    groupUnchanged: relationInput.groupId === existing.groupId && !sharedExpenseInput,
    categoryUnchanged,
    expenseOffsetUnchanged: offsetUnchanged,
    categoryId:
      body.categoryId !== undefined || body.groupId !== undefined
        ? relationInput.categoryId
        : undefined
  });

  const mergedType = body.type !== undefined ? body.type : existing.type;
  const cardKindInput = {
    type: mergedType,
    accountId: relationInput.accountId,
    expenseOffsetCategoryId: relationInput.expenseOffsetCategoryId
  };
  const explicitKind = body.creditCardKind !== undefined;
  // Income unlinked by a card deletion keeps its kind while it has no account; the kind is what keeps it out of income.
  const keepsCardCredit =
    existing.accountId === null &&
    !cardKindInput.accountId &&
    cardKindInput.type === "income" &&
    existing.creditCardKind !== null &&
    (body.creditCardKind ?? existing.creditCardKind) === existing.creditCardKind;
  const creditCardKind = keepsCardCredit
    ? existing.creditCardKind
    : await resolveCreditCardKind(
        userId,
        { ...cardKindInput, creditCardKind: explicitKind ? body.creditCardKind : existing.creditCardKind },
        { lenient: !explicitKind }
      );
  const mergedExecutionCurrency = body.executionCurrency ?? existing.executionCurrency;
  const amountChanged = body.amount !== undefined;
  const baseChanged =
    amountChanged ||
    mergedType !== existing.type ||
    mergedExecutionCurrency !== existing.executionCurrency;
  const financialInputPresent =
    baseChanged ||
    body.accountId !== undefined ||
    body.transferToAccountId !== undefined ||
    body.accountAmount !== undefined ||
    body.destinationAmount !== undefined ||
    body.feeAmount !== undefined ||
    body.feeCurrency !== undefined;

  let appliedAmounts: ReturnType<typeof resolveAppliedAmounts> | undefined;
  if (financialInputPresent) {
    const currencies = await findAccountCurrencies(
      userId,
      relationInput.accountId,
      relationInput.transferToAccountId
    );
    const sourceUnchanged = !baseChanged && relationInput.accountId === existing.accountId;
    const destinationUnchanged =
      !baseChanged && relationInput.transferToAccountId === existing.transferToAccountId;
    // With no account before or after, the stored amount is history (a deleted account's): a rename keeps it, and so does
    // a correction of the currency alone, since the charge cannot be restated. A new amount drops it.
    // Transfers need no such case: they cannot be saved without both accounts.
    // `baseChanged` also counts an amount merely sent back, as the web form does; here only a different one counts.
    const keepsSource =
      !relationInput.accountId &&
      !existing.accountId &&
      mergedType === existing.type &&
      (body.amount === undefined || existing.amount.equals(body.amount));
    appliedAmounts = resolveAppliedAmounts({
      type: mergedType,
      amount: body.amount ?? existing.amount.toFixed(),
      executionCurrency: mergedExecutionCurrency,
      ...currencies,
      accountAmount:
        body.accountAmount ?? (sourceUnchanged && !keepsSource ? existing.accountAmount?.toFixed() : undefined),
      destinationAmount:
        body.destinationAmount ??
        (destinationUnchanged ? existing.destinationAmount?.toFixed() : undefined),
      feeAmount: body.feeAmount === undefined ? existing.feeAmount?.toFixed() : body.feeAmount,
      feeCurrency: body.feeCurrency === undefined ? existing.feeCurrency : body.feeCurrency
    });
    if (keepsSource) appliedAmounts.accountAmount = existing.accountAmount;
  }

  let currencyFields:
    | Awaited<ReturnType<typeof resolveTransactionCurrencyFields>>
    | { amountInPreferredCurrency: Prisma.Decimal | null }
    | undefined;
  // A client sending the stored number back without naming a currency has not restated it: its currency (or lack of one) stays.
  const echoed =
    body.amountInPreferredCurrency !== undefined &&
    body.valueCurrency === undefined &&
    (existing.amountInPreferredCurrency?.equals(body.amountInPreferredCurrency) ?? false);
  const typedValue =
    echoed && !currencyChanged && (body.amount === undefined || existing.amount.equals(body.amount))
      ? undefined
      : body.amountInPreferredCurrency;
  if (currencyChanged || typedValue !== undefined || body.amount !== undefined) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { preferredCurrency: true }
    });
    if (currencyChanged || typedValue !== undefined) {
      currencyFields = await resolveTransactionCurrencyFields({
        executionCurrency: body.executionCurrency ?? existing.executionCurrency,
        amount: body.amount ?? existing.amount,
        preferredCurrency: user.preferredCurrency,
        amountInPreferredCurrency: typedValue,
        valueCurrency: echoed ? (existing.valueCurrency ?? undefined) : body.valueCurrency
      });
      if (echoed) currencyFields = { ...currencyFields, valueCurrency: existing.valueCurrency };
    } else if (!existing.amount.equals(body.amount!)) {
      currencyFields = revalueForAmount(existing, body.amount!, user.preferredCurrency);
    }
  }

  const date = body.date
    ? resolveDateInput(body.date, isBareDate(body.date) ? await resolveEffectiveTimeZone(userId, requestTimeZone) : "UTC")
    : undefined;

  // An account on the side reports count, or another type, replaces what a deleted account left on the row.
  const replacesDeletedAccount =
    mergedType !== existing.type ||
    Boolean(mergedType === "transfer" ? relationInput.transferToAccountId : relationInput.accountId);

  const run = <T,>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    // Both a shared record's corrections and an imported row's opening balance are judged against what was read before
    // writing, so neither edit may interleave with another.
    sharedExpenseInput || existing.sharedExpense || existing.providerImportedTransaction
      ? runSerializable(fn, SHARED_EXPENSE_RETRY_MESSAGE)
      : prisma.$transaction(fn);
  return run(async (tx) => {
    const updatedTransaction = await keepingBankBalances(tx, userId, [existing.id], "transaction_edit", () =>
      tx.transaction.update({
        where: { id: existing.id },
        data: {
          ...body,
          amountInPreferredCurrency: undefined,
          valueCurrency: undefined,
          ...(clearsCategory ? { categoryId: null } : {}),
          ...(removesGroup && body.expenseOffsetCategoryId === undefined ? { expenseOffsetCategoryId: null } : {}),
          ...(date ? { date } : {}),
          ...(explicitKind || existing.creditCardKind ? { creditCardKind } : {}),
          ...(existing.fromDeletedCard && replacesDeletedAccount ? { fromDeletedCard: false } : {}),
          ...(existing.deletedAccountCurrency && replacesDeletedAccount ? { deletedAccountCurrency: null } : {}),
          ...currencyFields,
          ...appliedAmounts
        },
        include: {
          account: true,
          transferToAccount: true,
          category: true,
          expenseOffsetCategory: true,
          group: { omit: { currency: true } }
        }
      })
    );

    const previous = financialSnapshot(existing);
    const corrected = financialSnapshot(updatedTransaction);
    if (financialFieldsChanged(previous, corrected)) {
      await tx.transactionCorrection.create({
        data: {
          transactionId: existing.id,
          userId,
          action: "update",
          previous,
          corrected
        }
      });
    }

    const typeChanged = updatedTransaction.type !== existing.type;
    if (sharedExpenseInput || (existing.sharedExpense && (typeChanged || body.amount !== undefined))) {
      await applySharedExpenseToTransaction(tx, userId, updatedTransaction, existing.type, sharedExpenseInput, confirm);
    }

    // Participants file their share under a category of the record's kind; one of the other kind is cleared.
    const kind = (record: { type: string; expenseOffsetCategoryId: string | null }) =>
      record.type === "income" && !record.expenseOffsetCategoryId ? "income" : "expense";
    if (existing.sharedExpense && kind(updatedTransaction) !== kind(existing)) {
      await tx.sharedExpenseParticipant.updateMany({
        where: { sharedExpense: { transactionId: existing.id }, category: { type: { not: kind(updatedTransaction) } } },
        data: { categoryId: null }
      });
    }

    // Checked after the row is locked by the update above: a share may have been committed since `existing` was read.
    if (isSettlement && !existing.isSettlement && (await tx.sharedExpense.count({ where: { transactionId: existing.id } })) > 0) {
      throw fieldError("isSettlement", "Only an income or expense that is not shared can be a settlement");
    }

    return updatedTransaction;
  });
}
