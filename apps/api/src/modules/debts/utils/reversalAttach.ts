function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSettlementRow(value: Record<string, unknown>) {
  return "debtorUserId" in value && "creditorUserId" in value && "sharedExpenseParticipantId" in value && typeof value.id === "string";
}

/** Ids of every settlement request row nested anywhere in `value`. */
export function collectSettlementIds(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => collectSettlementIds(item, into));
  else if (isPlainObject(value)) {
    if (isSettlementRow(value)) into.add(value.id as string);
    Object.values(value).forEach((child) => collectSettlementIds(child, into));
  }
  return into;
}

/** Deep-copies `value`, adding `reversals` (newest first, possibly empty) to every settlement request row from `bySettlementId`. */
export function withReversals<T>(value: T, bySettlementId: Map<string, unknown[]>): T {
  if (Array.isArray(value)) return value.map((item) => withReversals(item, bySettlementId)) as T;
  if (!isPlainObject(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) copy[key] = withReversals(child, bySettlementId);
  if (isSettlementRow(copy)) copy.reversals = bySettlementId.get(copy.id as string) ?? [];
  return copy as T;
}
