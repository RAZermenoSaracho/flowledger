import {
  allowedHoldingKinds,
  exceedsCurrencyPrecision,
  HOLDING_ACCOUNT_TYPES,
  MANUALLY_PRICED_HOLDING_KINDS,
  type AccountHoldings,
  type HoldingsChangeSetInput,
  type HoldingUpsertInput
} from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { badRequest, conflict, notFound } from "../../../utils/httpError.js";
import { refreshSecurityQuotes } from "../../currencies/providers/twelveData/services/quotes.service.js";
import type { SecurityListing } from "../../currencies/providers/twelveData/types/twelveData.types.js";
import type { ExistingHolding, HoldingIdentity } from "../types/holdings.types.js";
import { getAccountHoldings } from "./holdings.read.service.js";

const MAX_HOLDINGS_PER_ACCOUNT = 200;
const REFRESH_DEADLINE_MS = 8000;
/** 409 naming the instrument the account already holds, in the structured error format with a field error on `upsert.<index>.code`. */
function duplicateHolding(index: number, identity: HoldingIdentity) {
  const label = identity.exchange ? `${identity.code} (${identity.exchange})` : identity.code;
  const message = `This account already contains a holding for ${label}. Edit the existing holding instead.`;
  return conflict(message, {
    code: "duplicate_holding",
    holding: identity,
    issues: { formErrors: [], fieldErrors: { [`upsert.${index}.code`]: [message] } }
  });
}

/** Identities of the creates in a change set, with their upsert index; `other` creates have no code and never conflict. */
function createdIdentities(changeSet: HoldingsChangeSetInput): { index: number; identity: HoldingIdentity }[] {
  return changeSet.upsert.flatMap((item, index) =>
    !item.id && item.code ? [{ index, identity: { kind: item.kind!, code: item.code, exchange: item.exchange ?? null } }] : []
  );
}

