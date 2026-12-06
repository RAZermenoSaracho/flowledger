import { HttpError } from "../../../utils/httpError.js";
import type {
  FinancialProviderAdapter,
  ProviderKey
} from "../types/provider.types.js";
import { syncfyProvider } from "../providers/syncfy/syncfy.adapter.js";

const providers = new Map<ProviderKey, FinancialProviderAdapter>([
  [syncfyProvider.key, syncfyProvider]
]);

/** Returns all registered provider adapters. */
export function listProviders() {
  return Array.from(providers.values());
}

/** The `Transaction.date` instant for an imported provider row: the provider adapter's mapping when it has one, else the row's own instant. */
export function resolveProviderTransactionInstant(
  row: { provider: ProviderKey; transactionDate: Date; rawData: unknown },
  timeZone: string
) {
  return providers.get(row.provider)?.resolveTransactionInstant?.(row, timeZone) ?? row.transactionDate;
}

/** Looks up a provider adapter by key, throwing 404 if it isn't registered/configured. */
export function getProvider(providerKey: ProviderKey) {
  const provider = providers.get(providerKey);
  if (!provider) {
    throw new HttpError(404, `Provider ${providerKey} is not configured`);
  }

  return provider;
}
