import { useState, type FormEvent } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { SelectField, TextInput } from "../../../components/FormField";
import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { Debt, PersonBalance } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { sum } from "../../../utils/money";
import type { SettlementDraft } from "../types/debts.types";
import { formatTransactionDate } from "../../../utils/dateTime";
import {
  availableSettlementAmount,
  canSettleDirectly,
  debtTitle,
  displayPerson,
  isRequestable,
  pendingRequestFor,
  requestCoverage
} from "../utils/debtDisplay";
import type { ListSelection } from "../../../types/common.types";
import { AccountAmountField } from "./AccountAmountField";
import { DebtTable } from "./DebtTable";

/** Per-person debt breakdown with collapsible settlement request forms. */
export function PersonDebtDetail({
  balance,
  summaryCurrency,
  viewerUserId,
  selection,
  selectedIOweThem,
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
  onSettleDirectly
}: {
  balance: PersonBalance;
  summaryCurrency: string;
  viewerUserId?: string;
  selection: ListSelection;
  selectedIOweThem: Debt[];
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
  /** Records the debt as paid directly (creditor only); resolves once the request finished, failures are surfaced via `requestError`. */
  onSettleDirectly: (debt: Debt) => Promise<void>;
}) {
  const [settling, setSettling] = useState<Debt | null>(null);
  const selectableIOweThem = balance.iOweThem.filter(isRequestable);
  const selectableIdsIOweThem = selectableIOweThem.map((debt) => debt.id);
  const allSelected =
    selectableIOweThem.length > 0 &&
    selectableIOweThem.every((debt) => selection.isSelected(debt.id));
  const batchAmountsByCurrency = new Map<string, string[]>();
  for (const debt of selectedIOweThem) {
    const amounts = batchAmountsByCurrency.get(debt.currency) ?? [];
    amounts.push(draftFor(debt).amount);
    batchAmountsByCurrency.set(debt.currency, amounts);
  }
  const selectedBatchTotal = [...batchAmountsByCurrency]
    .map(([currency, amounts]) => formatMoney(sum(amounts, currency), currency))
    .join(" + ");
  const selectedDraftsComplete =
    selectedIOweThem.length > 0 &&
    selectedIOweThem.every(isSettlementDraftComplete);
  const batchValidationMessage =
    selectedIOweThem.length > 0 && !selectedDraftsComplete
      ? "Complete amount, account, and category for every selected debt before requesting settlement."
      : "";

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

      <div className="mt-5 grid gap-5">
        <DebtTable
          title="They Owe Me"
          debts={balance.theyOweMe}
          viewerUserId={viewerUserId}
          highlightedDebtId={highlightedDebtId}
          emptyText="This person does not owe you on any open debt records."
          renderAction={(debt) =>
            canSettleDirectly(debt, viewerUserId) ? (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={isActing}
                aria-label={`Settle directly: ${debtTitle(debt)}`}
                onClick={() => setSettling(debt)}
              >
                Settle directly
              </Button>
            ) : null
          }
        />
        {settling ? (
          <ConfirmDialog
            title="Settle directly?"
            body={`Record that ${displayPerson(balance)} paid you ${formatMoney(settling.outstandingAmount, settling.currency)} for ${debtTitle(settling)}? No transaction is created.${pendingRequestFor(settling) ? " Their pending settlement request stays pending." : ""}`}
            confirmLabel="Confirm settlement"
            pending={isActing}
            onCancel={() => setSettling(null)}
            onConfirm={() => {
              const debt = settling;
              void onSettleDirectly(debt).finally(() => setSettling(null));
            }}
          />
        ) : null}

        <div className="grid gap-3">
          <div className="min-w-0 flex flex-col justify-between gap-2 lg:flex-row lg:items-end">
            <div>
              <h3 className="text-sm font-semibold uppercase text-slate-500 dark:text-slate-400">
                Batch settlement
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {selectedIOweThem.length} selected · {selectedBatchTotal}
              </p>
            </div>
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={onSubmitBatchSettlement}
            >
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={selectableIOweThem.length === 0}
                onClick={() =>
                  selection.setWindow(selectableIdsIOweThem, !allSelected)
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
            title="I Owe Them"
            debts={balance.iOweThem}
            viewerUserId={viewerUserId}
            selection={selection}
            highlightedDebtId={highlightedDebtId}
            emptyText="You do not owe this person on any open debt records."
            selectableDebts={selectableIOweThem}
            renderAction={(debt) => {
              const draft = draftFor(debt);
              const availableAmount = availableSettlementAmount(debt);
              const settlementCategoryOptions = categoryOptionsFor(debt);

              const pendingRequest = pendingRequestFor(debt);

              if (pendingRequest) {
                const coverage = requestCoverage(debt, pendingRequest);
                return (
                  <div className="text-sm">
                    <p className="font-semibold">
                      Requested{" "}
                      {formatMoney(pendingRequest.amount, debt.currency)} on{" "}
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
                    onSubmit={(event) => onSubmitSettlement(event, debt)}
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
                        updateDraft(debt, "accountId", event.target.value)
                      }
                      required
                    >
                      <option value="">Select account</option>
                      {accounts.map((account) => (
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
                        updateDraft(debt, "categoryId", event.target.value)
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
                      If {displayPerson(balance)} approves, two real transactions are created automatically: an expense
                      {draft.amount ? ` of ${formatMoney(draft.amount, debt.currency)}` : ""} in the account you choose, and an
                      income of the same amount in their account. Nothing is created until they approve.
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
      </div>
    </div>
  );
}
