import type { NotificationSlot } from "@flowledger/shared";

/** Editable values of a notification model, shared by every tab of the detail view. */
export type NotificationModelDraft = {
  name: string;
  description: string;
  code: string;
  isActive: boolean;
  slots: NotificationSlot[];
  bindings: Record<string, string>;
  settings: Record<string, string>;
  notifyOnSuccess: boolean;
  notifyOnFailure: boolean;
  notifyOnSkip: boolean;
};

/** Tabs of the detail view, in display order. */
export type NotificationModelTabId = "form" | "code" | "playground" | "queue" | "logs";

/** The caller's records per slot kind, as `{ id, name, isArchived }`; selects hide archived ones except a slot's current binding. */
export type BindingOptions = Record<"account" | "category" | "group", { id: string; name: string; isArchived: boolean }[]>;
