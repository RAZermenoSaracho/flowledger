import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { HttpError } from "../../../utils/httpError.js";
import { assertProviderAvailable } from "../utils/providerAvailability.js";
import { getProvider } from "../utils/providerRegistry.js";
import {
  findSelectedConnector,
  findSelectedInstitution,
  listAvailableConnectors,
  listAvailableInstitutions
} from "../utils/institutionCatalog.js";
import {
  getRecord,
  getString,
  normalizeAccountType,
  providerAccountSummary
} from "../utils/providerAccountMetadata.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { calculateAccountBalance } from "../../transactions/utils/transactionCalculations.js";
import { loadHistoricalImports, recordOpeningBalanceChange } from "./openingBalance.service.js";

/** Starts a provider connection flow for the requested institution (or bare connector, when no institution catalog entry is selected), throwing 503 if the provider is switched off, or 404/501 if not offered or unconfigured. */
export async function createConnection(
  userId: string,
  body: { institutionId?: string; provider?: string }
) {
  const { institutionId, provider: providerKey } = body;
  if (providerKey) assertProviderAvailable(getProvider(providerKey));
  const institution = institutionId
    ? findSelectedInstitution(await listAvailableInstitutions(), {
        institutionId,
        provider: providerKey
      })
    : undefined;

  if (institutionId && !institution) {
    throw new HttpError(404, "Institution is not available");
  }

  const connector =
    !institution && providerKey
      ? findSelectedConnector(await listAvailableConnectors(), {
          provider: providerKey
        })
      : undefined;

  if (!institution && !connector) {
    throw new HttpError(404, "Connector is not available");
  }

  const provider = getProvider((institution ?? connector)!.provider);
  const flowInput = {
    providerUserId: userId,
    externalUserId: userId,
    institutionId: institution?.institutionId,
    metadata: institution ? { institution } : { connector }
  };
  const flow = provider.createConnectionFlow
    ? await provider.createConnectionFlow(flowInput)
    : provider.createSession
      ? await provider.createSession(flowInput)
      : undefined;

  if (!flow) {
    throw new HttpError(501, "Institution connection is not configured");
  }

  return {
    provider: flow.provider,
    connectorId: connector?.connectorId,
    institutionId: institution?.institutionId,
    institutionName: institution?.name ?? connector!.title,
    flowId: "flowId" in flow ? flow.flowId : undefined,
    token: flow.token,
    url: "url" in flow ? flow.url : undefined,
    widget: "widget" in flow ? flow.widget : undefined
  };
}

async function assertUserAccount(userId: string, accountId: string) {
  const account = await prisma.account.findFirst({
    where: { id: accountId, userId },
    select: { id: true, isArchived: true }
  });

  if (!account) {
    throw new HttpError(404, "FlowLedger account was not found");
  }
  if (account.isArchived) {
    throw new HttpError(400, "FlowLedger account is archived");
  }
}

async function createOrLinkProviderAccount(input: {
  userId: string;
  providerAccountId: string;
  accountId?: string;
  replaceBalance?: boolean;
}) {
  const providerAccount = await prisma.providerAccount.findFirst({
    where: {
      id: input.providerAccountId,
      userId: input.userId
    },
    include: {
      account: true,
      connection: true
    }
  });

  if (!providerAccount) {
    throw new HttpError(404, "Imported provider account was not found");
  }

  if (providerAccount.accountId) return providerAccount;

  const metadata = getRecord(providerAccount.accountMetadata);
  const balance = parseBalance(metadata.balance);
  // The sync that stored the balance also stamped this; without either there is no dated balance to rest on.
  const balanceAsOf = balance ? providerAccount.lastSyncSuccessAt : null;

  if (input.accountId) {
    await assertUserAccount(input.userId, input.accountId);
    const accountId = input.accountId;

    return runSerializable(async (tx) => {
      const linked = await tx.providerAccount.update({
        where: { id: providerAccount.id },
        data: { accountId, balanceAsOf },
        include: { account: true, connection: true }
      });
      if (!input.replaceBalance) return linked;
      if (!balance || !balanceAsOf) {
        throw new HttpError(400, "The bank has not reported a balance for this account");
      }
      await replaceBalance(tx, input.userId, accountId, balance, balanceAsOf, getString(metadata.currency));
      return tx.providerAccount.findUniqueOrThrow({
        where: { id: providerAccount.id },
        include: { account: true, connection: true }
      });
    }, "The account was changed at the same time. Please retry");
  }

  const account = await prisma.account.create({
    data: {
      userId: input.userId,
      name: getString(metadata.name) ?? "Synced account",
      type: normalizeAccountType(metadata.type),
      identifier: null,
      currency: getString(metadata.currency)?.toUpperCase() ?? "USD",
      initialBalance: balance ?? new Prisma.Decimal(0)
    }
  });

  return prisma.providerAccount.update({
    where: { id: providerAccount.id },
    data: { accountId: account.id, balanceAsOf },
    include: { account: true, connection: true }
  });
}

/** Sets `initialBalance` so the account shows the bank's `balance` as of `balanceAsOf`; rows dated later still add to it. */
async function replaceBalance(
  tx: Prisma.TransactionClient,
  userId: string,
  accountId: string,
  balance: Prisma.Decimal,
  balanceAsOf: Date,
  currency: string | undefined
) {
  const account = await tx.account.findFirstOrThrow({
    where: { id: accountId, userId },
    select: { initialBalance: true, currency: true }
  });
  if (currency && currency.toUpperCase() !== account.currency) {
    throw new HttpError(400, `The bank balance is in ${currency.toUpperCase()}, not the account's ${account.currency}`);
  }
  const contained = new Set(
    ((await loadHistoricalImports(userId, [accountId], tx)).get(accountId) ?? []).map((row) => row.transactionId)
  );
  const rows = await tx.transaction.findMany({
    where: { userId, date: { lte: balanceAsOf }, OR: [{ accountId }, { transferToAccountId: accountId }] },
    select: { id: true, accountId: true, transferToAccountId: true, type: true, accountAmount: true, destinationAmount: true }
  });
  const initialBalance = balance.minus(
    calculateAccountBalance(accountId, rows.filter((row) => !contained.has(row.id)))
  );
  if (initialBalance.equals(account.initialBalance)) return;
  await tx.account.update({ where: { id: accountId }, data: { initialBalance } });
  await recordOpeningBalanceChange(tx, userId, accountId, account.initialBalance, initialBalance, "bank_link");
}

/** Exact `Decimal` from a provider-reported balance (string or number as received); null when there is none. */
function parseBalance(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  try {
    const value = new Prisma.Decimal(raw);
    return value.isFinite() ? value : null;
  } catch {
    return null;
  }
}

/** Links each selected provider account to an existing FlowLedger account, or creates one from provider metadata if none is specified. An existing balance changes only with `replaceBalance`. */
export async function confirmProviderAccounts(
  userId: string,
  accounts: { providerAccountId: string; accountId?: string; replaceBalance?: boolean }[]
) {
  const confirmedAccounts = [];
  for (const account of accounts) {
    confirmedAccounts.push(
      await createOrLinkProviderAccount({
        userId,
        providerAccountId: account.providerAccountId,
        accountId: account.accountId,
        replaceBalance: account.replaceBalance
      })
    );
  }

  return confirmedAccounts.map(providerAccountSummary);
}
