import { useId, useState } from "react";
import { ModalDialog } from "../../../components/ModalDialog";
import { Button } from "../../../components/Button";
import type {
  ReversalConsent,
  SettlementRequest
} from "../../../types/debts.types";
import { useRequestReversal } from "../hooks/useRequestReversal";
import { ReversalTransactionConsent } from "./ReversalTransactionConsent";

/** Requests a reversal with default-off consent for the viewer's own linked transaction. */
export function RequestReversalDialog({
  request,
  viewerUserId,
  onClose
}: {
  request: SettlementRequest;
  viewerUserId: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const [consent, setConsent] = useState<ReversalConsent>({
    removeMyTransaction: false
  });
  const mutation = useRequestReversal();
  const transactionId =
    viewerUserId === request.debtorUserId
      ? request.debtorTransactionId
      : request.creditorTransactionId;
  return (
    <ModalDialog titleId={titleId} title="Request reversal" onCancel={onClose}>
      <div className="grid gap-3 text-sm">
        <p>Nothing changes until the other person approves the reversal.</p>
        <ReversalTransactionConsent
          transactionId={transactionId}
          consent={consent}
          onChange={setConsent}
          disabled={mutation.isPending}
        />
        {mutation.error ? <p role="alert">{mutation.error.message}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate(
                {
                  id: request.id,
                  removeMyTransaction: consent.removeMyTransaction
                },
                { onSuccess: onClose }
              )
            }
          >
            Request reversal
          </Button>
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
