import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import * as categoriesClient from "../../../services/categories.client";
import * as groupsClient from "../../../services/groups.client";
import type { Category, CategoryFormInput, CategoryFormValues } from "../../../types/categories.types";

/**
 * Mutations, which form is open, and the typed input of a group's shared categories. The input is
 * held here because the Categories tab unmounts when another tab is shown.
 */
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
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const editInput = useRef<CategoryFormInput>();
  const createInput = useRef<CategoryFormInput>();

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
    editInput.current = undefined;
    setEditingCategoryId(category.id);
  }

  function closeCategoryEditForm() {
    editInput.current = undefined;
    setEditingCategoryId(null);
  }

  function openCategoryCreateForm() {
    createInput.current = undefined;
    setIsCreateOpen(true);
  }

  function closeCategoryCreateForm() {
    createInput.current = undefined;
    setIsCreateOpen(false);
  }

  return {
    editingCategoryId,
    addCategory,
    updateCategory,
    archiveCategory,
    restoreCategory,
    deleteCategory,
    openCategoryEditForm,
    closeCategoryEditForm,
    isCreateOpen,
    openCategoryCreateForm,
    closeCategoryCreateForm,
    editInput,
    createInput
  };
}
