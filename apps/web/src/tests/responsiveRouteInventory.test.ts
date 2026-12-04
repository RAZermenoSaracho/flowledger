import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { routeInventory } from "../../responsive/routeInventory";
import { routes } from "../constants/routes";

const mainSource = readFileSync(path.resolve(__dirname, "../main.tsx"), "utf8");

/** Collects every router path declared in `main.tsx`, resolving `routes.<key>` constants and the index route. */
function declaredRoutePaths(): string[] {
  const paths = new Set<string>();
  for (const match of mainSource.matchAll(/<Route\s+path=(?:"([^"]+)"|\{routes\.(\w+)\})/g)) {
    const [, literal, key] = match;
    const value = literal ?? (routes as Record<string, unknown>)[key ?? ""];
    if (typeof value !== "string") throw new Error(`Cannot resolve router path ${match[0]}`);
    paths.add(value.split("?")[0] ?? value);
  }
  if (/<Route\s+index\b/.test(mainSource)) paths.add("/");
  return [...paths];
}

const toRegExp = (pattern: string) =>
  pattern === "*" ? /.*/ : new RegExp(`^${pattern.replace(/:[^/]+/g, "[^/?]+")}$`);

describe("responsive route inventory", () => {
  it("covers every route declared in the router", () => {
    const inventoried = new Set(routeInventory.map((entry) => entry.pattern));
    const missing = declaredRoutePaths().filter((declared) => !inventoried.has(declared));
    expect(missing, "add these router paths to apps/web/responsive/routeInventory.ts").toEqual([]);
  });

  it("lists no route the router does not declare", () => {
    const declared = new Set(declaredRoutePaths());
    const stale = routeInventory.filter((entry) => !declared.has(entry.pattern)).map((entry) => entry.pattern);
    expect(stale).toEqual([]);
  });

  it("audits at least one URL per route, each matching its pattern", () => {
    for (const entry of routeInventory) {
      expect(entry.urls.length, entry.pattern).toBeGreaterThan(0);
      for (const { url } of entry.urls) {
        const pathname = (url.split("?")[0] ?? "").replace(/%3A/gi, ":");
        expect(pathname, `${url} vs ${entry.pattern}`).toMatch(toRegExp(entry.pattern));
      }
    }
  });
});
