import { RelatedList } from "../../../components/RelatedList";
import { ShareCategoryField } from "../../../components/ShareCategoryField";
import { useShareResponse } from "../../Debts/hooks/useShareResponse";
import { shareCategoryType } from "../../../utils/sharedExpenseOrigin";
import type { SharedExpense } from "../../../types/sharedExpenses.types";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate } from "../../../utils/dateTime";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { isNonZero } from "../../../utils/money";

/** Participants tab of the Shared Expense Form View: a read-only list; the owner also gets a link to manage participants on the transaction's Sharing tab via `onManage`. Once the original transaction is deleted there is no link, only an "Original transaction deleted" indicator with the recorded deletion time (omitted when unknown). */
export function SharedExpenseParticipantsTab({
  sharedExpense,
  currentUserId,
  onManage
}: {
  sharedExpense: SharedExpense;
  /** The viewer: their accepted rows offer their own category for the share. */
  currentUserId?: string;
  onManage?: () => void;
}) {
  const { respond, isPending, error } = useShareResponse();
  const type = shareCategoryType(sharedExpense);
  const isMineAccepted = (participant: SharedExpense["participants"][number]) =>
    participant.userId === currentUserId && participant.acceptance === "accepted";
  return (
    <div className="grid gap-3">
      <RelatedList
        title="Participants"
        rows={sharedExpense.participants}
        rowKey={(participant) => participant.id}
        emptyText="No participants yet."
        columns={[
          {
            key: "participant",
            header: "Participant",
            cell: (participant) => (
              <span id={`shared-participant-${participant.id}`}>
                {participant.participantName}
              </span>
            )
          },
          {
            key: "kind",
            header: "Kind",
            cell: (participant) => (participant.userId ? "App user" : "Manual")
          },
          {
            key: "share",
            header: "Share",
            cell: (participant) => (
              <span>
                {formatMoney(participant.shareAmount, participant.currency)}
                {(participant.correctionsCount ?? 0) > (participant.corrections?.length ?? 0) ? (
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    Showing the latest {participant.corrections!.length} of {participant.correctionsCount} changes; older ones are kept.
                  </span>
                ) : null}
                {participant.corrections?.map((entry) => (
                  <span key={entry.at} className="block text-xs text-slate-500 dark:text-slate-400">
                    {formatTransactionDate({ date: entry.at })}: {formatMoney(entry.from, entry.fromCurrency ?? entry.currency)} → {formatMoney(entry.to, entry.currency)}
                    {entry.paidTo !== undefined
                      ? `, paid ${formatMoney(entry.paidFrom!, entry.fromCurrency ?? entry.currency)} → ${formatMoney(entry.paidTo, entry.currency)}`
                      : ""}
                  </span>
                ))}
              </span>
            )
          },
          {
            key: "paid",
            header: "Paid",
            cell: (participant) =>
              formatMoney(participant.paidAmount, participant.currency)
          },
          {
            key: "status",
            header: "Status",
            cell: (participant) => (isNonZero(participant.shareAmount) ? formatEnumLabel(participant.status) : "Cancelled")
          },
          {
            key: "response",
            header: "Response",
            cell: (participant) =>
              formatEnumLabel(participant.acceptance ?? "accepted")
          },
          ...(sharedExpense.participants.some(isMineAccepted)
            ? [
                {
                  key: "category",
                  header: "Your category",
                  cell: (participant: SharedExpense["participants"][number]) =>
                    isMineAccepted(participant) ? (
                      <ShareCategoryField
                        type={type}
                        value={participant.categoryId ?? ""}
                        disabled={isPending}
                        onChange={(categoryId) =>
                          respond({ kind: "accept", sharedExpenseId: sharedExpense.id, participantId: participant.id, categoryId: categoryId || null })
                        }
                      />
                    ) : null
                }
              ]
            : [])
        ]}
      />
      {error ? (
        <p role="alert" className="text-sm text-coral dark:text-orange-300">
          {error}
        </p>
      ) : null}
      {sharedExpense.originTransactionDeleted ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Original transaction deleted
          <span className="block">
            Original date: {sharedExpense.originDate ? formatTransactionDate({ date: sharedExpense.originDate }) : "unknown"}
          </span>
          {sharedExpense.originTransactionDeletedAt ? (
            <span className="block">{formatTransactionDate({ date: sharedExpense.originTransactionDeletedAt })}</span>
          ) : null}
        </p>
      ) : onManage ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Participants and shares are edited on the transaction.{" "}
          <button
            type="button"
            className="text-pine underline"
            onClick={onManage}
          >
            Manage participants on the transaction
          </button>
        </p>
      ) : null}
    </div>
  );
}
