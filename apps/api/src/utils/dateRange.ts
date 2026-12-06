import { resolveDateBound } from "@flowledger/shared";

/** Resolves a `dateFrom` filter to its inclusive UTC lower bound: a bare `YYYY-MM-DD` is the start of that local day in `timeZone`; a datetime is used as given. */
export function inclusiveDateRangeStart(dateFrom: string, timeZone = "UTC"): Date {
  return resolveDateBound(dateFrom, "from", timeZone);
}

/**
 * Resolves a `dateTo` filter to its exclusive UTC upper bound: a bare `YYYY-MM-DD` covers that whole local day in
 * `timeZone`, so it becomes the start of the next one; a datetime is used as given.
 */
export function exclusiveDateRangeEnd(dateTo: string, timeZone = "UTC"): Date {
  return resolveDateBound(dateTo, "to", timeZone);
}
