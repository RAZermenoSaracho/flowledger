import { EditableField, editableControlClassName } from "../../../components/EditableField";
import type { Account } from "../../../types/accounts.types";
import type { FormDraft } from "../../../types/common.types";
import type { AccountDraft } from "../types/accounts.types";
import { isHoldingType } from "../utils/holdingsDraft";
import { AccountGoalProgress } from "./AccountGoalProgress";

/**
 * The account's savings goal on the General tab: target amount, optional date and the saved progress. Absent for credit
 * cards, which cannot have one.
 */
export function AccountGoalSection({ account, draft }: { account: Account; draft: FormDraft<AccountDraft> }) {
  const { values } = draft;
  if (values.type === "credit_card") {
    return account.goalAmount && account.type !== "credit_card" ? (
      <p className="mt-4 text-sm text-amber-700 dark:text-amber-400">Changing to a credit card removes the savings goal.</p>
    ) : null;
  }

  const field = (key: "goalAmount" | "goalDate") => ({
    error: draft.fieldErrors[key],
    dirty: draft.changedKeys.includes(key),
    onRevert: () => draft.revertField(key)
  });
  const note = "text-sm text-slate-500 dark:text-slate-400";

  return (
    <section className="mt-4 grid gap-3">
      <h2 className="font-semibold">Savings goal</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <EditableField label="Target amount" {...field("goalAmount")}>
          <input
            className={editableControlClassName}
            inputMode="decimal"
            value={values.goalAmount}
            onChange={(event) => draft.setField("goalAmount", event.target.value)}
          />
        </EditableField>
        <EditableField label="Target date (optional)" {...field("goalDate")}>
          <input
            className={editableControlClassName}
            type="date"
            value={values.goalDate}
            onChange={(event) => draft.setField("goalDate", event.target.value)}
          />
        </EditableField>
      </div>
      {account.goalAmount && values.currency !== account.currency ? (
        <p className={note}>Changing the currency removes the goal unless you enter a new target amount.</p>
      ) : null}
      {isHoldingType(values.type) ? (
        <p className={note}>Progress follows the value of the holdings, not transfers.</p>
      ) : null}
      {account.isArchived && account.goalAmount ? (
        <p className={note}>Progress is not shown while the account is archived.</p>
      ) : null}
      {account.goal ? (
        <AccountGoalProgress
          goal={account.goal}
          currency={account.currency}
          outdatedAsOf={account.holdingsValuation?.outdatedAsOf}
        />
      ) : null}
    </section>
  );
}
