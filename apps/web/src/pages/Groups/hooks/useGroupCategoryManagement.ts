import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import * as categoriesClient from "../../../services/categories.client";
import * as groupsClient from "../../../services/groups.client";
import type { Category, CategoryFormValues } from "../../../types/categories.types";

/** Mutations and edit-selection state for a group's shared categories; form field state lives in `CategoryForm`. */
export function useGroupCategoryManagement({
  selectedGroupId,
  refreshSelectedGroup
}: {
  selectedGroupId: string | null;
  refreshSelectedGroup: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const refreshBudgets = () => queryClient.invalidateQueries({ queryKey: ["category-budgets"] });
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(
    null
  );

  const addCategory = useMutation({
    mutationFn: (values: CategoryFormValues) =>
      groupsClient.addGroupCategory(selectedGroupId!, values),
    onSuccess: async () => {
      await refreshSelectedGroup();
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
    // A refused limit usually means the group currency changed, so the form's label has to be read again.
    onError: () => void refreshBudgets(),
    onSuccess: async () => {
      await refreshBudgets();
      closeCategoryEditForm();
      await refreshSelectedGroup();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });

  const archiveCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.archiveCategory(categoryId),
    onSuccess: async () => {
      await refreshBudgets();
      await refreshSelectedGroup();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });

  const restoreCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.restoreCategory(categoryId),
    onSuccess: async () => {
      await refreshBudgets();
      await refreshSelectedGroup();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    }
  });

  const deleteCategory = useMutation({
    mutationFn: (categoryId: string) =>
      categoriesClient.deleteCategory(categoryId),
    onError: () => void queryClient.invalidateQueries({ queryKey: ["categories"] }),
    onSuccess: async () => {
      await refreshBudgets();
      await refreshSelectedGroup();
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });

  function openCategoryEditForm(category: Category) {
    setEditingCategoryId(category.id);
  }

  function closeCategoryEditForm() {
    setEditingCategoryId(null);
  }

  return {
    editingCategoryId,
    addCategory,
    updateCategory,
    archiveCategory,
    restoreCategory,
    deleteCategory,
    openCategoryEditForm,
    closeCategoryEditForm
  };
}
