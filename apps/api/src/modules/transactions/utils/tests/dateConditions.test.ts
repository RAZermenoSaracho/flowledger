import { describe, expect, it } from "vitest";
import { localizeBareDateCondition } from "../dateConditions.js";

const MX = "America/Mexico_City";

describe("localizeBareDateCondition", () => {
  it.each([
    [">=", { field: "date", op: ">=", value: "2026-11-05T06:00:00.000Z" }],
    [">", { field: "date", op: ">=", value: "2026-11-06T06:00:00.000Z" }],
    ["<", { field: "date", op: "<", value: "2026-11-05T06:00:00.000Z" }],
    ["<=", { field: "date", op: "<", value: "2026-11-06T06:00:00.000Z" }]
  ])("turns a bare date %s into an instant bound of the local day", (op, expected) => {
    expect(localizeBareDateCondition({ field: "date", op, value: "2026-11-05" }, MX)).toEqual(expected);
  });

  it("turns = into the whole local day and != into its complement", () => {
    expect(localizeBareDateCondition({ field: "date", op: "=", value: "2026-11-05" }, MX)).toEqual({
      and: [
        { field: "date", op: ">=", value: "2026-11-05T06:00:00.000Z" },
        { field: "date", op: "<", value: "2026-11-06T06:00:00.000Z" }
      ]
    });
    expect(localizeBareDateCondition({ field: "date", op: "!=", value: "2026-11-05" }, "UTC")).toEqual({
      or: [
        { field: "date", op: "<", value: "2026-11-05T00:00:00.000Z" },
        { field: "date", op: ">=", value: "2026-11-06T00:00:00.000Z" }
      ]
    });
  });

  it("localizes bare dates inside between, in and notIn lists", () => {
    const day = (op: string, value: string) => ({ field: "date", op, value });
    expect(localizeBareDateCondition({ field: "date", op: "between", value: ["2026-11-05", "2026-11-06"] }, MX)).toEqual({
      and: [day(">=", "2026-11-05T06:00:00.000Z"), day("<", "2026-11-07T06:00:00.000Z")]
    });
    expect(localizeBareDateCondition({ field: "date", op: "in", value: ["2026-11-05"] }, "UTC")).toEqual({
      or: [{ and: [day(">=", "2026-11-05T00:00:00.000Z"), day("<", "2026-11-06T00:00:00.000Z")] }]
    });
    expect(localizeBareDateCondition({ field: "date", op: "notIn", value: ["2026-11-05"] }, "UTC")).toEqual({
      and: [{ or: [day("<", "2026-11-05T00:00:00.000Z"), day(">=", "2026-11-06T00:00:00.000Z")] }]
    });
  });

  it("leaves datetimes, other fields and other operators untouched", () => {
    const datetime = { field: "date", op: "<=", value: "2026-11-05T06:00:00.000Z" };
    const other = { field: "createdAt", op: ">=", value: "2026-11-05" };
    const isNull = { field: "date", op: "isNull" };
    expect(localizeBareDateCondition(datetime, MX)).toBe(datetime);
    expect(localizeBareDateCondition(other, MX)).toBe(other);
    expect(localizeBareDateCondition(isNull, MX)).toBe(isNull);
  });
});
