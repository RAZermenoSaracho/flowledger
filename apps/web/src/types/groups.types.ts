import type { GroupRole } from "@flowledger/shared";
import type { Category } from "./categories.types";
import type { PublicUser } from "./users.types";

/** Group membership record shape. */
export type GroupMember = {
  id: string;
  groupId: string;
  userId: string;
  role: GroupRole;
  user: PublicUser;
  createdAt: string;
  updatedAt: string;
};

/** Group record shape with its categories, members, and optional summary. */
export type Group = {
  id: string;
  name: string;
  description?: string | null;
  ownerUserId: string;
  /** Currency of group budgets and group figures; null until an admin chooses one. */
  currency?: string | null;
  isArchived: boolean;
  archivedAt?: string | null;
  members: GroupMember[];
  categories: Category[];
  summary?: {
    totalIncome: number;
    totalExpenses: number;
    balance: number;
    currency?: string;
  };
  createdAt: string;
  updatedAt: string;
};
