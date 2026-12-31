import { currencyFractionDigits, type AccountContributions, type TransactionType } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import type { DisplayConverter } from "../../currencies/utils/displayConverter.js";

type AmountValue = Prisma.Decimal.Value;

type AccountBalanceTransaction = {
  accountId: string | null;
  transferToAccountId?: string | null;
  type: TransactionType;
  accountAmount: AmountValue | null;
  destinationAmount?: AmountValue | null;
};

type CashflowTransaction = {
  date: Date;
  type: TransactionType;
  amount: AmountValue;
  categoryId?: string | null;
  expenseOffsetCategoryId?: string | null;
  accountType?: string | null;
  /**
   * Accepted shares taken off this row's net figure, in the row's month and category: others' shares of an expense or a
   * shared income, negative for the user's own share of someone else's.
   */
  acceptedShares?: AmountValue;
  /** `acceptedShares` is the user's own share: it is summed and converted apart from others' shares, as in the other reports. */
  own?: boolean;
  /** The currency of `amount` and `acceptedShares`; needed with a converter. */
  currency?: string;
  creditCardKind?: string | null;
  fromDeletedCard?: boolean;
};

export const REPORT_TRANSACTION_TYPES = ["income", "expense"] as const;
type ReportTransactionType = (typeof REPORT_TRANSACTION_TYPES)[number];

function isReportTransactionType(
  type: TransactionType
): type is ReportTransactionType {
  return REPORT_TRANSACTION_TYPES.some((reportType) => reportType === type);
}

/**
 * The signed effect of one transaction on `accountId`'s native balance: income, a `sell` and transfer-in add
 * (`accountAmount` / `destinationAmount`); expense, transfer-out and the other trades subtract `accountAmount`, which for
 * a trade is only the cash it moved (none for a `swap` or `asset_transfer` without a cash fee); an unrelated transaction is
 * zero. Throws on a type this code does not know, so no such row is ever counted as something else.
 */
export function transactionBalanceDelta(
  transaction: AccountBalanceTransaction,
  accountId: string
): Prisma.Decimal {
  if (transaction.accountId === accountId) {
    const applied = new Prisma.Decimal(transaction.accountAmount ?? 0);
    switch (transaction.type) {
      case "income":
      case "sell":
        return applied;
      case "expense":
      case "transfer":
      case "buy":
      case "swap":
      case "asset_transfer":
        return applied.negated();
      default: {
        const unknown: never = transaction.type;
        throw new Error(`Unknown transaction type: ${String(unknown)}`);
      }
    }
  }

  if (
    transaction.type === "transfer" &&
    transaction.transferToAccountId === accountId
  ) {
    return new Prisma.Decimal(transaction.destinationAmount ?? 0);
  }

  return new Prisma.Decimal(0);
}

/**
 * Sums recorded native transfer amounts, excluding self-transfers and counting missing amounts separately.
 * Totals and net are rounded independently once to the account currency's minor units; no rates are applied.
 */
export function calculateAccountContributions(
  accountId: string,
  currency: string,
  transactions: AccountBalanceTransaction[]
): AccountContributions {
  let incoming = new Prisma.Decimal(0);
  let outgoing = new Prisma.Decimal(0);
  let transferCount = 0;
  let excludedCount = 0;
  for (const transaction of transactions) {
    if (transaction.type !== "transfer") continue;
    const isIncoming = transaction.transferToAccountId === accountId && transaction.accountId !== accountId;
    const isOutgoing = transaction.accountId === accountId && transaction.transferToAccountId !== accountId;
    if (!isIncoming && !isOutgoing) continue;
    const amount = isIncoming ? transaction.destinationAmount : transaction.accountAmount;
    if (amount == null) {
      excludedCount++;
      continue;
    }
    if (isIncoming) incoming = incoming.plus(amount);
    else outgoing = outgoing.plus(amount);
    transferCount++;
  }
  const digits = currencyFractionDigits(currency);
  return {
    currency,
    incoming: incoming.toFixed(digits),
    outgoing: outgoing.toFixed(digits),
    net: incoming.minus(outgoing).toFixed(digits),
    transferCount,
    excludedCount
  };
}

/**
 * Computes an account's native balance with exact decimal arithmetic:
 * `initialBalance` plus the sum of {@link transactionBalanceDelta}.
 * A transfer fee is never subtracted here; the applied amounts already include its effect.
 */
export function calculateAccountBalance(
  accountId: string,
  transactions: AccountBalanceTransaction[],
  initialBalance: AmountValue = 0
): Prisma.Decimal {
  return transactions.reduce(
    (balance, transaction) =>
      balance.plus(transactionBalanceDelta(transaction, accountId)),
    new Prisma.Decimal(initialBalance)
  );
}

/** Attaches `currentBalance` (a `Prisma.Decimal`, see {@link calculateAccountBalance}) to each account. */
export function withAccountBalances<
  TAccount extends { id: string; initialBalance?: AmountValue }
>(accounts: TAccount[], transactions: AccountBalanceTransaction[]) {
  return accounts.map((account) => ({
    ...account,
    currentBalance: calculateAccountBalance(
      account.id,
      transactions,
      account.initialBalance ?? 0
    )
  }));
}

