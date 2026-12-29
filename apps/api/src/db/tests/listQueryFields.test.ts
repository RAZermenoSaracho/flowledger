import { readFileSync } from "node:fs";
import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../tests/helpers/prismaMock.js";
import { unlistedPaths } from "../../tests/helpers/unlistedPaths.js";
import { createSieve } from "../sieve.js";

const lists = Object.keys(LIST_QUERY_FIELDS) as (keyof typeof LIST_QUERY_FIELDS)[];
const refused = expect.objectContaining({ statusCode: 400 });

describe.each(lists)("%s list fields", (list) => {
  const sieve = createSieve(prismaMock.account, { fields: LIST_QUERY_FIELDS[list] });

  it("refuses every unlisted relation path, wherever it is named", async () => {
    const paths = unlistedPaths(list);
    expect(paths.length).toBeGreaterThan(0);
    for (const field of paths) {
      const condition = { field, op: "=", value: "x" };
      for (const query of [
        { where: condition },
        { where: { and: [{ or: [{ not: condition }] }] } },
        { sort: [{ field, direction: "asc" }] },
        { groupBy: { fields: [field] } },
        { aggregations: [{ fn: "count", field, alias: "n" }] }
      ]) {
        await expect(sieve.query(query), field).rejects.toEqual(refused);
      }
    }
    expect(prismaMock.account.findMany).not.toHaveBeenCalled();
  });

  it("matches a listed field exactly", async () => {
    for (const field of ["ID", "id ", "id.equals", "AND", "NOT"]) {
      await expect(sieve.query({ where: { field, op: "=", value: "x" } }), field).rejects.toEqual(refused);
    }
  });
});

describe("list query keys", () => {
  const sieve = createSieve(prismaMock.account, { fields: ["id"] });

  it.each(["include", "select", "distinct", "search", "computed"])("refuses %s", async (key) => {
    await expect(sieve.query({ [key]: {} })).rejects.toEqual(refused);
  });
});

describe("docs/api accepted fields", () => {
  it("lists every field the API accepts", () => {
    const docs = readFileSync(new URL("../../../../../docs/api/README.md", import.meta.url), "utf8");
    const rows = docs.split("### Accepted fields")[1]!.split("\n## ")[0]!.split("\n").filter((line) => line.startsWith("| "));
    const documented = rows.slice(1).map((row) => [...row.split("; in `where` only")[0]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
    // `providerAccounts` is what the documented `source` field expands to.
    const accepted = lists.map((list) => LIST_QUERY_FIELDS[list].filter((field) => field !== "providerAccounts"));
    expect(documented).toEqual(accepted);
  });
});
