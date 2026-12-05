import { isBareDate, resolveDateBound } from "@flowledger/shared";
import type { RawWhereNode } from "../../../db/sieve.types.js";

/**
 * Rewrites a DSQL leaf on `date` whose value is a bare `YYYY-MM-DD` into instant bounds for the whole local day in
 * `timeZone`, so `date <= 2026-11-05` includes that entire day. Any other node, field, operator or datetime value
 * passes through unchanged and keeps datasieve's own instant semantics.
 */
export function localizeBareDateCondition(node: { field: string; op: string; value?: unknown }, timeZone: string): RawWhereNode {
  if (node.field !== "date" || typeof node.value !== "string" || !isBareDate(node.value)) return node;
  const start = resolveDateBound(node.value, "from", timeZone).toISOString();
  const next = resolveDateBound(node.value, "to", timeZone).toISOString();
  const leaf = (op: string, value: string): RawWhereNode => ({ field: "date", op, value });

  switch (node.op) {
    case ">=": return leaf(">=", start);
    case ">": return leaf(">=", next);
    case "<": return leaf("<", start);
    case "<=": return leaf("<", next);
    case "=": return { and: [leaf(">=", start), leaf("<", next)] };
    case "!=": return { or: [leaf("<", start), leaf(">=", next)] };
    default: return node;
  }
}
