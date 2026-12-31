import { Link } from "react-router-dom";
import { routes } from "../../../constants/routes";
import type { Account } from "../../../types/accounts.types";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";

const REASONS = {
  bank_link: "Balance replaced with the bank's",
  manual_edit: "Edited",
  historical_import: "Imported history already in the bank balance",
  transaction_edit: "Imported transaction edited",
  transaction_delete: "Imported transaction deleted",
  cash_migration: "Cash became the account balance"
} as const;

/** When an account's bank balance was fetched and every recorded change of its opening balance, before and after. */
export function OpeningBalanceHistory({ account }: { account: Pick<Account, "currency" | "openingBalance"> }) {
  const opening = account.openingBalance;
  if (!opening) return null;
  const money = (value: string) => formatMoney(value, account.currency);

  return (
    <div className="mt-3 break-words text-sm">
      {opening.balanceAsOf ? (
        <p className="text-slate-500 dark:text-slate-400">
          Bank balance fetched {formatValuationTime(opening.balanceAsOf)}. Imported transactions dated before then count
          as already included in it.
        </p>
      ) : null}
      {opening.historyMayBeCountedTwice ? (
        <p className="text-amber-700 dark:text-amber-300">
          A linked bank connection has no dated balance, so its imported history may be counted twice.
        </p>
      ) : null}
      {opening.changes.length ? (
        <>
          <p className="mt-2 font-semibold">Opening balance changes</p>
          <ul className="mt-1 space-y-1">
            {opening.changes.map((change, position) => (
              <li key={position}>
                {formatValuationTime(change.at)}: {REASONS[change.reason]}, {money(change.before)} to{" "}
                {money(change.after)}
                {change.transactionIds.map((id, index) =>
                  change.reason === "transaction_delete" ? null : (
                    <Link key={id} to={routes.transaction(id)} className="ml-2 underline">
                      #{index + 1}
                    </Link>
                  )
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
