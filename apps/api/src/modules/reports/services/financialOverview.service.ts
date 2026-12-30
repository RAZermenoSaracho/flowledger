import type {
  FinancialOverview,
  FinancialOverviewDisclosure
} from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { valueAccountHoldings } from "../../accounts/services/holdings.read.service.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { balanceDebt } from "../../debts/utils/debtCalculations.js";
import { isDebtRelevantToUser } from "../../debts/utils/debtDirection.js";
import { debtInclude } from "../../debts/utils/debtInclude.js";
import { isCountedShare } from "../../debts/utils/shareAcceptance.js";
import { userLabel } from "../../users/utils/publicUser.js";
import {
  calculateAccountBalance,
  calculateMonthlyCashflow
} from "../../transactions/utils/transactionCalculations.js";
import { getOwnShareCashflowRows, shareAmounts, shareSelect } from "./shareOffsets.service.js";
import { chargedAmount } from "./chargedAmount.service.js";

type NetWorth = FinancialOverview["netWorth"];
type SavingsRate = FinancialOverview["savingsRate"];
type MetricResult<T> = { value: T; disclosures: FinancialOverviewDisclosure[] };

async function convert(converter: DisplayConverter, amount: Prisma.Decimal, from: string) {
  const { value } = await converter.convert(amount, from);
  if (!value) throw new Error(`no rate for ${from}`);
  return value;
}

