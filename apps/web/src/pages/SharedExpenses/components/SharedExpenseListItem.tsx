import { RecordCard } from "../../../components/RecordCard";
import { routes } from "../../../constants/routes";
import type { SharedExpense } from "../../../types/sharedExpenses.types";
import { compare, subtract } from "../../../utils/money";
import { formatMoney } from "../../../utils/currency";
import { formatSharedExpenseTotal } from "../../../utils/sharedExpenseOrigin";
import { splitDirectionLabel } from "../utils/sharedExpenseDisplay";
import { formatEnumLabel } from "../../../utils/enumLabels";

/** One row in the shared expenses list, showing split direction and participant status; the whole card links to the Shared Expense view. */
export function SharedExpenseListItem({
  sharedExpense,
  linkState,
  isHighlighted,
  highlightedParticipantId,
  currentUserId
}: {
  sharedExpense: SharedExpense;
  /** Router state for the record pager of the originating list. */
  linkState?: unknown;
  isHighlighted: boolean;
  highlightedParticipantId: string | null;
  currentUserId: string | undefined;
}) {
  return (
    <RecordCard
      className="min-w-0"
      to={routes.sharedExpense(sharedExpense.id)}
      linkState={linkState}
      id={`shared-expense-${sharedExpense.id}`}
      highlightClassName={
        isHighlighted
          ? "border-pine bg-mint dark:border-emerald-500 dark:bg-emerald-950"
          : undefined
      }
      title={<span className="block truncate font-semibold">{sharedExpense.title}</span>}
      subtitle={
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {formatEnumLabel(sharedExpense.status)} ·{" "}
          {splitDirectionLabel(sharedExpense, currentUserId)} ·{" "}
          <span className="font-semibold text-ink dark:text-slate-100">
            {formatSharedExpenseTotal(sharedExpense)}
          </span>
          {sharedExpense.originTransactionDeleted ? " · Original transaction deleted" : null}
        </p>
      }
    >
      <div className="mt-3 grid gap-2">
        {sharedExpense.participants.map((participant) => (
          <div
            id={`shared-participant-${participant.id}`}
            key={participant.id}
            className={`rounded-md p-2 text-sm transition ${
              highlightedParticipantId === participant.id
                ? "bg-white ring-2 ring-pine dark:bg-slate-900 dark:ring-emerald-500"
                : "bg-slate-50 dark:bg-slate-950"
            }`}
          >
            <span className="font-medium">
              {participant.userId ? "App user" : "Manual"}
            </span>{" "}
            · {participant.participantName}:{" "}
            {formatMoney(participant.paidAmount, participant.currency)}{" "}
            {compare(participant.paidAmount, participant.shareAmount, participant.currency) > 0 ? "paid on a" : "settled of"}{" "}
            {formatMoney(participant.shareAmount, participant.currency)}
            {compare(participant.paidAmount, participant.shareAmount, participant.currency) > 0
              ? ` share, ${formatMoney(subtract(participant.paidAmount, participant.shareAmount, participant.currency), participant.currency)} owed back`
              : null}
          </div>
        ))}
      </div>
    </RecordCard>
  );
}
