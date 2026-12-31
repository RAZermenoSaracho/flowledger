import { currencyFractionDigits, HOLDING_ACCOUNT_TYPES, isTradeType, type Holding } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { notFound } from "../../../utils/httpError.js";
import { calculateAccountBalance, transactionBalanceDelta } from "../../transactions/utils/transactionCalculations.js";
import { valueAccountHoldings } from "./holdings.read.service.js";

/** Rows returned per line when the request names no `limit`. */
const DEFAULT_LIMIT = 20;
const zero = new Prisma.Decimal(0);
const KEYS = ["moneyIn", "moneyOut", "transfersIn", "transfersOut", "trades", "settlements"] as const;

/** The holdings part of an investment or crypto account: each one as its value uses it, and the account's total value. */
async function holdingsPart(userId: string, account: { id: string; currency: string; type: string }, cash: Prisma.Decimal) {
  const exact = new Map<string, Prisma.Decimal>();
  const valued = (
    await valueAccountHoldings(userId, [{ ...account, currentBalance: cash }], (holding, value) => exact.set(holding.id, value))
  ).get(account.id)!;

  const row = ({ id, code, name, quantity, valuation, marketQuote }: Holding) => {
    const value = exact.get(id);
    const units = new Prisma.Decimal(quantity).times(valuation.unitPrice ?? 0);
    return {
      id,
      label: code ?? name ?? "Holding",
      quantity,
      unitPrice: valuation.unitPrice,
      priceCurrency: valuation.priceCurrency,
      pricedAt: valuation.valuedAt,
      // The rate the value was converted with, read back from the calculation itself.
      rate: value && valuation.priceCurrency !== account.currency && !units.isZero() ? value.div(units).toSignificantDigits(12).toFixed() : null,
      rateAsOf: valuation.outdatedRateAsOf ?? null,
      outdated: Boolean(valuation.outdatedRateAsOf || (valuation.source === "market" && marketQuote?.stale)),
      value: valuation.value,
      missingReason: valuation.missingReason
    };
  };

  return { total: new Prisma.Decimal(valued.valuation.value), holdings: valued.holdings.map(row), valuation: valued.valuation };
}

/**
 * How an account's balance is reached, in its currency: the opening balance plus every transaction's effect on it
 * ({@link transactionBalanceDelta}, the balance's own calculation), as money in, money out, transfers and settlements. A
 * fee is not a separate movement of the balance (applied amounts are what moves it), so rows only name it. An investment or crypto account adds one
 * line per holding and `total` is its value; an unpriced holding is disclosed, never counted as zero. `limit` caps the
 * rows of each line, never a subtotal or `count`. 404 when the account is not the user's.
 */
