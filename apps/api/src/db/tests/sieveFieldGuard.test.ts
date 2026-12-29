import { describe, expect, it } from "vitest";
import {
  assertAllowedQueryFields,
  queryFieldPaths
} from "../sieveFieldGuard.js";

describe("queryFieldPaths", () => {
  it("finds fields in nested conditions, sorts and groupings, but not in values", () => {
    const query = {
      where: {
        and: [
          { field: "name", op: "=", value: { field: "not-a-path" } },
          { or: [{ field: "category.name", op: "=", value: "x" }] }
        ]
      },
      sort: [{ field: "date", direction: "desc" }],
      groupBy: { fields: ["type"] }
    };

    expect(queryFieldPaths(query)).toEqual(["name", "category.name", "date", "type"]);
  });
});

describe("assertAllowedQueryFields", () => {
  const allowed = new Set(["title", "status"]);

  it("passes listed fields and rejects anything else", () => {
    expect(() => assertAllowedQueryFields({ field: "title" }, allowed)).not.toThrow();
    expect(() => assertAllowedQueryFields({ field: "transaction.notes" }, allowed)).toThrowError(
      expect.objectContaining({ statusCode: 400 })
    );
  });

  it("rejects a field that is not text", () => {
    expect(() => assertAllowedQueryFields({ field: ["title"] }, allowed)).toThrowError(
      expect.objectContaining({ statusCode: 400 })
    );
  });
});
