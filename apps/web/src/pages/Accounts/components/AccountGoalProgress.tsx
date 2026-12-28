import type { SavingsGoalProgress } from "@flowledger/shared";
import { OutdatedNotice } from "../../../components/RateNotice";
import { formatMoney } from "../../../utils/currency";

const formatDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

/** A savings goal as a bar plus the same facts in words; overdue, partial and outdated never depend on color. Amounts never break across lines. */
export function AccountGoalProgress({
  goal,
  currency,
  outdatedAsOf
}: {
  goal: SavingsGoalProgress;
  currency: string;
  /** The holdings total's `outdatedAsOf`; omitted in the account list, where the notice sits right above the goal. */
  outdatedAsOf?: string | null;
}) {
  const date = goal.targetDate ? formatDate(goal.targetDate) : null;
  const money = (amount: string) => <span className="whitespace-nowrap tabular-nums">{formatMoney(amount, currency)}</span>;

  return (
    <div className="mt-2 grid gap-1 break-words text-sm">
      <p>
        Goal: {money(goal.current)} of {money(goal.target)} ({goal.percent}%)
      </p>
      <progress
        className="h-2 w-full accent-emerald-700"
        max={100}
        value={Math.min(goal.percent, 100)}
        aria-label="Savings goal progress"
      />
      <p className={goal.overdue ? "font-semibold" : "text-slate-500 dark:text-slate-400"}>
        {goal.reached ? "Goal reached" : <>{money(goal.remaining)} to go</>}
        {goal.overdue ? ` · the target date ${date} has passed` : null}
        {!goal.reached && goal.requiredPerMonth ? <> · needs {money(goal.requiredPerMonth)} per month until {date}</> : null}
      </p>
      {goal.partial ? (
        <p className="text-amber-700 dark:text-amber-400">Partial: the account has no holdings or some have no value.</p>
      ) : null}
      <OutdatedNotice asOf={outdatedAsOf} />
    </div>
  );
}