/** Runs a best-effort quote refresh, waiting at most {@link REFRESH_DEADLINE_MS}; a failure or timeout never reaches the caller. */
async function refreshWithinDeadline(listings: SecurityListing[]): Promise<void> {
  if (listings.length === 0) return;
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, REFRESH_DEADLINE_MS);
  });
  try {
    await Promise.race([refreshSecurityQuotes(listings).catch(() => undefined), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function fieldError(field: string, message: string) {
  return badRequest(message, { issues: { formErrors: [], fieldErrors: { [field]: [message] } } });
}

/** Adds the holding's current manual price to its history. */
async function recordPrice(
  tx: Prisma.TransactionClient,
  holding: { id: string; manualUnitPrice: Prisma.Decimal | null; manualPriceCurrency: string | null; manualPricedAt: Date | null }
) {
  await tx.manualPricePoint.create({
    data: {
      holdingId: holding.id,
      price: holding.manualUnitPrice!,
      currency: holding.manualPriceCurrency!,
      pricedAt: holding.manualPricedAt!
    }
  });
}

/** Builds the Prisma `update` data for one upsert item against the stored holding, enforcing the rules that depend on stored kind/code. */
function updateData(item: HoldingUpsertInput, stored: ExistingHolding, now: Date): Prisma.HoldingUpdateInput {
  const data: Prisma.HoldingUpdateInput = {};
  if (item.unit !== undefined && stored.kind !== "other") throw fieldError("unit", "Only other holdings accept a unit");
  if (stored.kind === "other" && item.name === null) throw fieldError("name", "Other holdings require a name");
  if (item.name !== undefined) data.name = item.name;
  if (item.unit !== undefined) data.unit = item.unit;
  if (
    item.manualUnitPrice === null &&
    (MANUALLY_PRICED_HOLDING_KINDS as readonly string[]).includes(stored.kind) &&
    !stored.exchange
  ) {
    throw fieldError("manualUnitPrice", "This asset requires a manual price");
  }

  if (item.quantity !== undefined) {
    if (stored.kind === "fiat" && exceedsCurrencyPrecision(item.quantity, stored.code!)) {
      throw fieldError("quantity", `${stored.code} allows fewer decimals than ${item.quantity} has`);
    }
    data.quantity = new Prisma.Decimal(item.quantity);
  }

  if (item.manualUnitPrice === null) {
    Object.assign(data, { manualUnitPrice: null, manualPriceCurrency: null, manualPricedAt: null });
  } else if (
    item.manualUnitPrice !== undefined ||
    item.manualPriceCurrency !== undefined ||
    item.manualPricedAt !== undefined
  ) {
    if (stored.kind === "fiat") {
      throw fieldError("manualUnitPrice", "Cash holdings are valued at par and take no manual price");
    }
    if (item.manualUnitPrice === undefined && !stored.manualUnitPrice) {
      throw fieldError("manualUnitPrice", "Set a manual unit price together with its currency");
    }
    if (item.manualUnitPrice !== undefined) data.manualUnitPrice = new Prisma.Decimal(item.manualUnitPrice);
    if (item.manualPriceCurrency !== undefined) data.manualPriceCurrency = item.manualPriceCurrency;
    data.manualPricedAt = item.manualPricedAt ?? now;
  }
  return data;
}

/**
 * Applies an atomic holdings change set to an account in one Serializable transaction (retried on a serialization failure, 409 if contention persists), so a concurrent account type change cannot leave holdings on a type that cannot hold them: creates items without `id`, updates those with `id`
 * (quantity and/or manual valuation; a quantity-only edit keeps `manualPricedAt`), and deletes `remove` ids. Unmentioned holdings are untouched.
 * 404 for a foreign account or an id not belonging to this account and user; 400 when the account type cannot hold holdings,
 * on cash in the account's own currency (that is the account balance; a stored one may only be removed), or on a fiat precision or manual-price violation. Which kinds the account accepts is {@link allowedHoldingKinds};
 * incompatible stored holdings may be removed but not updated. Every write of a manual price, currency or date also adds a
 * `ManualPricePoint` in the same transaction. Unlinked stock/ETF and other require manual prices;
 * provider-linked stock/ETF (created with `exchange` + `quoteCurrency`, immutable afterwards) may omit or clear them.
 * A create whose `(kind, code, exchange)` the account already holds (NULL exchange included) is rejected with a 409
 * `duplicate_holding` naming the instrument (see `duplicateHolding`). The pre-check gives early feedback; the database unique
 * indexes (including a partial one for NULL exchanges) decide concurrent creates, whose P2002 maps to the same 409 for the
 * create the account now holds.
 * After the commit, listings that became auto-priced (created linked without a manual price, or manual price cleared) get a
 * best-effort quote refresh bounded to a short deadline; quantity-only edits never refresh and a refresh failure never fails the save.
 * Returns the same body as `getAccountHoldings`.
 */
export async function applyHoldingChanges(
  userId: string,
  accountId: string,
  changeSet: HoldingsChangeSetInput
): Promise<AccountHoldings> {
  const now = new Date();
  const toRefresh: SecurityListing[] = [];
  try {
    await runSerializable(async (tx) => {
      toRefresh.length = 0;
      const account = await tx.account.findFirst({
        where: { id: accountId, userId },
        select: { id: true, type: true, acceptsCrypto: true, currency: true }
      });
      if (!account) throw notFound("Account");
      if (!(HOLDING_ACCOUNT_TYPES as readonly string[]).includes(account.type)) {
        throw badRequest("Only investment and crypto accounts can have holdings");
      }

      const ids = [...changeSet.upsert.flatMap((item) => (item.id ? [item.id] : [])), ...changeSet.remove];
      if (changeSet.upsert.some((item) => item.id && changeSet.remove.includes(item.id))) {
        throw badRequest("A holding cannot be both updated and removed in one change set");
      }
      const stored = ids.length
        ? await tx.holding.findMany({
            where: { id: { in: ids }, accountId, userId },
            select: { id: true, kind: true, code: true, manualUnitPrice: true, exchange: true, quoteCurrency: true }
          })
        : [];
      const storedById = new Map(stored.map((holding) => [holding.id, holding]));
      if (new Set(ids).size !== storedById.size) throw notFound("Holding");

      const allowed = allowedHoldingKinds(account);
      for (const [index, item] of changeSet.upsert.entries()) {
        const { kind, code } = item.id ? storedById.get(item.id)! : { kind: item.kind!, code: item.code };
        if (kind === "fiat" && code === account.currency) {
          throw fieldError(
            item.id ? "code" : `upsert.${index}.code`,
            `${account.currency} cash is this account's balance, not a holding; change its initial balance or record a transaction`
          );
        }
        if (!allowed.includes(kind)) {
          throw fieldError(
            "kind",
            account.type === "crypto"
              ? "This asset type is not allowed in a crypto account; remove it or change the account type to Investment"
              : "This account does not accept crypto; turn on Accepts crypto for the account or remove the holding"
          );
        }
      }

      const creates = changeSet.upsert.filter((item) => !item.id).length;
      if (creates > 0) {
        const existing = await tx.holding.count({ where: { accountId, userId } });
        if (existing - new Set(changeSet.remove).size + creates > MAX_HOLDINGS_PER_ACCOUNT) {
          throw badRequest(`An account can have at most ${MAX_HOLDINGS_PER_ACCOUNT} holdings`);
        }
      }

      if (changeSet.remove.length > 0) {
        await tx.holding.deleteMany({ where: { id: { in: changeSet.remove }, accountId, userId } });
      }

      for (const item of changeSet.upsert) {
        if (item.id) {
          const current = storedById.get(item.id)!;
          const data = updateData(item, current, now);
          const updated = await tx.holding.update({ where: { id: item.id, accountId, userId }, data });
          if (data.manualPricedAt) await recordPrice(tx, updated);
          if (item.manualUnitPrice === null && current.exchange && current.code) {
            toRefresh.push({ symbol: current.code, exchange: current.exchange, quoteCurrency: current.quoteCurrency });
          }
        } else {
          if (item.code) {
            const identity = { kind: item.kind!, code: item.code, exchange: item.exchange ?? null };
            const duplicate = await tx.holding.findFirst({
              where: { accountId, userId, ...identity },
              select: { id: true }
            });
            if (duplicate) throw duplicateHolding(changeSet.upsert.indexOf(item), identity);
          }
          if (item.exchange && item.code && !item.manualUnitPrice) {
            toRefresh.push({ symbol: item.code, exchange: item.exchange, quoteCurrency: item.quoteCurrency ?? null });
          }
          const created = await tx.holding.create({
            data: {
              userId,
              accountId,
              kind: item.kind!,
              code: item.code ?? null,
              name: item.name ?? null,
              unit: item.unit ?? null,
              exchange: item.exchange ?? null,
              quoteCurrency: item.quoteCurrency ?? null,
              quantity: new Prisma.Decimal(item.quantity!),
              ...(item.manualUnitPrice
                ? {
                    manualUnitPrice: new Prisma.Decimal(item.manualUnitPrice),
                    manualPriceCurrency: item.manualPriceCurrency,
                    manualPricedAt: item.manualPricedAt ?? now
                  }
                : {})
            }
          });
          if (item.manualUnitPrice) await recordPrice(tx, created);
        }
      }
    }, "The account was changed at the same time. Please retry", { retry: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const creates = createdIdentities(changeSet);
      const existing = await prisma.holding.findMany({
        where: { accountId, userId, OR: creates.map(({ identity }) => identity) },
        select: { kind: true, code: true, exchange: true }
      });
      const winner = creates.find(({ identity }) =>
        existing.some((row) => row.kind === identity.kind && row.code === identity.code && row.exchange === identity.exchange)
      ) ?? creates[0];
      throw winner ? duplicateHolding(winner.index, winner.identity) : conflict("This account already contains one of these holdings");
    }
    throw error;
  }

  await refreshWithinDeadline(toRefresh);
  return getAccountHoldings(userId, accountId);
}

/**
 * Refreshes the quotes of an account's provider-linked stock/ETF holdings that have no manual price (only those due are
 * fetched, see `refreshSecurityQuotes`) and returns the same body as `getAccountHoldings`. 404 when the account is not the user's.
 * Provider failures never fail the call: they only leave the stored quotes unchanged.
 */
export async function refreshAccountHoldings(userId: string, accountId: string): Promise<AccountHoldings> {
  const account = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
  if (!account) throw notFound("Account");
  const linked = await prisma.holding.findMany({
    where: { accountId, userId, exchange: { not: null }, code: { not: null }, manualUnitPrice: null },
    select: { code: true, exchange: true, quoteCurrency: true }
  });
  await refreshWithinDeadline(
    linked.map((row) => ({ symbol: row.code!, exchange: row.exchange!, quoteCurrency: row.quoteCurrency }))
  );
  return getAccountHoldings(userId, accountId);
}
