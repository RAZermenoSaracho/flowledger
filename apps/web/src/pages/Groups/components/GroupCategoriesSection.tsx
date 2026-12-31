import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { GroupBudgetSummary } from "./GroupBudgetSummary";
import { CategoryCard } from "../../Categories/components/CategoryCard";
import { CategoryForm } from "../../Categories/components/CategoryForm";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { ListView } from "../../../components/ListView";
import { ModalDialog } from "../../../components/ModalDialog";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import {
  createConditionWithValue,
  createEmptyGroup
} from "../../../utils/searchDomain";
import * as categoriesClient from "../../../services/categories.client";
import {
  buildCategorySearchFields,
  CATEGORY_DEFAULT_SEARCH_FIELD,
  CATEGORY_SORTABLE_FIELDS
} from "../../Categories/utils/categorySearchFields";
import { useCategoryRecordActions } from "../../Categories/hooks/useCategoryRecordActions";
import type { useGroupCategoryManagement } from "../hooks/useGroupCategoryManagement";

const initialGroupCategoryDomain = {
  ...createEmptyGroup("and"),
  children: [createConditionWithValue("isArchived", "=", "false")]
};

/**
 * Card grid of a group's shared categories with its own search/filter controls (a query scoped
 * to this group). Managers get a "+" that opens a create modal and a per-card menu with in-place
 * edit; every change saves on its own through `categoryManagement` and never touches the Group
 * draft. Closing the create modal with unsaved input asks for confirmation first; `onDirtyChange`
 * reports which forms hold unsaved input, for the page's leave guard.
 */
export function GroupCategoriesSection({
  groupId,
  canManageActive,
  categoryManagement,
  onDirtyChange
}: {
  groupId: string;
  canManageActive: boolean;
  categoryManagement: ReturnType<typeof useGroupCategoryManagement>;
  onDirtyChange?: (dirty: { edit: boolean; create: boolean }) => void;
}) {
  const [categoryQuery, setCategoryQuery] = useState<SearchBarQuery>({});
  const [isConfirmingClose, setIsConfirmingClose] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const categorySearchFields = useMemo(() => buildCategorySearchFields(), []);

  const groupCategoriesQuery = useQuery({
    queryKey: ["categories", "group", groupId, categoryQuery],
    queryFn: async () =>
      (
        await categoriesClient.listCategories({
          groupId,
          where: categoryQuery.where,
          sort: categoryQuery.sort
        })
      ).categories
  });

  const budgetsQuery = useQuery({
    queryKey: ["category-budgets", groupId],
    queryFn: () => categoriesClient.listGroupBudgets(groupId)
  });
  const budgetById = new Map(budgetsQuery.data?.budgets.map((budget) => [budget.categoryId, budget]));
  const pendingById = new Map(budgetsQuery.data?.pending.map((budget) => [budget.categoryId, budget]));

  const recordActions = useCategoryRecordActions({
    archive: categoryManagement.archiveCategory,
    restore: categoryManagement.restoreCategory,
    remove: categoryManagement.deleteCategory
  });

  const categories = groupCategoriesQuery.data ?? [];
  const { editingCategoryId, isCreateOpen, closeCategoryCreateForm } = categoryManagement;
  // Opening another card would discard the unsaved form; a card a search has hidden no longer has one.
  const isEditingCard = categories.some((category) => category.id === editingCategoryId);

  // Not reset on unmount: a tab switch keeps the input, so it stays unsaved.
  const unsavedEdit = isEditingCard && editDirty;
  const unsavedCreate = isCreateOpen && createDirty;
  useEffect(() => {
    onDirtyChange?.({ edit: unsavedEdit, create: unsavedCreate });
  }, [unsavedEdit, unsavedCreate, onDirtyChange]);

  function closeCreate() {
    setIsConfirmingClose(false);
    setCreateDirty(false);
    closeCategoryCreateForm();
  }

  function requestCloseCreate() {
    if (createDirty) setIsConfirmingClose(true);
    else closeCreate();
  }

  return (
    <>
      <GroupBudgetSummary groupId={groupId} data={budgetsQuery.data} failed={budgetsQuery.isError} canManage={canManageActive} />
      <ListView
        title="Group categories"
        actions={
          canManageActive ? (
            <button
              type="button"
              aria-label="Add category"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-pine text-white transition hover:bg-pine/90 focus:outline-none focus:ring-2 focus:ring-pine focus:ring-offset-2 dark:bg-emerald-700 dark:hover:bg-emerald-600 dark:focus:ring-offset-slate-950"
              onClick={categoryManagement.openCategoryCreateForm}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null
        }
        toolbar={
          <SearchBar
            fields={categorySearchFields}
            sortableFields={CATEGORY_SORTABLE_FIELDS}
            defaultSearchField={CATEGORY_DEFAULT_SEARCH_FIELD}
            initialSort={{ field: "name", direction: "asc" }}
            initialDomain={initialGroupCategoryDomain}
            placeholder="Search group categories"
            onQueryChange={setCategoryQuery}
          />
        }
        layout="grid"
        items={categories}
        rowKey={(category) => category.id}
        renderItem={(category) => (
          <CategoryCard
            category={category}
            budget={budgetById.get(category.id)}
            pendingBudget={pendingById.get(category.id)}
            budgetCurrency={canManageActive ? (budgetsQuery.data?.currency ?? undefined) : undefined}
            isEditing={editingCategoryId === category.id}
            savePending={categoryManagement.updateCategory.isPending}
            onSave={(values) =>
              categoryManagement.updateCategory.mutateAsync({
                id: category.id,
                ...values
              })
            }
            onCancelEdit={categoryManagement.closeCategoryEditForm}
            onDirtyChange={setEditDirty}
            inputRef={categoryManagement.editInput}
            actions={
              canManageActive
                ? recordActions.actionsFor(
                    category,
                    isEditingCard
                      ? undefined
                      : () => categoryManagement.openCategoryEditForm(category)
                  )
                : undefined
            }
            error={recordActions.errorFor(category.id)}
          />
        )}
        isLoading={groupCategoriesQuery.isLoading}
        error={groupCategoriesQuery.error?.message}
        emptyText="No group categories found."
      />
      {recordActions.dialog}
      {isCreateOpen ? (
        <ModalDialog
          titleId="new-group-category-title"
          title="New group category"
          titleClassName="mb-4 text-lg font-semibold"
          onCancel={requestCloseCreate}
        >
          <CategoryForm
            submitLabel="Add category"
            pending={categoryManagement.addCategory.isPending}
            onDirtyChange={setCreateDirty}
            inputRef={categoryManagement.createInput}
            onCancel={requestCloseCreate}
            onSubmit={async (values) => {
              await categoryManagement.addCategory.mutateAsync(values);
              closeCreate();
            }}
          />
        </ModalDialog>
      ) : null}
      {isCreateOpen && isConfirmingClose ? (
        <ConfirmDialog
          title="Discard unsaved changes?"
          body="Your edits will be lost."
          confirmLabel="Discard changes"
          onConfirm={closeCreate}
          onCancel={() => setIsConfirmingClose(false)}
        />
      ) : null}
    </>
  );
}
