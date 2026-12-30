import { LIST_QUERY_FIELDS, localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import type { WhereInput } from "datasieve";
import { prisma } from "../../../db/prisma.js";
import { createSieve } from "../../../db/sieve.js";
import type { RawWhereNode } from "../../../db/sieve.types.js";
import { parseQueryParam } from "../../../utils/parseQueryParam.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { calculateAccountContributions, withAccountBalances } from "../../transactions/utils/transactionCalculations.js";
import { accountListItemWithSyncSummary } from "../utils/accountSyncSummary.js";
import { goalProgress } from "../utils/goalProgress.js";
import { valueAccountHoldings } from "./holdings.read.service.js";
import type { AccountGoalColumns, AccountListRecord, AccountsQueryInput } from "../types/accounts.types.js";
import { loadHistoricalImports, loadOpeningBalanceChanges, openingBalanceOf } from "./openingBalance.service.js";
import type { OpeningBalanceChange } from "../types/openingBalance.types.js";

const accountInclude = {
  providerAccounts: {
    include: {
      connection: {
        select: {
          id: true,
          institutionId: true,
          institutionName: true,
          status: true,
          failureReason: true,
          requiresManualReconnect: true,
          lastSyncAt: true,
          lastSyncSuccessAt: true,
          lastSyncFailureAt: true
        }
      }
    },
    sort: [{ field: "updatedAt", direction: "desc" as const }]
  }
} as const;

const accountsSieve = createSieve(prisma.account, {
  fields: LIST_QUERY_FIELDS.accounts,
  include: accountInclude
});

async function withPreferredCurrencyBalances<
  TAccount extends { currency: string; currentBalance: Prisma.Decimal }
>(accounts: TAccount[], preferredCurrency: string | null) {
  const converter = preferredCurrency ? createDisplayConverter(preferredCurrency) : null;
  return Promise.all(
    accounts.map(async (account) => {
      const { value, status, asOf } = converter
        ? await converter.convert(account.currentBalance, account.currency)
        : { value: account.currentBalance, status: undefined, asOf: undefined };
      return {
        ...account,
        currentBalanceInPreferredCurrency: value?.toNumber() ?? null,
        ...(status ? { rateStatus: status } : {}),
        ...(asOf ? { rateAsOf: asOf } : {})
      };
    })
  );
}

// "source" ("manual" | "synced") isn't a real Account column — it's
// whether the account has any linked ProviderAccount, which DSQL can't
// express directly: `exists`/`notExists` only ever compile to an *empty*
// `{some:{}}`/`{none:{}}` (see @razsdev/datasieve-prisma's translate/where.ts),
// and the frontend's Operator type deliberately excludes exists/notExists
// entirely (they're relation-only, no UI for them). So the frontend sends
// ordinary enum conditions on a virtual "source" field, and this rewrites
// each one, wherever it appears in the tree, into the real
// providerAccounts exists/notExists condition it means — same pattern as
// transactions' classification/transactionFilterType virtual fields.
function sourceCondition(
  op: string,
  value: unknown
): WhereInput<AccountListRecord> {
  const values = Array.isArray(value) ? value : [value];
  const wantsSynced = values.includes("synced");
  const wantsManual = values.includes("manual");
  const matchesSynced = op === "!=" || op === "notIn" ? !wantsSynced : wantsSynced;
  const matchesManual = op === "!=" || op === "notIn" ? !wantsManual : wantsManual;

  if (matchesSynced && matchesManual) {
    // Both sources match: an unconstrained (always-true) condition.
    return { field: "id", op: "isNotNull" };
  }
  if (matchesSynced) {
    return { field: "providerAccounts", op: "exists" };
  }
  if (matchesManual) {
    return { field: "providerAccounts", op: "notExists" };
  }
  // Neither source matches: an unsatisfiable condition.
  return { field: "id", op: "isNull" };
}

function expandVirtualConditions(
  node: RawWhereNode | undefined
): WhereInput<AccountListRecord> | undefined {
  if (!node) return undefined;

  if ("and" in node) {
    return {
      and: node.and
        .map((child) => expandVirtualConditions(child))
        .filter((child) => child !== undefined)
    };
  }
  if ("or" in node) {
    return {
      or: node.or
        .map((child) => expandVirtualConditions(child))
        .filter((child) => child !== undefined)
    };
  }
  if ("not" in node) {
    const inner = expandVirtualConditions(node.not);
    return inner ? { not: inner } : undefined;
  }

  if (node.field === "source") {
    return sourceCondition(node.op, node.value);
  }

  return node as WhereInput<AccountListRecord>;
}

/** The account's opening balance and how it got there; null when it has no bank snapshot and was never changed. */
function openingBalanceSummary(
  account: { providerAccounts?: { balanceAsOf?: Date | null }[] },
  balance: Prisma.Decimal,
  changes: OpeningBalanceChange[]
) {
  const balanceAsOf = account.providerAccounts?.find((link) => link.balanceAsOf)?.balanceAsOf ?? null;
  return balanceAsOf || changes.length ? { balance: balance.toFixed(), balanceAsOf, changes } : null;
}

/** Lists a user's accounts per a DSQL query, enriched with computed balances (in both native and preferred currency), `transactionCount` (transactions referencing the account as either transfer leg; with `holdingsValuation.holdingCount` it is the delete impact the web confirmation dialog shows), provider sync summaries, native transfer `contributions` (null for non-holding types), `holdingsValuation` (the holdings aggregate, `empty` for holding accounts without positions, `null` for other account types), and `goal` (savings goal progress; `null` without a goal, while archived or on a credit card). A goal's current amount is the holdings value for holding accounts, else the balance. */
export async function listAccounts(userId: string, rawQuery: string | undefined) {
  const input = parseQueryParam<AccountsQueryInput>(rawQuery, "accounts");
  const expandedWhere = expandVirtualConditions(input.where);
  const userCondition: WhereInput<AccountListRecord> = {
    field: "userId",
    op: "=",
    value: userId
  };
  const where = expandedWhere
    ? { and: [userCondition, expandedWhere] }
    : userCondition;

  const [user, accountsResult, transactions] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { preferredCurrency: true, timeZone: true }
    }),
    accountsSieve.query<AccountListRecord>({
      where,
      sort: input.sort ?? [{ field: "createdAt", direction: "desc" }]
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
    })
  ]);

  const stored = accountsResult.data as (AccountListRecord & AccountGoalColumns)[];
  const imports = await loadHistoricalImports(userId, stored.map((account) => account.id));
  const changes = await loadOpeningBalanceChanges(userId, stored, imports);
  const openings = new Map(stored.map((account) => [account.id, openingBalanceOf(account.initialBalance, imports.get(account.id))]));

  const accountsWithBalances = await withPreferredCurrencyBalances(
    withAccountBalances(
      stored.map((account) => ({ ...account, initialBalance: openings.get(account.id)! })),
      transactions
    ),
    user.preferredCurrency
  );

  const holdings = await valueAccountHoldings(userId, accountsWithBalances);
  const today = localDateOf(new Date(), user.timeZone ?? "UTC");

  const transactionCounts = new Map<string, number>();
  for (const t of transactions) {
    for (const id of new Set([t.accountId, t.transferToAccountId])) {
      if (id) transactionCounts.set(id, (transactionCounts.get(id) ?? 0) + 1);
    }
  }

  const storedBalances = new Map(stored.map((account) => [account.id, account.initialBalance]));
  return accountsWithBalances.map((account) => ({
    ...accountListItemWithSyncSummary({ ...account, initialBalance: storedBalances.get(account.id)! }),
    openingBalance: openingBalanceSummary(account, openings.get(account.id)!, changes.get(account.id) ?? []),
    holdingsValuation: holdings.get(account.id)?.valuation ?? null,
    goal:
      account.goalAmount && !account.isArchived && account.type !== "credit_card"
        ? goalProgress({
            target: account.goalAmount,
            targetDate: account.goalDate,
            current: new Prisma.Decimal(holdings.get(account.id)?.valuation.value ?? account.currentBalance),
            currency: account.currency,
            today,
            partial: ["partial", "empty"].includes(holdings.get(account.id)?.valuation.status ?? "")
          })
        : null,
    transactionCount: transactionCounts.get(account.id) ?? 0,
    contributions: account.type === "investment" || account.type === "crypto"
      ? calculateAccountContributions(account.id, account.currency, transactions)
      : null
  }));
}
