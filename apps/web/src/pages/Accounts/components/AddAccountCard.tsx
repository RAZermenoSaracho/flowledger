import { useNavigate } from "react-router-dom";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { SelectField } from "../../../components/FormField";
import { routes } from "../../../constants/routes";
import { formatMoney } from "../../../utils/currency";
import { UnavailableActionTooltip } from "./UnavailableActionTooltip";
import type { useAccountProviderSync } from "../hooks/useAccountProviderSync";
import { formatEnumLabel } from "../../../utils/enumLabels";

/**
 * Add account card, rendered only while `sync.isFormOpen`. With `sync.addMode` null it offers Manual account (opens
 * the `/accounts/new` Form View) and Sync accounts (disabled while bank sync is unavailable); in `"sync"` mode it is
 * the provider panel: pick a connector, then confirm or link the discovered accounts.
 */
export function AddAccountCard({
  sync
}: {
  sync: ReturnType<typeof useAccountProviderSync>;
}) {
  const navigate = useNavigate();
  if (!sync.isFormOpen) return null;

  const isSyncUnavailable = sync.isBankSyncUnavailable;

  return (
    <Card>
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h2 className="text-lg font-semibold">
          {sync.addMode === "sync" ? "Sync accounts" : "Add account"}
        </h2>
        <Button
          type="button"
          variant="secondary"
          className="w-full sm:w-auto"
          onClick={sync.closeForm}
        >
          Cancel
        </Button>
      </div>

      {sync.addMode === null ? (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <button
            type="button"
            className="rounded-md border border-slate-200 p-4 text-left transition hover:border-pine hover:bg-slate-50 dark:border-slate-800 dark:hover:border-emerald-700 dark:hover:bg-slate-900"
            onClick={() => {
              sync.closeForm();
              navigate(routes.newAccount);
            }}
          >
            <p className="font-semibold">Manual account</p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Create an account yourself and manage balances from your
              transactions.
            </p>
          </button>
          <UnavailableActionTooltip unavailable={isSyncUnavailable}>
            {(a11y) => (
              <button
                type="button"
                className="rounded-md border border-slate-200 p-4 text-left transition hover:border-pine hover:bg-slate-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 dark:border-slate-800 dark:hover:border-emerald-700 dark:hover:bg-slate-900"
                onClick={
                  isSyncUnavailable ? undefined : () => sync.setAddMode("sync")
                }
                {...a11y}
              >
                <p className="font-semibold">Sync accounts</p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {isSyncUnavailable
                    ? "Bank connections are temporarily disabled."
                    : "Choose a provider. The provider widget will open so you can select and connect your institution securely."}
                </p>
              </button>
            )}
          </UnavailableActionTooltip>
        </div>
      ) : (
        <div className="mt-4 grid gap-4">
          <div className="grid gap-3 md:grid-cols-2">
            {(sync.connectorsQuery.data ?? []).map((connector) => {
              const connectorKey = `connector:${connector.provider}:${connector.connectorId}`;
              const isStarting =
                sync.selectedConnectorId === connectorKey &&
                sync.startProviderConnection.isPending;

              return (
                <button
                  key={connectorKey}
                  type="button"
                  className="rounded-md border border-slate-200 p-4 text-left transition hover:border-pine hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-800 dark:hover:border-emerald-700 dark:hover:bg-slate-900"
                  disabled={sync.startProviderConnection.isPending}
                  onClick={() => {
                    sync.setSelectedConnectorId(connectorKey);
                    sync.setActiveConnection(null);
                    sync.setSyncfyWidgetError(null);
                    sync.startProviderConnection.mutate({
                      provider: connector.provider
                    });
                  }}
                >
                  <span className="block text-xs font-semibold uppercase tracking-wide text-pine dark:text-emerald-300">
                    {connector.coverageLabel} · {connector.category}
                  </span>
                  <span className="mt-1 block font-semibold">
                    {connector.title}
                  </span>
                  <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">
                    {connector.description}
                  </span>
                  {connector.helperText ? (
                    <span className="mt-3 block text-sm text-slate-600 dark:text-slate-300">
                      {connector.helperText}
                    </span>
                  ) : null}
                  {isStarting ? (
                    <span className="mt-3 block text-sm font-semibold text-pine dark:text-emerald-300">
                      Starting connection...
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {sync.connectorsQuery.isLoading ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Loading connection options.
            </p>
          ) : null}

          {sync.connectorsQuery.isError ? (
            <p className="text-sm text-coral dark:text-orange-300">
              Connection options could not be loaded.
            </p>
          ) : null}

          {sync.startProviderConnection.isError ? (
            <p className="text-sm text-coral dark:text-orange-300">
              Could not start the connection flow.
            </p>
          ) : null}

          {sync.syncfyWidgetError ? (
            <p className="text-sm text-coral dark:text-orange-300">
              {sync.syncfyWidgetError}
            </p>
          ) : null}

          {sync.activeConnection && !sync.activeConnection.url ? (
            <p className="text-sm font-semibold text-pine dark:text-emerald-300">
              {sync.activeConnection.widget
                ? "Provider widget opened. Complete the connection there, then refresh discovered accounts."
                : "Connection flow started."}
            </p>
          ) : null}

          <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold">Confirm discovered accounts</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Select the accounts, cards, or investment accounts to add to
                  FlowLedger after the provider imports them.
                </p>
              </div>
              <UnavailableActionTooltip unavailable={isSyncUnavailable}>
                {(a11y) => (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={sync.providerAccountsQuery.isFetching}
                    onClick={
                      isSyncUnavailable
                        ? undefined
                        : () => sync.providerAccountsQuery.refetch()
                    }
                    {...a11y}
                  >
                    Refresh
                  </Button>
                )}
              </UnavailableActionTooltip>
            </div>

            <div className="mt-3 grid gap-3">
              {(sync.providerAccountsQuery.data ?? []).map(
                (providerAccount) => {
                  const isSelected = sync.selectedProviderAccountIds.includes(
                    providerAccount.id
                  );

                  return (
                    <div
                      key={providerAccount.id}
                      className="grid gap-3 rounded-md border border-slate-200 p-3 dark:border-slate-800 md:grid-cols-[minmax(0,1fr)_minmax(220px,280px)]"
                    >
                      <label className="flex min-w-0 gap-3">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0"
                          checked={isSelected}
                          onChange={() =>
                            sync.toggleProviderAccount(providerAccount.id)
                          }
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">
                            {providerAccount.name}
                          </span>
                          <span className="block break-words text-sm text-slate-500 dark:text-slate-400">
                            {[
                              formatEnumLabel(providerAccount.type),
                              providerAccount.currency,
                              providerAccount.institutionName
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {providerAccount.balance !== null &&
                          providerAccount.balance !== undefined ? (
                            <span className="block text-sm font-semibold text-pine dark:text-emerald-300">
                              Balance{" "}
                              {formatMoney(
                                providerAccount.balance,
                                providerAccount.currency ?? "USD"
                              )}
                            </span>
                          ) : null}
                        </span>
                      </label>

                      <SelectField
                        label="FlowLedger account"
                        value={
                          sync.providerAccountLinkTargets[providerAccount.id] ??
                          ""
                        }
                        onChange={(event) => {
                          sync.setProviderAccountLinkTargets((targets) => ({
                            ...targets,
                            [providerAccount.id]: event.target.value
                          }));
                          // A confirmation is for one account: choosing another asks again.
                          sync.setProviderAccountReplacements((replacements) => ({
                            ...replacements,
                            [providerAccount.id]: ""
                          }));
                        }}
                        disabled={!isSelected}
                      >
                        <option value="">Create new account</option>
                        {(sync.linkableAccountsQuery.data ?? []).map(
                          (account) => (
                            <option key={account.id} value={account.id}>
                              Link to {account.name}
                            </option>
                          )
                        )}
                      </SelectField>
                      {isSelected &&
                      sync.providerAccountLinkTargets[providerAccount.id] &&
                      providerAccount.balance !== null &&
                      providerAccount.balance !== undefined ? (
                        <label className="flex items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 shrink-0"
                            checked={
                              sync.providerAccountReplacements[providerAccount.id] ===
                              sync.providerAccountLinkTargets[providerAccount.id]
                            }
                            onChange={(event) =>
                              sync.setProviderAccountReplacements((replacements) => ({
                                ...replacements,
                                [providerAccount.id]: event.target.checked
                                  ? (sync.providerAccountLinkTargets[providerAccount.id] ?? "")
                                  : ""
                              }))
                            }
                          />
                          <span className="min-w-0 break-words">
                            Replace this account's balance with the bank's{" "}
                            {formatMoney(providerAccount.balance, providerAccount.currency ?? "USD")}. Unchecked, its
                            balance stays as it is. Either way, transactions dated before the bank balance was fetched
                            count as already included.
                          </span>
                        </label>
                      ) : null}
                    </div>
                  );
                }
              )}

              {sync.providerAccountsQuery.isLoading ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Waiting for discovered accounts.
                </p>
              ) : null}

              {sync.providerAccountsQuery.isError ? (
                <p className="text-sm text-coral dark:text-orange-300">
                  Could not load discovered accounts.
                </p>
              ) : null}

              {!sync.providerAccountsQuery.isLoading &&
              !sync.providerAccountsQuery.isError &&
              (sync.providerAccountsQuery.data ?? []).length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No discovered accounts yet. Complete the provider flow, then
                  refresh this list.
                </p>
              ) : null}
            </div>

            {(sync.providerAccountsQuery.data ?? []).length > 0 ? (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  disabled={
                    sync.confirmProviderAccounts.isPending ||
                    sync.selectedProviderAccountIds.length === 0
                  }
                  onClick={() => sync.confirmProviderAccounts.mutate()}
                >
                  Add selected accounts
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    sync.setSelectedProviderAccountIds(
                      (sync.providerAccountsQuery.data ?? []).map(
                        (account) => account.id
                      )
                    )
                  }
                >
                  Select all
                </Button>
              </div>
            ) : null}

            {sync.confirmProviderAccounts.isError ? (
              <p className="mt-3 text-sm text-coral dark:text-orange-300">
                Could not add selected accounts.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  );
}
