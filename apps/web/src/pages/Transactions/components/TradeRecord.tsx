import { TRADE_READ_ONLY_MESSAGE } from "@flowledger/shared";
import { Link } from "react-router-dom";
import { Card } from "../../../components/Card";
import { RecordPager } from "../../../components/FormView/RecordPager";
import type { RecordPagerConfig } from "../../../types/recordPager.types";
import type { Transaction } from "../../../types/transactions.types";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate, formatTransactionTimeZone } from "../../../utils/dateTime";
import { formatEnumLabel } from "../../../utils/enumLabels";

/** The cash an investment trade moved on its account, signed in words; a swap or asset transfer without a fee moved none. */
function cashMoved(transaction: Transaction) {
  if (!transaction.accountAmount || !transaction.account) return "None";
  const amount = formatMoney(transaction.accountAmount, transaction.account.currency);
  return transaction.type === "sell" ? `${amount} in` : `${amount} out`;
}

/** An investment trade: shown in full, with nothing to edit or delete. */
export function TradeRecord({
  transaction,
  backLink,
  recordPager
}: {
  transaction: Transaction;
  backLink: { to: string; label: string };
  recordPager: RecordPagerConfig | undefined;
}) {
  const facts = [
    ["Type", formatEnumLabel(transaction.type)],
    ["Value", formatMoney(transaction.amount, transaction.executionCurrency)],
    ["Date", `${formatTransactionDate(transaction)} ${formatTransactionTimeZone(transaction.date)}`],
    ["Account", transaction.account?.name ?? "No account"],
    ...(transaction.transferToAccount ? [["To account", transaction.transferToAccount.name]] : []),
    ["Cash moved", cashMoved(transaction)],
    ...(transaction.notes ? [["Notes", transaction.notes]] : [])
  ];
  return (
    <Card>
      <Link to={backLink.to} className="text-sm text-pine underline dark:text-emerald-300">
        {backLink.label}
      </Link>
      <h1 className="mt-2 break-words text-xl font-semibold">{transaction.name}</h1>
      <p className="mt-2 text-sm font-semibold">{TRADE_READ_ONLY_MESSAGE}.</p>
      <dl className="mt-3 grid gap-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <RecordPager config={recordPager} />
    </Card>
  );
}