export async function getAccountBreakdown(userId: string, accountId: string, limit = DEFAULT_LIMIT) {
  const account = await prisma.account.findFirst({
    where: { id: accountId, userId },
    select: { id: true, type: true, currency: true, initialBalance: true }
  });
  if (!account) throw notFound("Account");
  const records = await prisma.transaction.findMany({
    where: { userId, OR: [{ accountId }, { transferToAccountId: accountId }] },
    select: {
      id: true,
      name: true,
      date: true,
      type: true,
      amount: true,
      executionCurrency: true,
      accountId: true,
      transferToAccountId: true,
      accountAmount: true,
      destinationAmount: true,
      feeAmount: true,
      feeCurrency: true,
      isSettlement: true
    },
    orderBy: [{ date: "desc" }, { id: "asc" }]
  });

  const { currency } = account;
  const digits = currencyFractionDigits(currency);
  const shown = (value: Prisma.Decimal) => value.toDecimalPlaces(digits);

  const lines = KEYS.map((key) => ({ key, sum: zero, rows: [] as typeof records }));
  for (const record of records) {
    const own = record.accountId === accountId;
    const key = record.isSettlement
      ? "settlements"
      : isTradeType(record.type)
        ? "trades"
        : !own
          ? "transfersIn"
          : record.type === "income"
            ? "moneyIn"
            : record.type === "expense"
              ? "moneyOut"
              : "transfersOut";
    const line = lines.find((item) => item.key === key)!;
    line.sum = line.sum.plus(transactionBalanceDelta(record, accountId));
    line.rows.push(record);
  }

  const balance = calculateAccountBalance(accountId, records, account.initialBalance);
  const cashRounding = lines.reduce((left, { sum }) => left.minus(shown(sum)), shown(balance).minus(shown(account.initialBalance)));
  const holding = (HOLDING_ACCOUNT_TYPES as readonly string[]).includes(account.type)
    ? await holdingsPart(userId, account, balance)
    : null;
  const total = holding ? holding.total : balance;
  const rounding = holding
    ? holding.holdings.reduce((left, { value }) => left.minus(value ?? 0), shown(total).minus(shown(balance)))
    : cashRounding;

  // Without its applied amount a record moves the balance by nothing: it is unknown, not zero.
  // A trade moves cash only on its own account, and a swap or asset transfer without a fee moves none: known, not missing.
  const applied = (record: (typeof records)[number]) => {
    const own = record.accountId === accountId;
    if (isTradeType(record.type) && (!own || record.type === "swap" || record.type === "asset_transfer")) {
      return (own ? record.accountAmount : null) ?? zero;
    }
    return own ? record.accountAmount : record.destinationAmount;
  };
  const unknownIn = (rows: typeof records) => rows.filter((record) => applied(record) === null).length;
  const row = (record: (typeof records)[number]) => {
    const effect = applied(record) === null ? null : transactionBalanceDelta(record, accountId).toFixed();
    return {
      id: record.id,
      transactionId: record.id,
      name: record.name,
      date: record.date,
      amount: record.amount.toFixed(),
      currency: record.executionCurrency,
      from: currency,
      summed: effect,
      counted: effect,
      applied: record.executionCurrency !== currency,
      rate: null,
      rateAsOf: null,
      outdated: false,
      note: [
        effect === null ? "No account amount recorded: not in the balance" : null,
        record.feeAmount && record.accountId === accountId ? `Fee of ${record.feeAmount.toFixed()} ${record.feeCurrency} recorded; the amount applied is not reduced again` : null
      ]
        .filter(Boolean)
        .join(". ") || null
    };
  };
  const line = (key: "opening" | (typeof KEYS)[number], sum: Prisma.Decimal, rows: typeof records | null) => {
    const uncounted = rows ? unknownIn(rows) : 0;
    return {
    key,
    // Nothing known in the line is unknown, not zero.
    subtotal: uncounted && uncounted === rows!.length ? null : sum.toFixed(),
    partial: uncounted > 0,
    uncounted,
    rounding: "0",
    count: rows?.length ?? null,
    currencies: [],
    rows: rows?.slice(0, limit).map(row) ?? []
    };
  };
  const uncounted = unknownIn(records);
  const unpriced = (holding?.valuation.missingCount ?? 0) > 0;
  const partial = unpriced || uncounted > 0;

  return {
    scope: "account" as const,
    currency,
    total: total.toFixed(),
    rounding: rounding.toFixed(),
    partial,
    uncounted,
    excluded: [],
    disclosures: [
      ...(unpriced ? (["rates_missing"] as const) : []),
      ...(holding?.holdings.some((item) => item.outdated) ? (["stale_prices"] as const) : [])
    ],
    settlements: { count: 0, rows: [] },
    // Trades get a line only where there are any.
    lines: [
      line("opening", account.initialBalance, null),
      ...lines.filter(({ key, rows }) => key !== "trades" || rows.length > 0).map(({ key, sum, rows }) => line(key, sum, rows))
    ],
    ...(holding ? { cash: balance.toFixed(), cashRounding: cashRounding.toFixed(), holdings: holding.holdings } : {})
  };
}
