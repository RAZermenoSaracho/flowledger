import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { RateNotice } from "../../../components/RateNotice";
import { Tabs } from "../../../components/Tabs";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { SelectField, TextInput } from "../../../components/FormField";
import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { Debt, PersonBalance } from "../../../types/debts.types";
import { routes } from "../../../constants/routes";
import { formatMoney } from "../../../utils/currency";
import { sum } from "../../../utils/money";
import type { BulkSettleResult, SettlementDraft } from "../types/debts.types";
import { formatTransactionDate } from "../../../utils/dateTime";
import {
  availableSettlementAmount,
  canSettleDirectly,
  debtTitle,
  displayPerson,
  isOwedBack,
  isRequestable,
  pendingRequestFor,
  requestCoverage
} from "../utils/debtDisplay";
import type { ListSelection } from "../../../types/common.types";
import { AccountAmountField } from "./AccountAmountField";
import { DebtTable } from "./DebtTable";

/** Per-person debt breakdown shown as "They Owe Me" / "I Owe Them" tabs. "They Owe Me" supports selecting debts and settling them directly in bulk (with a per-debt partial-failure summary); "I Owe Them" has collapsible settlement request forms and a batch request. */
export function PersonDebtDetail({
  balance,
  summaryCurrency,
  viewerUserId,
  selection,
  selectedIOweThem,
  selectedTheyOweMe,
  bulkSettleResult,
  accounts,
  isActing,
  highlightedDebtId,
  requestMessage,
  requestError,
  draftFor,
  isSettlementDraftComplete,
  updateDraft,
  categoryOptionsFor,
  onSubmitSettlement,
  onSubmitBatchSettlement,
  onSettleSelected,
  onTabChange
}: {
  balance: PersonBalance;
  summaryCurrency: string;
  viewerUserId?: string;
  selection: ListSelection;
  selectedIOweThem: Debt[];
  /** Selected "They Owe Me" debts the viewer can settle directly. */
  selectedTheyOweMe: Debt[];
  /** Outcome of the last direct-settlement run, if any. */
  bulkSettleResult?: BulkSettleResult | null;
  accounts: Account[];
  isActing: boolean;
  highlightedDebtId?: string | null;
  /** Confirmation shown after a successful request. */
  requestMessage?: string | null;
  /** Server message shown after a failed request. */
  requestError?: string | null;
  draftFor: (debt: Debt) => SettlementDraft;
  isSettlementDraftComplete: (debt: Debt) => boolean;
  updateDraft: (
    debt: Debt,
    field: keyof SettlementDraft,
    value: string
  ) => void;
  categoryOptionsFor: (debt: Debt) => Category[];
  onSubmitSettlement: (event: FormEvent, debt: Debt) => Promise<void>;
  onSubmitBatchSettlement: (event: FormEvent) => Promise<void>;
  /** Records the debts as paid directly (creditor only), one call each; resolves once every call finished, per-debt failures are reported through `bulkSettleResult`. */
  onSettleSelected: (debts: Debt[], keep?: boolean) => Promise<void>;
  /** Called when the active tab changes so the caller can clear selection and stale run results. */
  onTabChange: () => void;
}) {
  const [confirmingSettle, setConfirmingSettle] = useState(false);
  const [returning, setReturning] = useState<{ debt: Debt; keep: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState(
    balance.theyOweMe.length > 0 || balance.iOweThem.length === 0
      ? "theyOweMe"
      : "iOweThem"
  );
  const selectableTheyOweMe = balance.theyOweMe.filter((debt) =>
    canSettleDirectly(debt, viewerUserId)
  );
  const allTheyOweMeSelected =
    selectableTheyOweMe.length > 0 &&
    selectableTheyOweMe.every((debt) => selection.isSelected(debt.id));
  const selectedTheyOweMeTotal = totalByCurrency(
    selectedTheyOweMe.map((debt) => [debt.currency, debt.outstandingAmount])
  );
  const selectableIOweThem = balance.iOweThem.filter(isRequestable);
  const selectableIdsIOweThem = selectableIOweThem.map((debt) => debt.id);
  const allSelected =
    selectableIOweThem.length > 0 &&
    selectableIOweThem.every((debt) => selection.isSelected(debt.id));
  const selectedBatchTotal = totalByCurrency(
    selectedIOweThem.map((debt) => [debt.currency, draftFor(debt).amount])
  );
  const selectedDraftsComplete =
    selectedIOweThem.length > 0 &&
    selectedIOweThem.every(isSettlementDraftComplete);
  const batchValidationMessage =
    selectedIOweThem.length > 0 && !selectedDraftsComplete
      ? "Complete amount, account, and category for every selected debt before requesting settlement."
      : "";

  /** "Already returned" and "keep it" for money owed back, both confirmed first. */
  function returnActions(debt: Debt) {
    // For a manual participant the owner records it on their behalf.
    const manual = !debt.userId && debt.creditorUserId !== viewerUserId;
    const labels = manual ? ["I returned it", "They let me keep it"] : ["I got it back", "Keep it"];
    return (
      <div className="flex flex-wrap gap-2">
        {[false, true].map((keep) => (
          <Button
            key={String(keep)}
            type="button"
            variant="secondary"
            disabled={isActing}
            aria-label={`${labels[Number(keep)]}: ${debtTitle(debt)}`}
            onClick={() => setReturning({ debt, keep })}
          >
            {labels[Number(keep)]}
          </Button>
        ))}
      </div>
    );
  }

  return (
    <div className="min-w-0 break-words">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Net balance {formatMoney(balance.netBalance, summaryCurrency)}
          </p>
        </div>
        <div className="grid gap-2 text-sm sm:grid-cols-2 sm:text-right">
          <div>
            <p className="whitespace-nowrap font-semibold tabular-nums">
              {formatMoney(balance.theyOweMeTotal, summaryCurrency)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              They owe me
            </p>
          </div>
          <div>
            <p className="whitespace-nowrap font-semibold tabular-nums">
              {formatMoney(balance.iOweThemTotal, summaryCurrency)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              I owe them
            </p>
          </div>
        </div>
      </div>

      <RateNotice notes={[balance]} />

      {requestMessage ? (
        <p
          role="status"
          className="mt-4 rounded-md bg-mint p-2 text-sm text-pine dark:bg-emerald-950 dark:text-emerald-300"
        >
          {requestMessage}
        </p>
      ) : null}
      {requestError ? (
        <p role="alert" className="mt-4 text-sm text-coral dark:text-red-400">
          {requestError}
        </p>
      ) : null}

      <div className="mt-5">
        <Tabs
          label="Debt direction"
          idPrefix="person-debts-"
          compact
          activeId={activeTab}
          onSelect={(tab) => {
            setActiveTab(tab);
            onTabChange();
          }}
          tabs={[
            {
              id: "theyOweMe",
              label: "They Owe Me",
              badge: balance.theyOweMe.length,
              content: (
                <div className="grid gap-3">
                  {bulkSettleResult ? (
                    <div role="status" className="text-sm">
                      <p
                        className={`rounded-md p-2 ${
                          bulkSettleResult.failures.length === 0
                            ? "bg-mint text-pine dark:bg-emerald-950 dark:text-emerald-300"
                            : "font-semibold"
                        }`}
                      >
                        {bulkSettleResult.settledIds.length} settled
                        {bulkSettleResult.failures.length > 0
                          ? `, ${bulkSettleResult.failures.length} failed`
                          : ". No transactions were created."}
                      </p>
                      {bulkSettleResult.settledIds.length > 0 && !bulkSettleResult.kept ? (
                        <p className="mt-1">
                          Recorded the money yourself?{" "}
                          <Link className="font-semibold text-pine underline dark:text-emerald-300" to={`${routes.newTransaction}?type=income&settlement=1`}>
                            Add it as "Settlement, not counted"
                          </Link>
                        </p>
                      ) : null}
                      {bulkSettleResult.failures.length > 0 ? (
                        <ul className="mt-1 list-disc pl-5 text-coral dark:text-red-400">
                          {bulkSettleResult.failures.map((failure) => (
                            <li key={failure.debtId}>
                              {failure.title}: {failure.message}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="flex min-w-0 flex-col justify-between gap-2 lg:flex-row lg:items-end">
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500 dark:text-slate-400">
                        Settle directly
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {selectedTheyOweMe.length} selected ·{" "}
                        {selectedTheyOweMeTotal}
                      </p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:ml-auto lg:grid-cols-1">
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full lg:hidden"
                        disabled={selectableTheyOweMe.length === 0 || isActing}
                        onClick={() =>
                          selection.setWindow(
                            selectableTheyOweMe.map((debt) => debt.id),
                            !allTheyOweMeSelected
                          )
                        }
                      >
                        {allTheyOweMeSelected
                          ? "Clear selection"
                          : "Select all"}
                      </Button>
                      <Button
                        type="button"
                        className="w-full"
                        disabled={isActing || selectedTheyOweMe.length === 0}
                        onClick={() => setConfirmingSettle(true)}
                      >
                        Settle Selected
                      </Button>
                    </div>
                  </div>
                  <DebtTable
                    debts={balance.theyOweMe}
                    viewerUserId={viewerUserId}
                    selection={selection}
                    highlightedDebtId={highlightedDebtId}
                    emptyText="This person does not owe you on any open debt records."
                    selectableDebts={selectableTheyOweMe}
                    renderAction={
                      balance.theyOweMe.some(isOwedBack)
                        ? (debt) => (isOwedBack(debt) && canSettleDirectly(debt, viewerUserId) ? returnActions(debt) : null)
                        : undefined
                    }
                  />
                  {confirmingSettle ? (
                    <ConfirmDialog
                      title="Settle selected debts?"
                      body={
                        <>
                          <p>
                            Record that these debts were paid to you? No
                            transactions are created.
                            {selectedTheyOweMe.some(pendingRequestFor)
                              ? " Pending settlement requests on them stay pending."
                              : ""}
                          </p>
                          <ul className="mt-2 max-h-60 list-disc overflow-y-auto pl-5">
                            {selectedTheyOweMe.map((debt) => (
                              <li key={debt.id}>
                                {debtTitle(debt)} ·{" "}
                                {formatMoney(
                                  debt.outstandingAmount,
                                  debt.currency
                                )}
                              </li>
                            ))}
                          </ul>
                        </>
                      }
                      confirmLabel="Confirm settlement"
                      pending={isActing}
                      onCancel={() => setConfirmingSettle(false)}
                      onConfirm={() =>
                        void onSettleSelected(selectedTheyOweMe).finally(() =>
                          setConfirmingSettle(false)
                        )
                      }
                    />
                  ) : null}
                </div>
              )
            },
            {
              id: "iOweThem",
              label: "I Owe Them",
              badge: balance.iOweThem.length,
              content: (
                <div className="grid gap-3">
                  <div className="min-w-0 flex flex-col justify-between gap-2 lg:flex-row lg:items-end">
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500 dark:text-slate-400">
                        Batch settlement
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {selectedIOweThem.length} selected ·{" "}
                        {selectedBatchTotal}
                      </p>
                    </div>
                    <form
                      className="grid gap-2 sm:grid-cols-2 lg:ml-auto lg:grid-cols-1"
                      onSubmit={onSubmitBatchSettlement}
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full lg:hidden"
                        disabled={selectableIOweThem.length === 0}
                        onClick={() =>
                          selection.setWindow(
                            selectableIdsIOweThem,
                            !allSelected
                          )
                        }
                      >
                        {allSelected ? "Clear selection" : "Select all"}
                      </Button>
                      <Button
                        type="submit"
                        className="w-full"
                        disabled={isActing || !selectedDraftsComplete}
                      >
                        Request Selected
                      </Button>
                      {batchValidationMessage ? (
                        <p className="text-sm text-coral dark:text-red-400 sm:col-span-2">
                          {batchValidationMessage}
                        </p>
                      ) : null}
                    </form>
                  </div>

                  <DebtTable
                    debts={balance.iOweThem}
                    viewerUserId={viewerUserId}
                    selection={selection}
                    highlightedDebtId={highlightedDebtId}
                    emptyText="You do not owe this person on any open debt records."
                    selectableDebts={selectableIOweThem}
                    renderAction={(debt) => {
                      // A manual participant cannot approve a request, so the owner records what was returned.
                      if (isOwedBack(debt) && !debt.userId) return returnActions(debt);
                      const draft = draftFor(debt);
                      const availableAmount = availableSettlementAmount(debt);
                      const settlementCategoryOptions =
                        categoryOptionsFor(debt);

                      const pendingRequest = pendingRequestFor(debt);

                      if (pendingRequest) {
                        const coverage = requestCoverage(debt, pendingRequest);
                        return (
                          <div className="text-sm">
                            <p className="font-semibold">
                              Requested{" "}
                              {formatMoney(
                                pendingRequest.amount,
                                debt.currency
                              )}{" "}
                              on{" "}
                              {formatTransactionDate({
                                date: pendingRequest.createdAt
                              })}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Awaiting approval.{" "}
                              {coverage.full
                                ? "Covers the full outstanding balance."
                                : `Partial: ${formatMoney(coverage.remaining, debt.currency)} still outstanding after approval.`}
                            </p>
                          </div>
                        );
                      }

                      return (
                        <details className="min-w-0">
                          <summary className="cursor-pointer text-sm font-semibold">
                            Request settlement · up to{" "}
                            {formatMoney(availableAmount, debt.currency)}
                          </summary>
                          <form
                            className="grid min-w-0 gap-2"
                            onSubmit={(event) =>
                              onSubmitSettlement(event, debt)
                            }
                          >
                            <TextInput
                              label={`Amount (${debt.currency})`}
                              type="number"
                              max={availableAmount}
                              step="any"
                              value={draft.amount}
                              onChange={(event) =>
                                updateDraft(debt, "amount", event.target.value)
                              }
                              required
                            />
                            <SelectField
                              label="Account"
                              value={draft.accountId}
                              onChange={(event) =>
                                updateDraft(
                                  debt,
                                  "accountId",
                                  event.target.value
                                )
                              }
                              required
                            >
                              <option value="">Select account</option>
                              {accounts.filter((account) => !account.isArchived).map((account) => (
                                <option key={account.id} value={account.id}>
                                  {account.name}
                                </option>
                              ))}
                            </SelectField>
                            <AccountAmountField
                              accounts={accounts}
                              accountId={draft.accountId}
                              currency={debt.currency}
                              amount={draft.amount}
                              value={draft.accountAmount}
                              onChange={(value) =>
                                updateDraft(debt, "accountAmount", value)
                              }
                            />
                            <SelectField
                              label="Category"
                              value={draft.categoryId}
                              onChange={(event) =>
                                updateDraft(
                                  debt,
                                  "categoryId",
                                  event.target.value
                                )
                              }
                              required
                            >
                              <option value="">Select category</option>
                              {settlementCategoryOptions.map((category) => (
                                <option key={category.id} value={category.id}>
                                  {category.name}
                                </option>
                              ))}
                            </SelectField>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              If {displayPerson(balance)} approves, two real
                              transactions are created automatically: an expense
                              {draft.amount
                                ? ` of ${formatMoney(draft.amount, debt.currency)}`
                                : ""}{" "}
                              in the account you choose, and an income of the
                              same amount in their account. Nothing is created
                              until they approve.
                            </p>
                            <div className="flex items-end">
                              <Button
                                type="submit"
                                className="w-full"
                                disabled={isActing}
                              >
                                Request settlement
                              </Button>
                            </div>
                          </form>
                        </details>
                      );
                    }}
                  />
                </div>
              )
            }
          ]}
        />
      </div>
      {returning ? (
        <ConfirmDialog
          title={returning.keep ? "Keep this money?" : "Already returned?"}
          body={`${formatMoney(returning.debt.outstandingAmount, returning.debt.currency)} of ${debtTitle(returning.debt)} ${
            returning.debt.creditorUserId !== viewerUserId
              ? `is recorded as ${returning.keep ? "kept by you, as they agreed" : "returned to them"}. No transactions are created.`
              : returning.keep
                ? "stops being owed to you. It is recorded as kept and the other person is notified."
                : "is recorded as returned to you. No transactions are created."
          }`}
          confirmLabel={returning.keep ? "Keep it" : "Confirm"}
          pending={isActing}
          onCancel={() => setReturning(null)}
          onConfirm={() =>
            void (
              returning.keep ? onSettleSelected([returning.debt], true) : onSettleSelected([returning.debt])
            ).finally(() => setReturning(null))
          }
        />
      ) : null}
    </div>
  );
}

/** Formats per-currency sums (`[currency, amount]` pairs) as "A + B". */
function totalByCurrency(entries: [string, string][]) {
  const amounts = new Map<string, string[]>();
  for (const [currency, amount] of entries) {
    amounts.set(currency, [...(amounts.get(currency) ?? []), amount]);
  }
  return [...amounts]
    .map(([currency, list]) => formatMoney(sum(list, currency), currency))
    .join(" + ");
}
