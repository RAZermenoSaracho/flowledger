import { GROUP_TOTALS_NOTICE, WRITABLE_TRANSACTION_TYPES } from "@flowledger/shared";
import { Link } from "react-router-dom";
import { CurrencySelect } from "../../../components/CurrencySelect";
import { EditableField, editableControlClassName } from "../../../components/EditableField";
import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { FormDraft } from "../../../types/common.types";
import type { Group } from "../../../types/groups.types";
import type { Transaction } from "../../../types/transactions.types";
import { useRateSuggestion } from "../../../hooks/useRateSuggestion";
import {
  formatTransactionDate,
  formatInputTimeZone,
  transactionDateNowInputValue
} from "../../../utils/dateTime";
import { formatEnumLabel } from "../../../utils/enumLabels";
import type { TransactionDraft } from "../types/transactions.types";
import { selectableCategories, selectableGroups } from "../utils/transactions";
import { cardEntryOptions, isCardDraft, reconcileCardEntry, selectCardEntry } from "../utils/creditCardEntry";
import {
  changeAmount,
  changeType,
  selectAccount,
  selectGroup,
  selectTransferAccount
} from "../utils/transactionDraftReducers";
import {
  differingCurrency,
  destinationAccountId,
  feeApplies,
  feeCurrencyOptions,
  reconcileCurrencyFields
} from "../utils/transactionCurrencies";

/**
 * Details tab of the Transaction Form View: every core field as an always-editable control. Every
 * coupling between fields goes through the pure reducers in `transactionDraftReducers` via
 * `draft.update`. `isNew` enables the create-time sharing couplings (a group suggests a split).
 * `transaction` (existing only) adds the read-only amount in the user's preferred currency.
 * When the execution currency differs from the source account's (or a transfer's destination's),
 * the required "Amount in account currency" / "Amount received" field and an optional fee appear,
 * prefilled from the current rate (`useRateSuggestion`) but always editable; hidden ones are cleared by `reconcileCurrencyFields`. On a credit card the "Card entry" field classifies the entry (a refund also asks for the refunded category) and card income has no Category field.
 */
