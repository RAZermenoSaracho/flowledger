import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { RateNotice } from "../../components/RateNotice";
import { AddRecordButton } from "../../components/AddRecordButton";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { monthDays } from "../../utils/dateTime";
import { ShowRecords } from "../../components/ShowRecords";
import { LeaveGuard } from "../../components/FormView/LeaveGuard";
import { BudgetProgress } from "./components/BudgetProgress";
import { CategoryCard } from "./components/CategoryCard";
import { CategoryForm } from "./components/CategoryForm";
import { ListView } from "../../components/ListView";
import { groupByFields } from "../../utils/groupByFields";
import { SearchBar, type SearchBarQuery } from "../../components/SearchBar";
import {
  createConditionWithValue,
  createEmptyGroup
} from "../../utils/searchDomain";
import { formatKnownMoney } from "../../utils/currency";
import * as categoriesClient from "../../services/categories.client";
import type { Category, CategoryFormValues } from "../../types/categories.types";
import { useCategoryRecordActions } from "./hooks/useCategoryRecordActions";
import {
  buildCategorySearchFields,
  CATEGORY_DEFAULT_SEARCH_FIELD,
  CATEGORY_GROUPABLE_FIELDS,
  CATEGORY_SORTABLE_FIELDS
} from "./utils/categorySearchFields";

// Archived categories are excluded by default — same default the old
// dedicated Active/Archived toggle had — but expressed as an ordinary,
// visible, removable FilterBuilder condition instead of hidden logic.
const initialCategoryDomain = {
  ...createEmptyGroup("and"),
  children: [createConditionWithValue("isArchived", "=", "false")]
};

function categoryGroupKey(category: Category, groupById: string) {
  if (groupById === "type")
    return { key: category.type, label: category.type };
  return { key: "", label: "" };
}

