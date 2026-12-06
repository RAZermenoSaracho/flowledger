/** A calendar date with no time or zone: `m` is 1-12, `d` is 1-31. */
export type ZonedLocalDate = { y: number; m: number; d: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric"
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Wall-clock fields of `instant` as seen in `timeZone`. */
export function zoneFields(instant: Date, timeZone: string) {
  const fields: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") fields[part.type] = Number(part.value);
  }
  return fields as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** The zone's offset from UTC in milliseconds at `instant` (positive east of UTC). */
export function zoneOffsetMs(instant: Date, timeZone: string) {
  const f = zoneFields(instant, timeZone);
  const wall = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
  return wall - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The calendar date of `instant` as seen in `timeZone`. */
export function localDateOf(instant: Date, timeZone: string): ZonedLocalDate {
  const f = zoneFields(instant, timeZone);
  return { y: f.year, m: f.month, d: f.day };
}

/**
 * The UTC instant of wall-clock `y-m-d hh:mm` in `timeZone`. A nonexistent time (DST gap) resolves forward by the gap
 * length (02:30 becomes 03:30); a repeated time (overlap) resolves to the earlier instant.
 */
export function zonedLocalToUtc(
  local: ZonedLocalDate & { hh?: number; mm?: number },
  timeZone: string
): Date {
  const wall = Date.UTC(local.y, local.m - 1, local.d, local.hh ?? 0, local.mm ?? 0);
  const before = zoneOffsetMs(new Date(wall - 86_400_000), timeZone);
  const after = zoneOffsetMs(new Date(wall + 86_400_000), timeZone);
  const valid = [...new Set([before, after])]
    .map((offset) => wall - offset)
    .filter((instant) => zoneOffsetMs(new Date(instant), timeZone) === wall - instant)
    .sort((a, b) => a - b);
  return new Date(valid[0] ?? wall - before);
}

/** The instant at which `date` starts (local 00:00) in `timeZone`; a day whose midnight is skipped starts at the gap's end. */
export function startOfLocalDay(date: ZonedLocalDate, timeZone: string): Date {
  return zonedLocalToUtc(date, timeZone);
}

/** `date` shifted by `days` (may be negative) calendar days. */
export function addLocalDays(date: ZonedLocalDate, days: number): ZonedLocalDate {
  const shifted = new Date(Date.UTC(date.y, date.m - 1, date.d + days));
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: shifted.getUTCDate() };
}

const BARE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a bare `YYYY-MM-DD` date rather than a datetime. */
export function isBareDate(value: string) {
  return BARE_DATE.test(value);
}

function parseBare(value: string): ZonedLocalDate {
  const [, y, m, d] = BARE_DATE.exec(value)!;
  return { y: Number(y), m: Number(m), d: Number(d) };
}

/**
 * The UTC instant a transaction `date` input denotes: a datetime is read as given, a bare `YYYY-MM-DD` becomes
 * 12:00 local on that date in `timeZone`.
 */
export function resolveDateInput(value: string, timeZone: string): Date {
  if (!isBareDate(value)) return new Date(value);
  return zonedLocalToUtc({ ...parseBare(value), hh: 12, mm: 0 }, timeZone);
}

/**
 * The half-open UTC bound a date filter denotes. A datetime is used as given. A bare date is a local day in
 * `timeZone`: `"from"` is that day's start and `"to"` is the next day's start (an exclusive upper bound).
 */
export function resolveDateBound(value: string, bound: "from" | "to", timeZone: string): Date {
  if (!isBareDate(value)) return new Date(value);
  const day = parseBare(value);
  return startOfLocalDay(bound === "from" ? day : addLocalDays(day, 1), timeZone);
}
