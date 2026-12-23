import type { SavingsGoalProgress } from "@flowledger/shared";
import { formatMoney } from "../../../utils/currency";

const formatDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

/** A savings goal as a bar plus the same facts in words; overdue, partial and outdated never depend on color. */
export function AccountGoalProgress({ goal, currency }: { goal: SavingsGoalProgress; currency: string }) {
  const date = goal.targetDate ? formatDate(goal.targetDate) : null;
  let status = "Goal reached";
  if (!goal.reached) {
    status = `${formatMoney(goal.remaining, currency)} to go`;
    if (goal.overdue) status += ` · the target date ${date} has passed`;
    else if (goal.requiredPerMonth) status += ` · ${formatMoney(goal.requiredPerMonth, currency)} per month until ${date}`;
  }

  return (
    <div className="mt-2 grid gap-1 break-words text-sm">
      <p>
        Goal: {formatMoney(goal.current, currency)} of {formatMoney(goal.target, currency)} ({goal.percent}%)
      </p>
      <progress
        className="h-2 w-full accent-emerald-700"
        max={100}
        value={Math.min(goal.percent, 100)}
        aria-label="Savings goal progress"
      />
      <p className={goal.overdue ? "font-semibold" : "text-slate-500 dark:text-slate-400"}>{status}</p>
      {goal.partial ? (
        <p className="text-amber-700 dark:text-amber-400">Partial: the account has no holdings or some have no value.</p>
      ) : null}
      {goal.stale ? (
        <p className="text-amber-700 dark:text-amber-400">Outdated: a market price has not refreshed.</p>
      ) : null}
    </div>
  );
}
