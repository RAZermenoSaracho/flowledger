import { addLocalDays, startOfLocalDay, zoneFields, zonedLocalToUtc } from "@flowledger/shared";
import type { Transaction } from "../types/transactions.types";

let profileTimeZone: string | null = null;

/** Sets the signed-in user's profile time zone; `null` falls back to the device zone. Called by `AuthProvider`. */
export function setProfileTimeZone(timeZone: string | null | undefined) {
  profileTimeZone = timeZone || null;
}

/** The device's IANA time zone, read on every call so it follows the OS setting. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** The zone every transaction date is entered, shown and filtered in: the profile zone when set, else the device zone. Also sent to the API as `timeZone`. */
export function activeTimeZone(): string {
  return profileTimeZone ?? deviceTimeZone();
}

const pad = (value: number) => String(value).padStart(2, "0");

function toInputValue(date: Date): string {
  const f = zoneFields(date, activeTimeZone());
  return `${f.year}-${pad(f.month)}-${pad(f.day)}T${pad(f.hour)}:${pad(f.minute)}`;
}

/** The UTC instant of a `YYYY-MM-DDTHH:mm` wall-clock value in the active zone. */
function inputValueToInstant(inputValue: string): Date {
  const [day = "", time = "00:00"] = inputValue.split("T");
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  if ([y, m, d, hh, mm].some((part) => part === undefined || Number.isNaN(part))) return new Date(NaN);
  return zonedLocalToUtc({ y: y!, m: m!, d: d!, hh, mm }, activeTimeZone());
}

const DATE_TIME_FORMAT = {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit"
} as const;

/** Formats a transaction's execution date and time in the active time zone and the device's locale. */
export function formatTransactionDate(transaction: Pick<Transaction, "date">): string {
  return new Date(transaction.date).toLocaleString(undefined, {
    ...DATE_TIME_FORMAT,
    timeZone: activeTimeZone()
  });
}

/** A short label for the active zone at `date` (for example `GMT-6`), shown beside displayed dates and under the date-time input. */
export function formatTransactionTimeZone(date: string | Date = new Date()): string {
  const at = new Date(date);
  const parts = new Intl.DateTimeFormat(undefined, {
    timeZone: activeTimeZone(),
    timeZoneName: "short"
  }).formatToParts(Number.isNaN(at.getTime()) ? new Date() : at);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? activeTimeZone();
}

/** Formats a valuation's last-updated instant (an ISO string) as `YYYY/MM/DD HH:mm` (24-hour) in the device's timezone. */
export function formatValuationTime(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The {@link formatTransactionTimeZone} label for a `datetime-local` value; an empty or partial value falls back to now. */
export function formatInputTimeZone(inputValue: string): string {
  const instant = inputValueToInstant(inputValue);
  return formatTransactionTimeZone(Number.isNaN(instant.getTime()) ? new Date() : instant);
}

/** A transaction's execution time in the active time zone, as a `datetime-local` value (`YYYY-MM-DDTHH:mm`). Its first 7 characters are the displayed month. */
export function transactionDateInputValue(
  transaction: Pick<Transaction, "date">
): string {
  return toInputValue(new Date(transaction.date));
}

/** The current time in the active zone as a `datetime-local` value. */
export function transactionDateNowInputValue(): string {
  return toInputValue(new Date());
}

/**
 * Converts a `datetime-local` value (wall-clock time in the active zone) to the UTC instant to send. With an
 * `original`, returns `undefined` when the value matches its prefill, so saving leaves the stored timestamp alone,
 * and otherwise keeps the original's seconds and milliseconds, which the field doesn't show.
 */
export function transactionDateRequestValue(
  inputValue: string,
  original?: Pick<Transaction, "date">
): string | undefined {
  const next = inputValueToInstant(inputValue);
  if (original) {
    if (inputValue === transactionDateInputValue(original)) return undefined;
    const originalDate = new Date(original.date);
    next.setUTCSeconds(originalDate.getUTCSeconds(), originalDate.getUTCMilliseconds());
  }
  return next.toISOString();
}

/** The UTC instant at which a `YYYY-MM-DD` calendar day, shifted by `days`, starts in the active zone. Days may be 23 or 25 hours long across DST. */
export function localDayStartInstant(day: string, days = 0): string {
  const [y, m, d] = day.split("-").map(Number);
  return startOfLocalDay(addLocalDays({ y: y!, m: m!, d: d! }, days), activeTimeZone()).toISOString();
}

/**
 * Converts a date filter value in the active zone to a UTC instant for a half-open range.
 * A `lower` bound is the start of its day (`YYYY-MM-DD`) or minute (`YYYY-MM-DDTHH:mm`); an `upper`
 * bound is the start of the following day or minute, to be used as an exclusive `<`.
 */
export function filterBoundInstant(
  value: string,
  bound: "lower" | "upper"
): string {
  const upper = bound === "upper";
  if (!value.includes("T")) return localDayStartInstant(value, upper ? 1 : 0);
  return new Date(
    inputValueToInstant(value).getTime() + (upper ? 60_000 : 0)
  ).toISOString();
}

/** Formats a date filter value (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`) in the device's locale, with the time only when present. */
export function formatFilterValue(value: string): string {
  if (!value.includes("T")) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString(undefined, { timeZone: "UTC" });
  }
  return inputValueToInstant(value).toLocaleString(undefined, {
    ...DATE_TIME_FORMAT,
    timeZone: activeTimeZone()
  });
}

/** The first and last calendar day of a `YYYY-MM` month, as report date filters. */
export function monthDays(month: string) {
  const [year, index] = month.split("-").map(Number) as [number, number];
  return { dateFrom: `${month}-01`, dateTo: `${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}` };
}
