import { OutdatedNotice } from "../../../components/RateNotice";
import { ActionError } from "../../../components/ActionMenu";
import {
  RecordCard,
  type RecordCardAction
} from "../../../components/RecordCard";
import { routes } from "../../../constants/routes";
import type { Account } from "../../../types/accounts.types";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";
import { getAccountTypeLabel } from "../utils/accountDisplay";
import { AccountGoalProgress } from "./AccountGoalProgress";

/** One row in the accounts list: a summary that links to the account's own view, with its actions menu and the last refused action. */
export function AccountListItem({
  account,
  linkState,
  preferredCurrency,
  actions,
  error
}: {
  account: Account;
  /** Router state for the record pager of the originating list. */
  linkState?: unknown;
  preferredCurrency: string | null | undefined;
  actions?: RecordCardAction[];
  error?: string;
}) {
  return (
    <RecordCard
      to={routes.account(account.id)}
      linkState={linkState}
      actions={actions}
      actionsLabel={`Actions for ${account.name}`}
      actionsDisplay="menu"
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 break-words text-base font-semibold">
            {account.name}
          </span>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {account.source === "synced" ? "Synced" : "Manual"}
          </span>
          {account.isArchived ? (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Archived
            </span>
          ) : null}
        </span>
      }
      subtitle={
        <div className="mt-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {getAccountTypeLabel(account.type)} · {account.currency}
          </p>
          {account.holdingsValuation ? (
            <>
            <p className="text-sm font-semibold">
              Total value{" "}
              {formatMoney(
                account.holdingsValuation.value,
                account.holdingsValuation.currency
              )}
              {account.holdingsValuation.status === "partial" ? (
                <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold dark:bg-slate-800">
                  Partial
                </span>
              ) : null}
              {account.holdingsValuation.status === "empty" ? (
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                  No holdings yet
                </span>
              ) : null}
            </p>
              {account.holdingsValuation.cash.startsWith("-") ? (
                <p className="break-words text-sm text-coral dark:text-orange-300">
                  Negative cash: {formatMoney(account.holdingsValuation.cash, account.holdingsValuation.currency)}
                </p>
              ) : null}
              <OutdatedNotice asOf={account.holdingsValuation.outdatedAsOf} />
            </>
          ) : (
            <>
              <p
                className={`text-sm font-semibold ${
                  !account.currentBalance?.startsWith("-")
                    ? "text-pine dark:text-emerald-300"
                    : "text-coral dark:text-orange-300"
                }`}
              >
                FlowLedger balance{" "}
                <span className="whitespace-nowrap tabular-nums">
                  {formatMoney(account.currentBalance ?? 0, account.currency)}
                </span>
              </p>
              {preferredCurrency &&
              preferredCurrency !== account.currency &&
              account.currentBalanceInPreferredCurrency !== undefined ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {account.currentBalanceInPreferredCurrency === null
                    ? `Price unavailable (${preferredCurrency})`
                    : formatMoney(account.currentBalanceInPreferredCurrency, preferredCurrency)}
                  {account.rateStatus === "outdated" && account.rateAsOf
                    ? ` (not current, price from ${formatValuationTime(account.rateAsOf)})`
                    : null}
                </p>
              ) : null}
            </>
          )}
          {account.goal ? <AccountGoalProgress goal={account.goal} currency={account.currency} /> : null}
          {account.identifier ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {account.identifier}
            </p>
          ) : null}
        </div>
      }
    >
      <ActionError message={error && `${account.name}: ${error}`} />
    </RecordCard>
  );
}