function monthOf(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

function previousMonth(now: Date, timeZone: string) {
  const [year, month] = monthOf(now, timeZone).split("-").map(Number) as [number, number];
  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, "0")}`;
}

async function computeNetWorth(userId: string, currency: string): Promise<MetricResult<NetWorth>> {
  const [accounts, transactions, participants] = await Promise.all([
    prisma.account.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        type: true,
        currency: true,
        initialBalance: true,
        isArchived: true,
        providerAccounts: { select: { id: true }, take: 1 }
      }
    }),
    prisma.transaction.findMany({
      where: { userId },
      select: {
        accountId: true,
        transferToAccountId: true,
        type: true,
        accountAmount: true,
        destinationAmount: true
      }
    }),
    prisma.sharedExpenseParticipant.findMany({
      where: { OR: [{ userId }, { sharedExpense: { ownerUserId: userId } }] },
      include: debtInclude
    })
  ]);

  const disclosures = new Set<FinancialOverviewDisclosure>();
  const excluded: string[] = [];
  const balances = accounts.map((account) => ({
    account,
    balance: calculateAccountBalance(account.id, transactions, account.initialBalance)
  }));
  const active = balances.filter(({ account }) => !account.isArchived);

  if (balances.some(({ account, balance }) => account.isArchived && !balance.isZero())) {
    disclosures.add("archived_balance_excluded");
  }
  const holdingsByAccount = await valueAccountHoldings(
    userId,
    active.map(({ account }) => ({
      id: account.id,
      currency: account.currency,
      type: account.type
    }))
  );
  if (
    active.some(
      ({ account }) =>
        (account.type === "investment" || account.type === "crypto") &&
        holdingsByAccount.get(account.id)?.valuation.status === "empty"
    )
  ) {
    disclosures.add("investment_without_holdings");
  }
  if (active.some(({ account }) => account.providerAccounts.length > 0)) {
    disclosures.add("synced_balances");
  }

  const converter = createDisplayConverter(currency);
  const accountResults = await Promise.allSettled(
    active.map(({ account, balance }) => {
      const holdings = holdingsByAccount.get(account.id);
      return convert(converter, holdings ? new Prisma.Decimal(holdings.valuation.value) : balance, account.currency);
    })
  );
  let accountsTotal = new Prisma.Decimal(0);
  accountResults.forEach((result, index) => {
    const { account } = active[index]!;
    if (result.status === "rejected") {
      excluded.push(account.name);
      return;
    }
    accountsTotal = accountsTotal.plus(result.value);
    const holdings = holdingsByAccount.get(account.id);
    if (!holdings) return;
    if (holdings.holdings.some((holding) => holding.valuation.source === "market")) {
      disclosures.add("crypto_usdt_as_usd");
    }
    if (holdings.valuation.outdatedAsOf) disclosures.add("stale_prices");
    for (const holding of holdings.holdings) {
      if (holding.valuation.value === null) excluded.push(`${account.name} · ${holding.code ?? holding.name}`);
    }
  });

  const debts = participants
    .filter((debt) => isDebtRelevantToUser(debt, userId))
    .map((debt) => balanceDebt(debt));
  const awaitingAcceptance = debts.filter((d) => d.acceptance === "proposed").length;
  const counted = debts.filter((d) => isCountedShare(d) && d.outstandingAmount.gt(0));
  const debtResults = await Promise.allSettled(
    counted.map((debt) => convert(converter, debt.outstandingAmount, debt.currency))
  );
  let owedToMe = new Prisma.Decimal(0);
  let iOwe = new Prisma.Decimal(0);
  debtResults.forEach((result, index) => {
    const debt = counted[index]!;
    if (result.status === "rejected") {
      excluded.push(`${debt.user ? userLabel(debt.user) : debt.participantName}: ${debt.sharedExpense.title}`);
    } else if (debt.creditorUserId === userId) owedToMe = owedToMe.plus(result.value);
    else iOwe = iOwe.plus(result.value);
  });
  if (excluded.length) disclosures.add("rates_missing");
  if (converter.notes().disclosures.includes("stale_prices")) disclosures.add("stale_prices");
  const pricesAsOf = [
    converter.notes().pricesAsOf,
    ...[...holdingsByAccount.values()].flatMap((account) =>
      [
        account.valuation.outdatedAsOf,
        ...account.holdings.map((holding) => (holding.valuation.source === "market" ? holding.valuation.valuedAt : null))
      ]
    )
  ]
    .filter((time) => time != null)
    .sort()[0];

  return {
    value: {
      status: "ok",
      total: accountsTotal.plus(owedToMe).minus(iOwe).toNumber(),
      accounts: accountsTotal.toNumber(),
      owedToMe: owedToMe.toNumber(),
      iOwe: iOwe.toNumber(),
      partial: excluded.length > 0,
      excluded,
      awaitingAcceptance,
      ...(pricesAsOf ? { pricesAsOf } : {})
    },
    disclosures: [...disclosures]
  };
}

async function computeSavingsRate(
  userId: string,
  currency: string,
  timeZone: string,
  now: Date
): Promise<MetricResult<SavingsRate>> {
  const month = previousMonth(now, timeZone);
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  // Two-day padding on each side covers every UTC offset; rows are then bucketed exactly by month in the user's zone.
  const from = new Date(Date.UTC(year, monthNumber - 1, 1) - 2 * 86_400_000);
  const to = new Date(Date.UTC(year, monthNumber, 1) + 2 * 86_400_000);
  const inMonth = (row: { date: Date }) => monthOf(row.date, timeZone) === month;
  const where = { userId, isSettlement: false, date: { gte: from, lt: to } };
  const converter = createDisplayConverter(currency);
  const shareRows = (await getOwnShareCashflowRows(where, converter)).filter(inMonth);
  const rows = (
    await prisma.transaction.findMany({
      where: { ...where, type: { in: ["income", "expense"] } },
      select: {
        date: true,
        type: true,
        amount: true,
        accountAmount: true,
        executionCurrency: true,
        categoryId: true,
        expenseOffsetCategoryId: true,
        creditCardKind: true,
        fromDeletedCard: true,
        deletedAccountCurrency: true,
        accountId: true,
        account: { select: { type: true, currency: true } },
        ...shareSelect
      }
    })
  ).filter(inMonth);

  if (rows.length === 0 && shareRows.length === 0) return { value: { status: "no_data", month }, disclosures: [] };

  const charged = rows.map((row) => chargedAmount(row, currency));
  const disclosures: FinancialOverviewDisclosure[] = [...charged.map(({ from }) => from), ...shareRows.map((share) => share.currency)].some(
    (code) => code !== currency
  )
    ? ["past_month_current_rates"]
    : [];
  const lost = rows.some(
    (row) =>
      !row.accountId &&
      !row.deletedAccountCurrency &&
      row.executionCurrency !== currency &&
      row.accountAmount &&
      !row.accountAmount.equals(row.amount)
  );
  if (lost) disclosures.push("deleted_account_currency_unknown");
  const converted = await Promise.allSettled(
    rows.map(async ({ account, accountAmount, sharedExpense, ...row }, index) => {
      const amount = await convert(converter, charged[index]!.amount, charged[index]!.from);
      const acceptedShares = await shareAmounts({ ...row, account, accountAmount, sharedExpense }, converter);
      return { ...row, accountType: account?.type ?? null, amount, acceptedShares };
    })
  );
  if (converter.notes().disclosures.includes("stale_prices")) disclosures.push("stale_prices");
  // A share or settled amount without a rate is not rejected above, only recorded by the converter.
  if (converted.some((result) => result.status === "rejected") || converter.notes().partial) {
    return { value: { status: "unavailable_rate", month }, disclosures };
  }

  const cashflow = calculateMonthlyCashflow(
    [...converted.map((result) => (result as Exclude<typeof result, PromiseRejectedResult>).value), ...shareRows],
    {},
    timeZone
  ).find((row) => row.month === month);
  const netIncome = cashflow?.netIncome ?? 0;
  const netExpenses = cashflow?.netExpenses ?? 0;
  if (netIncome <= 0) {
    return { value: { status: "unavailable_income", month }, disclosures };
  }
  return {
    value: {
      status: "ok",
      month,
      rate: new Prisma.Decimal(netIncome)
        .minus(netExpenses)
        .div(netIncome)
        .times(100)
        .toDecimalPlaces(2)
        .toNumber(),
      netIncome,
      netExpenses
    },
    disclosures
  };
}

/**
 * Builds the Profile financial overview for one user: estimated net worth and last-complete-month savings rate,
 * both in the preferred currency (USD fallback). The metrics are computed independently, so a failure in one
 * yields `status: "error"` for it while the other is still returned. `now` is injectable for tests.
 */
export async function getFinancialOverview(
  userId: string,
  requestTimeZone?: string,
  now = new Date()
): Promise<FinancialOverview> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { preferredCurrency: true }
  });
  const timeZone = await resolveEffectiveTimeZone(userId, requestTimeZone);
  const currency = (user.preferredCurrency || "USD").toUpperCase();
  const [netWorth, savingsRate] = await Promise.allSettled([
    computeNetWorth(userId, currency),
    computeSavingsRate(userId, currency, timeZone, now)
  ]);
  const disclosures = new Set<FinancialOverviewDisclosure>();
  for (const result of [netWorth, savingsRate]) {
    if (result.status === "fulfilled") result.value.disclosures.forEach((d) => disclosures.add(d));
  }

  return {
    currency,
    netWorth: netWorth.status === "fulfilled" ? netWorth.value.value : { status: "error" },
    savingsRate:
      savingsRate.status === "fulfilled" ? savingsRate.value.value : { status: "error" },
    disclosures: [...disclosures]
  };
}
