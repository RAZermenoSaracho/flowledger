import type { AccountType } from "@flowledger/shared";
import { formatEnumLabel } from "../../../utils/enumLabels";

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short"
});

/** Formats an ISO timestamp for display, falling back to "Never" (missing) or "Unknown" (invalid). */
export function formatDateTime(value: string | null | undefined) {
  if (!value) return "Never";

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : dateTime.format(date);
}

/** Formats a status code as a capitalized label, falling back to "Unknown". */
export function formatStatus(value: string | null | undefined) {
  return value ? formatEnumLabel(value) : "Unknown";
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: "Cash",
  checking: "Checking / debit",
  savings: "Savings",
  credit_card: "Credit",
  investment: "Investment",
  crypto: "Crypto",
  other: "Other"
};

/** Human-readable label for an account type; `checking` reads "Checking / debit" since it covers debit and everyday bank accounts. */
export function getAccountTypeLabel(type: AccountType) {
  return ACCOUNT_TYPE_LABELS[type];
}
