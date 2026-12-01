import type { Prisma } from "@prisma/client";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSettlementRow(value: Record<string, unknown>) {
  return "debtorUserId" in value && "creditorUserId" in value && "sharedExpenseParticipantId" in value;
}

function isHiddenFor(row: Record<string, unknown>, viewerUserId: string) {
  return (
    (row.debtorUserId === viewerUserId && Boolean(row.hiddenByDebtorAt)) ||
    (row.creditorUserId === viewerUserId && Boolean(row.hiddenByCreditorAt))
  );
}

/**
 * Deep-copies `value`, dropping from every array the settlement requests the viewer hid and deleting both `hiddenBy*At`
 * fields from every settlement request, so hiding is unobservable (the viewer's own and the counterparty's). Hiding
 * is purely a view filter: it must run on the final projection, never inside `withSettlementPrivacy`.
 */
export function withoutHiddenSettlements<T>(value: T, viewerUserId: string): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => !(isPlainObject(item) && isSettlementRow(item) && isHiddenFor(item, viewerUserId)))
      .map((item) => withoutHiddenSettlements(item, viewerUserId)) as T;
  }
  if (!isPlainObject(value)) return value;

  const copy: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) copy[key] = withoutHiddenSettlements(child, viewerUserId);
  if (isSettlementRow(copy)) {
    delete copy.hiddenByDebtorAt;
    delete copy.hiddenByCreditorAt;
  }
  return copy as T;
}

/** Prisma `where` fragment matching settlement requests the viewer has not hidden; the query-side twin of {@link withoutHiddenSettlements}. */
export function visibleToWhere(viewerUserId: string): Prisma.SettlementRequestWhereInput {
  return {
    NOT: {
      OR: [
        { debtorUserId: viewerUserId, hiddenByDebtorAt: { not: null } },
        { creditorUserId: viewerUserId, hiddenByCreditorAt: { not: null } }
      ]
    }
  };
}
