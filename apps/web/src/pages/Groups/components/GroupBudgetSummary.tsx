import { GROUP_TOTALS_NOTICE } from "@flowledger/shared";
import { Card } from "../../../components/Card";
import { RateNotice } from "../../../components/RateNotice";
import { ShowRecords } from "../../../components/ShowRecords";
import type { GroupBudgetsResponse } from "../../../types/categories.types";
import { formatKnownMoney } from "../../../utils/currency";
import { BudgetProgress } from "../../Categories/components/BudgetProgress";

/**
 * This month's group budget: the sum of the category limits, spending outside them and all group spending, or what is
 * missing to have one. `canManage` words the missing-currency prompt for an admin.
 */
export function GroupBudgetSummary({
  groupId,
  data,
  failed,
  canManage
}: {
  groupId: string;
  data?: GroupBudgetsResponse;
  failed: boolean;
  canManage: boolean;
}) {
  if (failed) {
    return (
      <p role="alert" className="mb-4 text-sm text-red-600 dark:text-red-400">
        Budget progress is unavailable.
      </p>
    );
  }
  if (!data) return null;

  const { currency, timeZone, total, unbudgeted, spending, pending } = data;
  const lines = [
    ["Outside budget limits", unbudgeted, { outsideBudgets: "true" as const }],
    ["All group spending", spending, {}]
  ] as const;

  return (
    <Card className="mb-4 break-words">
      <h2 className="text-lg font-semibold">Group budget this month</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400">Whole group: every member&apos;s expenses, less refunds.</p>
      <RateNotice notes={[data]} />
      {currency === null ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {canManage
            ? "Set the group currency on the General tab to add budgets."
            : "Budgets need a group currency, which a group admin has not set yet."}
        </p>
      ) : total ? (
        <>
          <BudgetProgress label="Group budget" figures={total} />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            The sum of the category cards below. Filters or paging can hide some of them.
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {pending.length
            ? `Incomplete: no limit counts until it is set again in ${currency}.`
            : "No category has a limit yet."}
        </p>
      )}
      {lines.map(([label, figures, filter]) =>
        figures ? (
          <div key={label} className="mt-2 text-sm">
            <p>
              {label}: {formatKnownMoney(figures.spent, figures.currency)}
            </p>
            {figures.note ? <p className="text-amber-700 dark:text-amber-400">{figures.note}</p> : null}
            <ShowRecords scope="category-budgets" label={label} query={{ scope: "group", groupId, currency: figures.currency, ...filter }} />
          </div>
        ) : null
      )}
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        The month follows the group&apos;s time zone ({timeZone}), the same for every member.
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{GROUP_TOTALS_NOTICE}</p>
    </Card>
  );
}
