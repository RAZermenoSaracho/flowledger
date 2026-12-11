import type { FormEvent } from "react";
import { Button } from "../../../components/Button";
import { SelectField } from "../../../components/FormField";
import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { SettlementRequest } from "../../../types/debts.types";
import { formatPublicUser } from "../../../utils/publicUser";
import { sharedExpenseOrigin } from "../../../utils/sharedExpenseOrigin";
import type { SettlementApprovalDraft } from "../types/debts.types";
import { useApprovalPreview } from "../hooks/useApprovalPreview";
import { AccountAmountField } from "./AccountAmountField";
import { ApprovalPreviewPanel } from "./ApprovalPreviewPanel";

/** Approve/reject controls and account/category selection for a settlement request; shows the required "Amount in account currency" when the deposit account's currency differs from the debt's. */
export function ApprovalActions({
  request,
  accounts,
  incomeCategories,
  expenseOffsetCategories,
  draft,
  isActing,
  error,
  onDraftChange,
  onApprove,
  onReject
}: {
  request: SettlementRequest;
  accounts: Account[];
  incomeCategories: Category[];
  expenseOffsetCategories: Category[];
  draft: SettlementApprovalDraft;
  isActing: boolean;
  /** Server message from the last failed approval of this request, such as the remaining balance. */
  error?: string | null;
  onDraftChange: (field: keyof SettlementApprovalDraft, value: string) => void;
  onApprove: (event: FormEvent) => void;
  onReject: () => void;
}) {
  const originalType = request.sharedExpenseParticipant
    ? sharedExpenseOrigin(request.sharedExpenseParticipant.sharedExpense).type
    : undefined;

  const preview = useApprovalPreview(request.id, draft);
  const hasBlockers = (preview.data?.blockers.length ?? 0) > 0;
  const previewPending = Boolean(draft.accountId && draft.categoryId) && preview.isFetching;

  return (
    <form className="grid w-full max-w-md gap-3" onSubmit={onApprove}>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Approving creates two real transactions automatically: an income in your account and an expense in the
        requester&apos;s account. Settlement records alone never change a balance.
      </p>
      <SelectField
        label="Deposit account"
        value={draft.accountId}
        onChange={(event) => onDraftChange("accountId", event.target.value)}
        required
      >
        <option value="">Select account</option>
        {accounts.filter((account) => !account.isArchived).map((account) => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
      </SelectField>
      {request.sharedExpenseParticipant ? (
        <AccountAmountField
          accounts={accounts}
          accountId={draft.accountId}
          currency={request.sharedExpenseParticipant.currency}
          amount={request.amount}
          value={draft.accountAmount}
          onChange={(value) => onDraftChange("accountAmount", value)}
        />
      ) : null}
      <SelectField
        label="Income category"
        value={draft.categoryId}
        onChange={(event) => onDraftChange("categoryId", event.target.value)}
        required
      >
        <option value="">Select category</option>
        {incomeCategories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Offset category"
        value={draft.expenseOffsetCategoryId}
        onChange={(event) =>
          onDraftChange("expenseOffsetCategoryId", event.target.value)
        }
        disabled={originalType !== "expense"}
      >
        <option value="">No offset</option>
        {expenseOffsetCategories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </SelectField>
      {error ? (
        <p role="alert" className="text-sm text-coral dark:text-orange-300">
          {error}
        </p>
      ) : null}
      <ApprovalPreviewPanel
        preview={preview.data}
        isLoading={previewPending}
        error={preview.error?.message ?? null}
        requesterName={request.debtor ? formatPublicUser(request.debtor) : "The requester"}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="submit"
          className="w-full"
          disabled={isActing || !draft.accountId || !draft.categoryId || hasBlockers}
        >
          Approve and create transactions
        </Button>
        <Button
          type="button"
          variant="danger"
          className="w-full"
          disabled={isActing}
          onClick={onReject}
        >
          Reject
        </Button>
      </div>
    </form>
  );
}
