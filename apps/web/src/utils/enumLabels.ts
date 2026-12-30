import type { HoldingKind } from "@flowledger/shared";

/** Formats a snake_case enum value as a human-readable, capitalized label (e.g. `"credit_card"` -> `"Credit card"`, `"income"` -> `"Income"`). */
export function formatEnumLabel(value: string): string {
  const withSpaces = value.replaceAll("_", " ");
  return withSpaces.charAt(0).toUpperCase() + withSpaces.slice(1);
}

/** Display names of the holding asset kinds. */
export const HOLDING_KIND_LABELS: Record<HoldingKind, string> = {
  crypto: "Crypto",
  fiat: "Cash",
  stock: "Stock",
  etf: "ETF",
  other: "Other"
};
