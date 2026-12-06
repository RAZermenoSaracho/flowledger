import { resolveDateInput } from "@flowledger/shared";

const SECONDS_PER_DAY = 86_400;
const MAX_UNIX_SECONDS = 10_000_000_000;

function isEmptyExtra(extra: unknown): boolean {
  if (extra == null) return true;
  if (Array.isArray(extra)) return extra.length === 0;
  return typeof extra === "object" && Object.keys(extra).length === 0;
}

/**
 * Whether a raw Syncfy transaction payload carries a calendar date with no time of day. Syncfy's only transaction time
 * field is `dt_transaction`, which it fills with a date at UTC noon; the payload is date-only when that field is a
 * whole-seconds Unix value (milliseconds precision means a real timestamp) at exactly 12:00:00 UTC and `extra` holds no
 * additional data (absent, null, `{}` or `[]`) that could carry a time. The instant alone is never the test: the field's unit and its siblings are.
 */
export function isSyncfyDateOnlyPayload(rawData: unknown): boolean {
  if (!rawData || typeof rawData !== "object") return false;
  const payload = rawData as Record<string, unknown>;
  const seconds = payload.dt_transaction;
  return (
    typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    seconds <= MAX_UNIX_SECONDS &&
    seconds % SECONDS_PER_DAY === SECONDS_PER_DAY / 2 &&
    isEmptyExtra(payload.extra)
  );
}

/**
 * The `Transaction.date` instant for a stored Syncfy row. A date-only payload becomes 12:00 local on its calendar date in
 * `timeZone`; any other payload keeps the provider instant unchanged.
 */
export function syncfyTransactionInstant(
  row: { transactionDate: Date; rawData: unknown },
  timeZone: string
): Date {
  if (!isSyncfyDateOnlyPayload(row.rawData)) return row.transactionDate;
  return resolveDateInput(row.transactionDate.toISOString().slice(0, 10), timeZone);
}
