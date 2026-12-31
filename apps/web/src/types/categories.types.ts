import type { CategoryType, RateNotes } from "@flowledger/shared";

/** Category record shape as returned by the API. */
export type Category = {
  id: string;
  groupId?: string | null;
  name: string;
  type: CategoryType;
  color?: string | null;
  isArchived: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Editable category fields shared by the create and edit forms. */
export type CategoryFormValues = {
  name: string;
  type: CategoryType;
  color: string;
  /** Present only when the edit form changed the monthly budget; `null` clears it. */
  monthlyBudget?: string | null;
  /** The currency `monthlyBudget` was typed in. */
  monthlyBudgetCurrency?: string;
};

/** What is typed in a category form, held outside it so that it survives the form unmounting. */
export type CategoryFormInput = {
  name: string;
  type: CategoryType;
  color: string;
  /** `null` until the budget is typed. */
  budget: string | null;
};

/** Spent against a limit for the current month. `partial` means an amount had no exchange rate and is left out. */
export type BudgetFigures = {
  currency: string;
  /** Amounts are exact decimal strings. */
  limit: string;
  /** `null`, with `remaining` and `percent`, when nothing could be converted: unknown, not zero. */
  spent: string | null;
  remaining: string | null;
  percent?: number | null;
  partial: boolean;
  /** The API's sentence for a partial figure. */
  note?: string;
};

/** One category's budget as `GET /categories/budgets` returns it. */
export type CategoryBudget = BudgetFigures & {
  categoryId: string;
  name: string;
  color?: string | null;
};

/** Response of `GET /categories/budgets`: `currency` is the one a new limit is stored in; `total` is null without a single shared currency. */
export type CategoryBudgetsResponse = {
  month: string;
  currency: string;
  budgets: CategoryBudget[];
  total: BudgetFigures | null;
  /** Shares left out of this month because their date is unknown, as `"<amount> <currency>"`. */
  undatedShares?: string[];
  /** Caveats of the figures, as on the reports. */
  disclosures?: RateNotes["disclosures"];
  /** This month's net expense in Group categories; these have no personal limit. */
  groupSpending?: GroupSpending[];
};

/** One Group category's line in the personal budget. */
export type GroupSpending = Pick<CategoryBudget, "categoryId" | "name" | "color" | "currency" | "spent" | "partial" | "note"> & {
  /** `null`, with an empty `groupName`, once the user left the Group. */
  groupId: string | null;
  groupName: string;
};

/** A group's spending in the group currency. */
export type GroupSpendingTotal = { currency: string; spent: string | null; partial: boolean; note?: string };

/** A group limit stored in another currency: not counted until it is set again. */
export type PendingBudget = { categoryId: string; name: string; limit: string; currency: string };

/** Response of `GET /categories/budgets?groupId=`: `currency` and the spending figures are null until the group has a currency. */
export type GroupBudgetsResponse = Omit<CategoryBudgetsResponse, "currency"> & {
  currency: string | null;
  /** The zone the group's month follows, the same for every viewer. */
  timeZone: string;
  unbudgeted: GroupSpendingTotal | null;
  spending: GroupSpendingTotal | null;
  pending: PendingBudget[];
};

/** Handlers and pending flags behind a `CategoryCard`'s Edit / Archive / Restore / Delete menu. */
export type CategoryCardActions = {
  /** Omit to keep the card from opening, e.g. while another card is being edited. */
  onEdit?: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
  archivePending?: boolean;
  restorePending?: boolean;
  deletePending?: boolean;
};
