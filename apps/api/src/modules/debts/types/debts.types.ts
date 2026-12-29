import type { Prisma } from "@prisma/client";
import type { SharedExpenseOriginInput } from "../../shared-expenses/types/sharedExpenses.types.js";

/** Minimal shared-expense-participant shape needed to derive who owes whom. */
export type DebtDirectionInput = {
  userId: string | null;
  sharedExpense: SharedExpenseOriginInput & { ownerUserId: string };
};

/** A debt with the amounts that say whether money is owed back. */
export type DebtPositionInput = DebtDirectionInput & { shareAmount: Prisma.Decimal; paidAmount: Prisma.Decimal };

/** Resolved debtor/creditor pair for a debt, or `null` for a non-shareable (transfer) transaction. */
export type DebtDirection = {
  debtorUserId: string | null;
  creditorUserId: string | null;
};

/** The creditor's approval choices; every field is optional only for the read-only preview, approval always supplies the required ones. */
export type SettlementApprovalChoices = {
  accountId?: string;
  accountAmount?: string;
  categoryId?: string;
  expenseOffsetCategoryId?: string | null;
};

/** Which party a settlement-plan failure concerns: the viewer-creditor ("you") or the debtor who made the request ("requester"). */
export type SettlementPlanSide = "you" | "requester";

/** One reason an approval would fail right now, safe to show to the creditor (no counterparty ids or ledger details). */
export type SettlementBlocker = { side: SettlementPlanSide; message: string };
