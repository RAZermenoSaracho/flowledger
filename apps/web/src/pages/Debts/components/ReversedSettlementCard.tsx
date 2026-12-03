import { Link } from "react-router-dom";
import { routes } from "../../../constants/routes";
import type { Debt } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import {
  debtDescription,
  debtTitle,
  otherParty
} from "../utils/debtDisplay";
import { DebtSettlementList } from "./DebtSettlementList";

/**
 * Settled History card for a debt that has a reversed settlement. The debt is outstanding again, so the card says so
 * explicitly and links to it, then lists only its reversed settlements with their Reversed badge and attempt timeline.
 */
export function ReversedSettlementCard({
  debt,
  viewerUserId,
  highlightedSettlementId
}: {
  debt: Debt;
  viewerUserId?: string;
  highlightedSettlementId?: string | null;
}) {
  const detailPath = `${routes.debts}/balances/${encodeURIComponent(otherParty(debt, viewerUserId).key)}?debtId=${encodeURIComponent(debt.id)}`;
  return (
    <div className="min-w-0 break-words rounded-md border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-col justify-between gap-2 sm:flex-row">
        <div className="min-w-0">
          <p className="font-semibold">{debtTitle(debt)}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {debtDescription(debt, viewerUserId)}
          </p>
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Outstanding again
          </p>
          <p className="whitespace-nowrap font-semibold">
            {formatMoney(debt.outstandingAmount, debt.currency)}
          </p>
          <Link
            className="text-sm font-semibold text-pine underline dark:text-emerald-400"
            to={detailPath}
          >
            View debt
          </Link>
        </div>
      </div>
      <DebtSettlementList
        debt={debt}
        viewerUserId={viewerUserId}
        highlightedSettlementId={highlightedSettlementId}
        onlyReversed
      />
    </div>
  );
}
