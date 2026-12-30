import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { conflict, HttpError } from "../../../utils/httpError.js";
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
import { recordOpeningBalanceChange } from "./openingBalance.service.js";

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

const LINKED_AT_THE_SAME_TIME = "The bank account was linked at the same time. Please retry";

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
  replaceBalanceOfAccountId?: string;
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

  if (input.accountId) await assertUserAccount(input.userId, input.accountId);

  const metadata = getRecord(providerAccount.accountMetadata);
  const balance = parseBalance(metadata.balance);
  // The sync that stored the balance also stamped this: it is when we fetched it, not when the bank computed it.
  const balanceAsOf = balance ? providerAccount.lastSyncSuccessAt : null;

  return runSerializable(async (tx) => {
    const accountId =
      input.accountId ??
      (
        await tx.account.create({
          data: {
            userId: input.userId,
            name: getString(metadata.name) ?? "Synced account",
            type: normalizeAccountType(metadata.type),
            identifier: null,
            currency: getString(metadata.currency)?.toUpperCase() ?? "USD",
            initialBalance: balance ?? new Prisma.Decimal(0)
          }
        })
      ).id;

    // A kept balance gets a time only if nothing is already judged against this account: no imported row in it, and no
    // earlier link's time it rests on. Unknown is disclosed; a later time would reinterpret what was counted.
    const leavesUndated =
      input.accountId !== undefined &&
      !input.replaceBalanceOfAccountId &&
      ((await tx.transaction.count({
        where: {
          userId: input.userId,
          providerImportedTransaction: { isNot: null },
          OR: [{ accountId }, { transferToAccountId: accountId }]
        }
      })) > 0 ||
        (await tx.providerAccount.count({ where: { userId: input.userId, accountId, balanceAsOf: { not: null } } })) > 0);

    const claimed = await tx.providerAccount.updateMany({
      where: { id: providerAccount.id, userId: input.userId, accountId: null },
      data: { accountId, balanceAsOf: leavesUndated ? null : balanceAsOf }
    });
    if (claimed.count !== 1) throw conflict(LINKED_AT_THE_SAME_TIME);

    if (input.replaceBalanceOfAccountId) {
      if (!balance || !balanceAsOf) {
        throw new HttpError(400, "The bank has not reported a balance for this account");
      }
      await replaceBalance(tx, input.userId, accountId, balance, balanceAsOf, getString(metadata.currency));
      // The new balance supersedes what earlier links' times said the account already contained.
      await tx.providerAccount.updateMany({
        where: { userId: input.userId, accountId, id: { not: providerAccount.id } },
        data: { balanceAsOf: null }
      });
    }

    return tx.providerAccount.findFirstOrThrow({
      where: { id: providerAccount.id, userId: input.userId },
      include: { account: true, connection: true }
    });
  }, LINKED_AT_THE_SAME_TIME);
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
  // An imported row is dated by the provider; its instant here may have been shifted into the user's day.
  const rows = await tx.transaction.findMany({
    where: {
      userId,
      AND: [
        { OR: [{ accountId }, { transferToAccountId: accountId }] },
        {
          OR: [
            { providerImportedTransaction: { is: { transactionDate: { lte: balanceAsOf } } } },
            { providerImportedTransaction: { is: null }, date: { lte: balanceAsOf } }
          ]
        }
      ]
    },
    select: { accountId: true, transferToAccountId: true, type: true, accountAmount: true, destinationAmount: true }
  });
  const initialBalance = balance.minus(calculateAccountBalance(accountId, rows));
  if (initialBalance.equals(account.initialBalance)) return;
  await tx.account.update({ where: { id: accountId, userId }, data: { initialBalance } });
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

/** Links each selected provider account to an existing FlowLedger account, or creates one from provider metadata if none is specified. An existing balance changes only with `replaceBalanceOfAccountId`. */
export async function confirmProviderAccounts(
  userId: string,
  accounts: { providerAccountId: string; accountId?: string; replaceBalanceOfAccountId?: string }[]
) {
  const confirmedAccounts = [];
  for (const account of accounts) {
    confirmedAccounts.push(
      await createOrLinkProviderAccount({
        userId,
        providerAccountId: account.providerAccountId,
        accountId: account.accountId,
        replaceBalanceOfAccountId: account.replaceBalanceOfAccountId
      })
    );
  }

  return confirmedAccounts.map(providerAccountSummary);
}
