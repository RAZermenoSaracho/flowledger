import { describe, expect, it } from "vitest";
import type { Category } from "../../../../types/categories.types";
import { parseTransactionAmount, selectableCategories } from "../transactions";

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
