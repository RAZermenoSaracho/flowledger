import { describe, expect, it } from "vitest";
import type { Category } from "../../../../types/categories.types";
import type { Group } from "../../../../types/groups.types";
import { parseTransactionAmount, selectableCategories, selectableGroups } from "../transactions";

describe("parseTransactionAmount", () => {
  it("returns a finite number unchanged", () => {
    expect(parseTransactionAmount(42.5)).toBe(42.5);
  });

  it("returns 0 for a non-finite number", () => {
    expect(parseTransactionAmount(Infinity)).toBe(0);
    expect(parseTransactionAmount(NaN)).toBe(0);
  });

  it("parses a numeric string, trimming whitespace", () => {
    expect(parseTransactionAmount(" 42.5 ")).toBe(42.5);
  });

  it("returns 0 for a non-numeric string", () => {
    expect(parseTransactionAmount("not a number")).toBe(0);
    expect(parseTransactionAmount("")).toBe(0);
  });

  it("returns 0 for null/undefined/other types", () => {
    expect(parseTransactionAmount(null)).toBe(0);
    expect(parseTransactionAmount(undefined)).toBe(0);
    expect(parseTransactionAmount({})).toBe(0);
  });
});

describe("selectableCategories", () => {
  const cat = (id: string, isArchived = false) => ({ id, name: id, type: "expense", isArchived }) as Category;

  it("drops archived categories that are not selected", () => {
    expect(selectableCategories([cat("a"), cat("b", true)], "").map((c) => c.id)).toEqual(["a"]);
  });

  it("keeps the selected category even when archived", () => {
    expect(selectableCategories([cat("a"), cat("b", true)], "b").map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("adds the transaction's own category when the option list omits it", () => {
    expect(selectableCategories([cat("a")], "b", cat("b", true)).map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("ignores a current category that is not the selected one", () => {
    expect(selectableCategories([cat("a")], "a", cat("b", true)).map((c) => c.id)).toEqual(["a"]);
  });
});

describe("selectableGroups", () => {
  const grp = (id: string, isArchived = false) => ({ id, name: id, isArchived }) as Group;

  it("offers only active groups on a new transaction", () => {
    expect(selectableGroups([grp("a"), grp("b", true)], "").map((g) => g.id)).toEqual(["a"]);
  });

  it("keeps the transaction's own archived group selected even when the list omits it", () => {
    expect(selectableGroups([grp("a")], "b", grp("b", true)).map((g) => g.id)).toEqual(["a", "b"]);
    expect(selectableGroups([grp("a"), grp("b", true)], "b").map((g) => g.id)).toEqual(["a", "b"]);
  });

  it("stops offering the archived group once another is selected", () => {
    expect(selectableGroups([grp("a"), grp("b", true)], "a", grp("b", true)).map((g) => g.id)).toEqual(["a"]);
  });
});
