import type { SortDirection, WhereNode } from "../utils/searchDomain";
import { apiRequest } from "./api.client";
import type { Category, CategoryBudgetsResponse, GroupBudgetsResponse } from "../types/categories.types";
import { activeTimeZone } from "../utils/dateTime";
import type { CategoryType } from "@flowledger/shared";

export type { SortDirection };

/** The wire shape `GET /categories` accepts — see apps/api's categories read.service.ts. `groupId`/`scope` choose which categories are visible at all; `where`/`sort` filter within that set. */
export type ListCategoriesParams = {
  groupId?: string;
  scope?: "all";
  where?: WhereNode;
  sort?: { field: string; direction: SortDirection }[];
};

/** Fetches categories, optionally merging personal and group categories via `scope: "all"`. */
export function listCategories(params: ListCategoriesParams = {}) {
  return apiRequest<{ categories: Category[] }>("/categories", {
    query: {
      groupId: params.groupId,
      scope: params.scope,
      query: JSON.stringify({ where: params.where, sort: params.sort })
    }
  });
}

/** Fetches the category budgets with this month's progress, in the active time zone. */
export function listCategoryBudgets() {
  return apiRequest<CategoryBudgetsResponse>("/categories/budgets", {
    query: { timeZone: activeTimeZone() }
  });
}

/** Fetches a group's shared budgets with this month's progress, in the group's time zone. */
export function listGroupBudgets(groupId: string) {
  return apiRequest<GroupBudgetsResponse>("/categories/budgets", {
    query: { groupId }
  });
}

/** Creates a category. */
export function createCategory(body: {
  name: string;
  type: CategoryType;
  color?: string | null;
}) {
  return apiRequest<{ category: Category }>("/categories", {
    method: "POST",
    body
  });
}

/** Updates a category's fields. */
export function updateCategory(
  categoryId: string,
  body: { name: string; type: CategoryType; color?: string | null; monthlyBudget?: string | null; monthlyBudgetCurrency?: string }
) {
  return apiRequest<{ category: Category }>(`/categories/${categoryId}`, {
    method: "PUT",
    body
  });
}

/** Archives a category. */
export function archiveCategory(categoryId: string) {
  return apiRequest<{ category: Category }>(
    `/categories/${categoryId}/archive`,
    { method: "POST" }
  );
}

/** Restores an archived category. */
export function restoreCategory(categoryId: string) {
  return apiRequest<{ category: Category }>(
    `/categories/${categoryId}/restore`,
    { method: "POST" }
  );
}

/** Deletes a category. */
export function deleteCategory(categoryId: string) {
  return apiRequest<void>(`/categories/${categoryId}`, { method: "DELETE" });
}
