import { badRequest } from "../utils/httpError.js";

/** Collects every `field`/`fields` path in a DSQL query, skipping filter values, which are data. */
export function queryFieldPaths(query: unknown): string[] {
  if (Array.isArray(query)) return query.flatMap(queryFieldPaths);
  if (typeof query !== "object" || query === null) return [];

  return Object.entries(query).flatMap(([key, value]) => {
    if (key === "value") return [];
    if (key === "field") return [typeof value === "string" ? value : JSON.stringify(value)];
    if (key === "fields" && Array.isArray(value)) {
      return value.filter((field): field is string => typeof field === "string");
    }
    return queryFieldPaths(value);
  });
}

/**
 * Rejects a query naming any field path outside `allowed`, matched exactly.
 * @throws 400 for a field that isn't listed.
 */
export function assertAllowedQueryFields(query: unknown, allowed: ReadonlySet<string>) {
  for (const path of queryFieldPaths(query)) {
    if (!allowed.has(path)) throw badRequest(`Field ${path} can't be queried`);
  }
}
