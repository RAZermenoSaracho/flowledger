import { Link } from "react-router-dom";
import { routes } from "../../../constants/routes";
import type { Account } from "../../../types/accounts.types";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";

const REASONS = {
  bank_link: "Balance replaced with the bank's",
  manual_edit: "Edited",
  historical_import: "Imported history already in the bank balance"
} as const;

/** The opening balance of an account (before all recorded transactions), when the bank balance was read, and every change with its before and after values. */
export function OpeningBalanceHistory({ account }: { account: Pick<Account, "currency" | "openingBalance"> }) {
  const opening = account.openingBalance;
  if (!opening) return null;
  const money = (value: string) => formatMoney(value, account.currency);

  return (
    <div className="mt-3 break-words text-sm">
      <p className="font-semibold">Opening balance: {money(opening.balance)}</p>
      {opening.balanceAsOf ? (
        <p className="text-slate-500 dark:text-slate-400">
          Bank balance read {formatValuationTime(opening.balanceAsOf)}. Imported transactions dated before then do not
          change the current balance.
        </p>
      ) : null}
      {opening.changes.length ? (
        <ul className="mt-2 space-y-1">
          {opening.changes.map((change) => (
            <li key={`${change.at}-${change.reason}`}>
              {formatValuationTime(change.at)}: {REASONS[change.reason]}, {money(change.before)} to {money(change.after)}
              {change.transactionIds.map((id, index) => (
                <Link key={id} to={routes.transaction(id)} className="ml-2 underline">
                  #{index + 1}
                </Link>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