export function TransactionDetailsFields({
  draft,
  isNew,
  transaction,
  accounts,
  categories,
  groups,
  currentUserId,
  preferredCurrency
}: {
  draft: FormDraft<TransactionDraft>;
  isNew: boolean;
  transaction: Transaction | null;
  accounts: Account[];
  categories: Category[];
  groups: Group[];
  currentUserId?: string;
  preferredCurrency?: string | null;
}) {
  const { values } = draft;
  const isTransfer = values.type === "transfer";
  const selectedGroup = groups.find((group) => group.id === values.groupId);
  const groupOptions = selectableGroups(groups, values.groupId, transaction?.group);
  const groupArchived = groupOptions.find((group) => group.id === values.groupId)?.isArchived ?? false;
  const categoryOptions = selectableCategories(
    values.groupId ? (selectedGroup?.categories ?? []) : categories,
    values.categoryId,
    transaction?.category
  );

  const accountOptions = selectableCategories(accounts, values.accountId, transaction?.account);
  const destinationOptions = selectableCategories(
    accounts,
    values.transferToAccountId,
    transaction?.transferToAccount
  );

  const accountCurrency = differingCurrency(values, accounts, values.accountId);
  const destinationCurrency = differingCurrency(values, accounts, destinationAccountId(values));
  const showFee = feeApplies(values, accounts);
  const cardOptions = cardEntryOptions(values, accounts);
  const isCardIncome = values.type === "income" && isCardDraft(values, accounts);

  const storedValue = transaction?.amountInPreferredCurrency ?? null;
  const unknownValueCurrency = storedValue !== null && !transaction?.valueCurrency;
  const valueCurrency = transaction?.valueCurrency ?? preferredCurrency;
  // Hidden when the value is the amount itself; a value of unknown currency is shown unless it plainly is.
  const showValue =
    transaction !== undefined &&
    transaction !== null &&
    (unknownValueCurrency
      ? preferredCurrency !== transaction.executionCurrency || Number(transaction.amount) !== storedValue
      : Boolean(valueCurrency) && valueCurrency !== transaction.executionCurrency);

  function update(change: (current: TransactionDraft) => TransactionDraft) {
    draft.update((current) =>
      reconcileCurrencyFields(reconcileCardEntry(change(current), accounts), accounts)
    );
  }

  useRateSuggestion({
    enabled: accountCurrency !== null,
    from: values.executionCurrency,
    to: accountCurrency,
    amount: values.amount,
    current: values.accountAmount,
    resetKey: values.accountId,
    onSuggest: (accountAmount) => draft.update((current) => ({ ...current, accountAmount }))
  });
  useRateSuggestion({
    enabled: destinationCurrency !== null,
    from: values.executionCurrency,
    to: destinationCurrency,
    amount: values.amount,
    current: values.destinationAmount,
    resetKey: values.transferToAccountId,
    onSuggest: (destinationAmount) => draft.update((current) => ({ ...current, destinationAmount }))
  });

  function field(key: keyof TransactionDraft) {
    return {
      error: draft.fieldErrors[key],
      dirty: draft.changedKeys.includes(key),
      onRevert: () => draft.revertField(key)
    };
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <EditableField label="Type" {...field("type")}>
        <select
          className={editableControlClassName}
          value={values.type}
          onChange={(event) =>
            update((current) =>
              changeType(current, event.target.value as TransactionDraft["type"], categoryOptions)
            )
          }
        >
          {WRITABLE_TRANSACTION_TYPES.map((type) => (
            <option key={type} value={type} disabled={type === "transfer" && values.isSettlement}>
              {formatEnumLabel(type)}
            </option>
          ))}
        </select>
      </EditableField>
      <EditableField label="Name" {...field("name")}>
        <input
          className={editableControlClassName}
          value={values.name}
          onChange={(event) => draft.setField("name", event.target.value)}
        />
      </EditableField>
      <EditableField label="Amount" {...field("amount")}>
        <input
          className={editableControlClassName}
          type="number"
          step="any"
          value={values.amount}
          onChange={(event) => {
            const amount = event.target.value;
            draft.update((current) =>
              changeAmount(current, amount, { group: selectedGroup, currentUserId, sharing: isNew })
            );
          }}
        />
      </EditableField>
      <EditableField label="Currency" hideLabel {...field("executionCurrency")}>
        <CurrencySelect
          label="Currency"
          value={values.executionCurrency}
          onChange={(value) => update((current) => ({ ...current, executionCurrency: value }))}
          disabled={draft.isSaving}
        />
      </EditableField>
      {showValue ? (
        <div>
          <EditableField label={unknownValueCurrency ? "Value (unknown currency)" : `Value in ${valueCurrency}`} {...field("amountInPreferredCurrency")}>
            <input
              className={editableControlClassName}
              type="number"
              step="any"
              placeholder="Price unavailable"
              value={values.amountInPreferredCurrency}
              onChange={(event) => draft.setField("amountInPreferredCurrency", event.target.value)}
            />
          </EditableField>
          {unknownValueCurrency ? (
            <p className="px-2 text-xs text-slate-500 dark:text-slate-400">
              The currency of this value was not recorded.{preferredCurrency ? ` A new value you enter is saved in ${preferredCurrency}.` : ""}
            </p>
          ) : null}
          {transaction?.amountInPreferredCurrency === null ? (
            <p className="px-2 text-xs text-slate-500 dark:text-slate-400">Price unavailable. You can enter the value by hand.</p>
          ) : null}
        </div>
      ) : null}
      <EditableField label={isTransfer ? "From account" : "Account"} {...field("accountId")}>
        <select
          className={editableControlClassName}
          value={values.accountId}
          onChange={(event) =>
            update((current) => selectAccount(current, event.target.value, accounts))
          }
        >
          <option value="">{isTransfer ? "Select account" : "None"}</option>
          {accountOptions
            .filter((account) => !isTransfer || account.id !== values.transferToAccountId)
            .map((account) => (
              <option key={account.id} value={account.id}>
                {account.isArchived ? `${account.name} (archived)` : account.name}
              </option>
            ))}
        </select>
      </EditableField>
      {accountCurrency ? (
        <EditableField label="Amount in account currency" {...field("accountAmount")}>
          <input
            className={editableControlClassName}
            type="number"
            step="any"
            placeholder={accountCurrency}
            value={values.accountAmount}
            onChange={(event) => draft.setField("accountAmount", event.target.value)}
          />
        </EditableField>
      ) : null}
      {isTransfer ? (
        <EditableField label="To account" {...field("transferToAccountId")}>
          <select
            className={editableControlClassName}
            value={values.transferToAccountId}
            onChange={(event) =>
              update((current) => selectTransferAccount(current, event.target.value))
            }
          >
            <option value="">Select account</option>
            {destinationOptions
              .filter((account) => account.id !== values.accountId)
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.isArchived ? `${account.name} (archived)` : account.name}
                </option>
              ))}
          </select>
        </EditableField>
      ) : null}
      {destinationCurrency ? (
        <EditableField label="Amount received" {...field("destinationAmount")}>
          <input
            className={editableControlClassName}
            type="number"
            step="any"
            placeholder={destinationCurrency}
            value={values.destinationAmount}
            onChange={(event) => draft.setField("destinationAmount", event.target.value)}
          />
        </EditableField>
      ) : null}
      {showFee ? (
        <>
          <EditableField label="Fee (optional)" {...field("feeAmount")}>
            <input
              className={editableControlClassName}
              type="number"
              step="any"
              value={values.feeAmount}
              onChange={(event) => {
                const feeAmount = event.target.value;
                draft.update((current) => ({
                  ...current,
                  feeAmount,
                  feeCurrency: current.feeCurrency || current.executionCurrency
                }));
              }}
            />
          </EditableField>
          <EditableField label="Fee currency" {...field("feeCurrency")}>
            <select
              className={editableControlClassName}
              value={values.feeCurrency}
              onChange={(event) => draft.setField("feeCurrency", event.target.value)}
            >
              <option value="">Select currency</option>
              {feeCurrencyOptions(values, accounts).map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
          </EditableField>
        </>
      ) : null}
      {isTransfer ? null : (
        <>
          {cardOptions ? (
            <EditableField label="Card entry" {...field("creditCardKind")}>
              <select
                className={editableControlClassName}
                value={values.creditCardKind}
                onChange={(event) =>
                  draft.update((current) =>
                    selectCardEntry(current, event.target.value as TransactionDraft["creditCardKind"])
                  )
                }
              >
                {cardOptions.map((option) => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </EditableField>
          ) : null}
          {values.creditCardKind === "refund" ? (
            <div>
              <EditableField label="Refunded category" {...field("expenseOffsetCategoryId")}>
                <select
                  className={editableControlClassName}
                  value={values.expenseOffsetCategoryId}
                  onChange={(event) => draft.setField("expenseOffsetCategoryId", event.target.value)}
                >
                  <option value="">Select category</option>
                  {categories
                    .filter((category) => category.type === "expense")
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
              </EditableField>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Accepted shares are already deducted from your expense. If this is someone paying you back, mark it as a
                settlement instead of a refund.
              </p>
            </div>
          ) : null}
          {isCardIncome ? null : (
            <div>
              <EditableField label="Category" {...field("categoryId")}>
                <select
                  className={editableControlClassName}
                  value={values.categoryId}
                  disabled={groupArchived}
                  onChange={(event) => draft.setField("categoryId", event.target.value)}
                >
                  <option value="">None</option>
                  {categoryOptions
                    .filter((category) => category.type === values.type)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
              </EditableField>
              {groupArchived ? (
                <p className="px-2 text-xs text-slate-500 dark:text-slate-400">
                  Archived group: category can&apos;t be changed
                </p>
              ) : null}
            </div>
          )}
          {/* A refund lowers the group's totals, also a card refund, which has no category field. */}
          {values.groupId && (values.type === "expense" || values.expenseOffsetCategoryId) ? (
            <p className="px-2 text-xs text-slate-500 dark:text-slate-400">{GROUP_TOTALS_NOTICE}</p>
          ) : null}
          <EditableField label="Group" {...field("groupId")}>
            <select
              className={editableControlClassName}
              value={values.groupId}
              onChange={(event) =>
                draft.update((current) =>
                  selectGroup(
                    current,
                    groups.find((group) => group.id === event.target.value),
                    { currentUserId, sharing: isNew }
                  )
                )
              }
            >
              <option value="">None</option>
              {groupOptions.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.isArchived ? `${group.name} (archived)` : group.name}
                </option>
              ))}
            </select>
          </EditableField>
        </>
      )}
      {isTransfer ? null : (
        <div className="sm:col-span-2 xl:col-span-3">
          <label className="flex items-start gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              className="mt-1"
              checked={values.isSettlement}
              disabled={transaction?.settlementMarkLocked || (values.isShared && !values.isSettlement)}
              aria-describedby="settlement-mark-hint"
              onChange={(event) => draft.setField("isSettlement", event.target.checked)}
            />
            Settlement, not counted
          </label>
          <p id="settlement-mark-hint" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Money moving between people: it changes account balances but no income or expense total.
            {values.isShared ? " A shared record cannot be a settlement." : ""}
            {values.isSettlement && !transaction?.settlementMarkLocked ? " Unmark it to make it a transfer." : ""}
            {transaction?.settlementMarkLocked ? (
              <>
                {" "}
                Set by its settlement.{" "}
                <Link className="font-semibold text-pine underline dark:text-emerald-300" to="?tab=related">
                  View the settlement
                </Link>
              </>
            ) : null}
          </p>
        </div>
      )}
      <div className="relative">
        <EditableField label="Date and time" {...field("date")}>
          <input
            className={`${editableControlClassName} box-border max-w-full appearance-none`}
            type="datetime-local"
            value={values.date}
            onChange={(event) => draft.setField("date", event.target.value)}
          />
        </EditableField>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Time zone: {formatInputTimeZone(values.date)}
        </p>
        {/* The native picker's own reset control is browser-rendered and unreliable on some mobile browsers. */}
        <button
          type="button"
          onClick={() => draft.setField("date", transactionDateNowInputValue())}
          className="absolute right-0 top-0 text-xs font-semibold text-pine hover:underline dark:text-emerald-300"
        >
          Reset to now
        </button>
      </div>
      {transaction?.providerImportedTransaction ? (
        <EditableField
          label="Imported from provider"
          readOnly
          display={formatTransactionDate({ date: transaction.providerImportedTransaction.transactionDate })}
        >
          {null}
        </EditableField>
      ) : null}
      <div className="sm:col-span-2 xl:col-span-3">
        <EditableField label="Notes" {...field("notes")}>
          <textarea
            className={`${editableControlClassName} min-h-24`}
            value={values.notes}
            onChange={(event) => draft.setField("notes", event.target.value)}
          />
        </EditableField>
        {isTransfer ? (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Transfers move money between your own accounts, so they cannot be shared or split.
          </p>
        ) : null}
      </div>
    </div>
  );
}
