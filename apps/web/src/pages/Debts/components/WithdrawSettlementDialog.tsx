import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { SettlementRequest } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { useWithdrawSettlement } from "../hooks/useWithdrawSettlement";

/** Confirms and performs the withdrawal of the viewer's own pending request; a failure stays in the dialog. */
export function WithdrawSettlementDialog({ request, onClose }: { request: SettlementRequest; onClose: () => void }) {
  const withdraw = useWithdrawSettlement();
  const debt = request.sharedExpenseParticipant;
  return (
    <ConfirmDialog
      title="Withdraw settlement request?"
      body={
        <>
          <p className="break-words">
            Your request of {formatMoney(request.amount, debt?.currency ?? "USD")}
            {debt ? ` for ${debt.sharedExpense.title}` : ""} will be withdrawn and the other person will be notified. No transaction is
            created and you can request it again.
          </p>
          {withdraw.error ? (
            <p role="alert" className="mt-2 text-coral dark:text-orange-300">
              {withdraw.error.message}
            </p>
          ) : null}
        </>
      }
      confirmLabel="Withdraw"
      pending={withdraw.isPending}
      onCancel={onClose}
      onConfirm={() => withdraw.mutate(request.id, { onSuccess: onClose })}
    />
  );
}