/** The sums a month's figures are made of. Each is added per currency and converted once, as the other reports do. */
type CashflowLine =
  | "grossIncome"
  | "incomeRefunds"
  | "incomeOthers"
  | "incomeOwn"
  | "grossExpenses"
  | "refunds"
  | "expenseOthers"
  | "expenseOwn";

/**
 * Aggregates transactions into per-month cashflow buckets, optionally narrowed by category.
 * Income on a `credit_card` account (`accountType`), or unlinked from a deleted card (`fromDeletedCard`, or a `creditCardKind`), is a debt credit, not income: it is skipped for income totals but still counts as an expense reimbursement when it has an offset category.
 * Months are bucketed in `timeZone` (an IANA name), defaulting to UTC. Amounts are added per month, figure part and
 * `currency`, then converted once by `converter` (omitted: every row is already in one currency). A part with no rate is
 * left out and recorded by the converter; a month with nothing convertible has no row. Sums are exact `Decimal`s; the
 * returned figures are numbers.
 */
export async function calculateMonthlyCashflow(
  transactions: CashflowTransaction[],
  filters: { categoryId?: string | null; categoryIds?: string[] | null } = {},
  timeZone = "UTC",
  converter?: Pick<DisplayConverter, "currency" | "convert">
) {
  const monthFormat = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit"
  });
  const categoryIds =
    filters.categoryIds && filters.categoryIds.length
      ? filters.categoryIds
      : filters.categoryId
        ? [filters.categoryId]
        : [];
  const categoryIdSet = new Set(categoryIds);
  const monthly = new Map<string, Map<CashflowLine, Map<string, Prisma.Decimal>>>();

  for (const transaction of transactions) {
    if (!isReportTransactionType(transaction.type)) {
      continue;
    }

    const parts = monthFormat.formatToParts(transaction.date);
    const month = `${parts.find(({ type }) => type === "year")!.value}-${parts.find(({ type }) => type === "month")!.value}`;
    const lines = monthly.get(month) ?? new Map<CashflowLine, Map<string, Prisma.Decimal>>();
    monthly.set(month, lines);
    const add = (line: CashflowLine, value: AmountValue) => {
      if (new Prisma.Decimal(value).isZero()) return;
      const sums = lines.get(line) ?? new Map<string, Prisma.Decimal>();
      const currency = transaction.currency ?? "";
      sums.set(currency, (sums.get(currency) ?? new Prisma.Decimal(0)).plus(value));
      lines.set(line, sums);
    };
    const shares = transaction.acceptedShares ?? 0;
    const matchesCategory =
      !categoryIdSet.size ||
      (transaction.categoryId
        ? categoryIdSet.has(transaction.categoryId)
        : false);
    const matchesOffsetCategory =
      !categoryIdSet.size ||
      (transaction.expenseOffsetCategoryId
        ? categoryIdSet.has(transaction.expenseOffsetCategoryId)
        : false);

    if (transaction.type === "expense") {
      if (!matchesCategory) continue;
      add("grossExpenses", transaction.amount);
      add(transaction.own ? "expenseOwn" : "expenseOthers", shares);
      continue;
    }

    const isCardIncome =
      transaction.accountType === "credit_card" || (!transaction.accountType && Boolean(transaction.fromDeletedCard || transaction.creditCardKind));
    if (transaction.expenseOffsetCategoryId && matchesOffsetCategory) {
      add("refunds", transaction.amount);
    }
    if (matchesCategory && !isCardIncome) {
      add("grossIncome", transaction.amount);
      if (transaction.expenseOffsetCategoryId) add("incomeRefunds", transaction.amount);
      else add(transaction.own ? "incomeOwn" : "incomeOthers", shares);
    }
  }

  const months = [];
  for (const [month, lines] of monthly) {
    const totals = new Map<CashflowLine, Prisma.Decimal>();
    let converted = 0;
    let missing = 0;
    for (const [line, sums] of lines) {
      for (const [currency, sum] of sums) {
        const value = converter ? (await converter.convert(sum, currency)).value : sum;
        if (!value) {
          missing += 1;
          continue;
        }
        converted += 1;
        totals.set(line, (totals.get(line) ?? new Prisma.Decimal(0)).plus(value));
      }
    }
    if (missing && !converted) continue;
    const total = (...names: CashflowLine[]) => names.reduce((sum, name) => sum.plus(totals.get(name) ?? 0), new Prisma.Decimal(0));
    const grossIncome = total("grossIncome");
    const grossExpenses = total("grossExpenses");
    const expenseReimbursements = total("refunds", "expenseOthers", "expenseOwn");
    const incomeOffsets = total("incomeRefunds", "incomeOthers", "incomeOwn");
    months.push({
      month,
      income: grossIncome.toNumber(),
      expenses: grossExpenses.toNumber(),
      grossExpenses: grossExpenses.toNumber(),
      expenseReimbursements: expenseReimbursements.toNumber(),
      netExpenses: grossExpenses.minus(expenseReimbursements).toNumber(),
      grossIncome: grossIncome.toNumber(),
      incomeOffsets: incomeOffsets.toNumber(),
      netIncome: grossIncome.minus(incomeOffsets).toNumber(),
      balance: grossIncome.minus(grossExpenses).toNumber()
    });
  }
  return months;
}
