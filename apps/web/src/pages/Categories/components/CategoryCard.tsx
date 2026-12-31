import type { MutableRefObject } from "react";
import type {
  Category,
  CategoryBudget,
  CategoryCardActions,
  CategoryFormInput,
  CategoryFormValues,
  PendingBudget
} from "../../../types/categories.types";
import { formatMoney } from "../../../utils/currency";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { BudgetProgress } from "./BudgetProgress";
import { ShowRecords } from "../../../components/ShowRecords";
import { monthDays } from "../../../utils/dateTime";
import { CategoryForm } from "./CategoryForm";
import { ActionError } from "../../../components/ActionMenu";
import { RecordCard, type RecordCardAction } from "../../../components/RecordCard";

/**
 * Category list card: color dot, name, Archived badge and type. Pass `actions` to start the edit
 * by clicking the card and to offer Archive-or-Restore / Delete from its three-dot menu; omit it for a read-only card. While `isEditing` the card
 * is replaced in place by a `CategoryForm` (Save changes / Cancel) wired to `onSave` / `onCancelEdit`.
 * `budget` shows this month's progress; `budgetCurrency` offers the budget field while editing an active category.
 * `pendingBudget` is a group limit in another currency, shown as not counted and offered for saving again.
 */
export function CategoryCard({
  category,
  actions,
  isEditing,
  savePending,
  onSave,
  onCancelEdit,
  onDirtyChange,
  inputRef,
  budget,
  budgetCurrency,
  pendingBudget,
  budgetMonth,
  error
}: {
  category: Category;
  actions?: CategoryCardActions;
  isEditing?: boolean;
  savePending?: boolean;
  onSave?: (values: CategoryFormValues) => Promise<unknown>;
  onCancelEdit?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  inputRef?: MutableRefObject<CategoryFormInput | undefined>;
  budget?: CategoryBudget;
  budgetCurrency?: string;
  pendingBudget?: PendingBudget;
  /** The budget's `YYYY-MM` month, so its spent figure can show the records behind it. */
  budgetMonth?: string;
  /** The server's refusal of the last card action. */
  error?: string;
}) {
  if (isEditing && onSave) {
    return (
      <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
        <CategoryForm
          initialValues={{
            name: category.name,
            type: category.type,
            color: category.color ?? "#176b52",
            monthlyBudget: budget?.limit ?? pendingBudget?.limit ?? ""
          }}
          budgetCurrency={category.isArchived ? undefined : budgetCurrency}
          currentBudgetCurrency={budget?.currency ?? pendingBudget?.currency}
          submitLabel="Save changes"
          pending={savePending}
          onSubmit={onSave}
          onCancel={onCancelEdit}
          onDirtyChange={onDirtyChange}
          inputRef={inputRef}
        />
      </div>
    );
  }

  const menu: RecordCardAction[] | undefined = actions && [
    category.isArchived
      ? {
          key: "restore",
          label: "Restore",
          disabled: actions.restorePending,
          onClick: actions.onRestore
        }
      : {
          key: "archive",
          label: "Archive",
          disabled: actions.archivePending,
          onClick: actions.onArchive
        },
    {
      key: "delete",
      label: "Delete",
      variant: "danger",
      disabled: actions.deletePending,
      onClick: actions.onDelete
    }
  ];

  return (
    <RecordCard
      leading={
        <span
          className="h-4 w-4 shrink-0 rounded-full"
          style={{ background: category.color ?? "#cbd5e1" }}
        />
      }
      onOpen={actions?.onEdit}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate font-semibold">{category.name}</span>
          {category.isArchived ? (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Archived
            </span>
          ) : null}
        </span>
      }
      subtitle={
        <p className="text-slate-500 dark:text-slate-400">
          {formatEnumLabel(category.type)}
        </p>
      }
      actions={menu}
      actionsDisplay="menu"
      actionsLabel={`Actions for ${category.name}`}
    >
      {budget ? <BudgetProgress label={`${category.name} budget`} figures={budget} /> : null}
      {pendingBudget ? (
        <p className="mt-2 break-words text-sm text-amber-700 dark:text-amber-400">
          Limit {formatMoney(pendingBudget.limit, pendingBudget.currency)} is not counted until it is set again in the group currency.
        </p>
      ) : null}
      {budget && (budgetMonth || category.groupId) ? (
        <div className="relative z-10 mt-2">
          <ShowRecords
            scope="category-budgets"
            label={category.name}
            // A group budget's month and currency are the group's own, which the server applies.
            query={{ categoryId: category.id, currency: budget.currency, ...(category.groupId ? { scope: "group" as const } : monthDays(budgetMonth!)) }}
          />
        </div>
      ) : null}
      <ActionError message={error} />
    </RecordCard>
  );
}