/** Categories list page: search/filter/group controls plus the create-category form. */
export function CategoriesPage() {
  const queryClient = useQueryClient();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(
    null
  );
  const [isEditDirty, setIsEditDirty] = useState(false);
  const [isCreateDirty, setIsCreateDirty] = useState(false);
  const [categoryQuery, setCategoryQuery] = useState<SearchBarQuery>({});

  const categorySearchFields = useMemo(() => buildCategorySearchFields(), []);

  const categoriesQuery = useQuery({
    queryKey: ["categories", categoryQuery],
    queryFn: async () =>
      (
        await categoriesClient.listCategories({
          where: categoryQuery.where,
          sort: categoryQuery.sort
        })
      ).categories
  });

  const budgetsQuery = useQuery({
    queryKey: ["category-budgets"],
    queryFn: () => categoriesClient.listCategoryBudgets()
  });
  const budgetById = new Map(budgetsQuery.data?.budgets.map((budget) => [budget.categoryId, budget]));
  const refreshBudgets = () => queryClient.invalidateQueries({ queryKey: ["category-budgets"] });

  const visibleCategories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const groupedCategories = useMemo(
    () =>
      groupByFields(visibleCategories, categoryQuery.groupBy, categoryGroupKey),
    [visibleCategories, categoryQuery.groupBy]
  );

  // Opening another card would discard the unsaved form; a card a search has hidden no longer has one.
  const isEditingCard = visibleCategories.some((category) => category.id === editingCategoryId);

  const createCategory = useMutation({
    mutationFn: (values: CategoryFormValues) =>
      categoriesClient.createCategory(values),
    onSuccess: async () => {
      setIsFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    }
  });

  const updateCategory = useMutation({
    mutationFn: (category: { id: string } & CategoryFormValues) =>
      categoriesClient.updateCategory(category.id, {
        name: category.name,
        type: category.type,
        color: category.color,
        monthlyBudget: category.monthlyBudget,
        monthlyBudgetCurrency: category.monthlyBudgetCurrency
      }),
    // A refused limit usually means the preferred currency changed, so the form's label has to be read again.
    onError: () => void refreshBudgets(),
    onSuccess: async () => {
      await refreshBudgets();
      setEditingCategoryId(null);
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["category-report"] });
    }
  });

  const archiveCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.archiveCategory(categoryId),
    onSuccess: async () => {
      await refreshBudgets();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });

  const restoreCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.restoreCategory(categoryId),
    onSuccess: async () => {
      await refreshBudgets();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    }
  });

  const deleteCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.deleteCategory(categoryId),
    onError: () => {
      void refreshBudgets();
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onSuccess: async () => {
      await refreshBudgets();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["category-report"] });
    }
  });

  const recordActions = useCategoryRecordActions({
    archive: archiveCategory,
    restore: restoreCategory,
    remove: deleteCategory
  });

  const unsavedEdit = isEditingCard && isEditDirty;
  const unsavedCreate = isFormOpen && isCreateDirty;

  return (
    <div className="grid gap-6">
      {isFormOpen ? (
        <Card>
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <h2 className="text-lg font-semibold">New category</h2>
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => setIsFormOpen(false)}
              >
                Cancel
              </Button>
            </div>
            <div className="mt-4">
              <CategoryForm
                submitLabel="Save category"
                pending={createCategory.isPending}
                onDirtyChange={setIsCreateDirty}
                onSubmit={async (values) => {
                  await createCategory.mutateAsync(values);
                }}
              />
            </div>
        </Card>
      ) : null}
      {budgetsQuery.error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Budget progress is unavailable.
        </p>
      ) : null}
      <RateNotice notes={[budgetsQuery.data]} />
      {budgetsQuery.data?.budgets.length ? (
        <Card>
          <h2 className="text-lg font-semibold">Budgets this month</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Only you: your expenses and the shares you accepted.</p>
          {budgetsQuery.data.total ? (
            <>
              <BudgetProgress label="All budgets" figures={budgetsQuery.data.total} />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                The sum of your category cards with a budget. Filters or paging can hide some of them.
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Your budgets use different currencies, so there is no total.
            </p>
          )}
        </Card>
      ) : null}
      {budgetsQuery.data?.groupSpending?.length ? (
        <Card>
          <h2 className="text-lg font-semibold">Group categories this month</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Only your net expense; no personal limit.</p>
          <ul className="mt-2 grid gap-2 text-sm">
            {budgetsQuery.data.groupSpending.map((line) => (
              <li key={line.categoryId} className="flex flex-wrap justify-between gap-x-4">
                <span className="min-w-0 break-words">
                  {line.groupName ? `${line.groupName} · ${line.name}` : line.name}
                </span>
                <span className="break-all font-semibold">{formatKnownMoney(line.spent, line.currency)}</span>
                {line.note ? <span className="w-full text-slate-500 dark:text-slate-400">{line.note}</span> : null}
                <div className="w-full">
                  <ShowRecords
                    scope="category-budgets"
                    label={line.groupName ? `${line.groupName} · ${line.name}` : line.name}
                    query={{ categoryId: line.categoryId, currency: line.currency, ...monthDays(budgetsQuery.data!.month) }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <ListView
        title="Categories"
        actions={
          <AddRecordButton
            label="category"
            onClick={() => setIsFormOpen(true)}
          />
        }
        toolbar={
          <SearchBar
            fields={categorySearchFields}
            groupableFields={CATEGORY_GROUPABLE_FIELDS}
            sortableFields={CATEGORY_SORTABLE_FIELDS}
            defaultSearchField={CATEGORY_DEFAULT_SEARCH_FIELD}
            initialSort={{ field: "name", direction: "asc" }}
            initialDomain={initialCategoryDomain}
            placeholder="Search categories"
            onQueryChange={setCategoryQuery}
          />
        }
        layout="grid"
        items={visibleCategories}
        groups={groupedCategories}
        rowKey={(category) => category.id}
        renderItem={(category) => (
          <CategoryCard
            category={category}
            budget={budgetById.get(category.id)}
            budgetMonth={budgetsQuery.data?.month}
            budgetCurrency={category.groupId ? undefined : budgetsQuery.data?.currency}
            isEditing={editingCategoryId === category.id}
            savePending={updateCategory.isPending}
            onSave={(values) =>
              updateCategory.mutateAsync({ id: category.id, ...values })
            }
            onCancelEdit={() => setEditingCategoryId(null)}
            onDirtyChange={setIsEditDirty}
            actions={recordActions.actionsFor(
              category,
              isEditingCard ? undefined : () => setEditingCategoryId(category.id)
            )}
            error={recordActions.errorFor(category.id)}
          />
        )}
        isLoading={categoriesQuery.isLoading}
        error={categoriesQuery.error?.message}
        emptyText="No categories found."
      />
      {recordActions.dialog}
      <LeaveGuard
        when={unsavedEdit || unsavedCreate}
        saving={(!unsavedEdit || updateCategory.isPending) && (!unsavedCreate || createCategory.isPending)}
        onDiscard={() => {
          setEditingCategoryId(null);
          setIsFormOpen(false);
        }}
      />
    </div>
  );
}
