import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as shared from "../../index.js";

describe("validation contract after the zod 4 move", () => {
  it("rejects an oversized constrained array with a single issue", () => {
    const result = z.array(z.string()).max(10).safeParse(Array.from({ length: 1_000_000 }, () => 1));
    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.code).toBe("too_big");
  });

  it("keeps the flatten() error shape that REST and MCP clients read", () => {
    const result = shared.loginSchema.safeParse({ email: "nope" });
    expect(result.error?.flatten()).toEqual({
      formErrors: [],
      fieldErrors: {
        email: ["Invalid email address"],
        password: ["Invalid input: expected string, received undefined"]
      }
    });
  });

  it("words default messages the zod 4 way", () => {
    expect(shared.registerSchema.safeParse({ email: "a@example.com", password: "1", name: "x" }).error?.flatten().fieldErrors.password?.[0]).toBe(
      "Too small: expected string to have >=8 characters"
    );
  });

  it("accepts Z, colon-offset and date-only values, and rejects offsets without a colon or times without seconds", () => {
    for (const ok of ["2026-12-19T10:00:00Z", "2026-12-19T10:00:00.123Z", "2026-12-19T10:00:00+02:00", "2026-12-19"]) {
      expect(shared.dateStringSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ["2026-12-19T10:00:00+0200", "2026-12-19T10:00Z", "2026-12-19T10:00:00"]) {
      expect(shared.dateStringSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("rejects integers above 2^53 in numeric pagination", () => {
    expect(shared.paginationQuerySchema.safeParse({ offset: "9007199254740991" }).success).toBe(true);
    expect(shared.paginationQuerySchema.safeParse({ offset: "1e21" }).success).toBe(false);
  });

  it("expresses every MCP tool input as JSON Schema", () => {
    const tools = Object.entries(shared).filter(
      ([name, schema]) => /Tool(Object)?Schema$/.test(name) && (schema as { shape?: unknown }).shape
    ) as [string, z.ZodObject][];
    expect(tools.length).toBeGreaterThan(40);
    for (const [name, schema] of tools) {
      expect(() => z.toJSONSchema(z.object(schema.shape), { io: "input" }), name).not.toThrow();
    }
  });

  it("accepts a holding manual price time as an ISO string, a date string or epoch milliseconds", () => {
    const parse = (manualPricedAt: unknown) =>
      shared.holdingUpsertSchema.safeParse({ kind: "stock", code: "AAPL", quantity: "1", manualPricedAt, manualUnitPrice: "1", manualPriceCurrency: "USD" });
    for (const value of ["2026-01-02T00:00:00Z", "2026-01-02", 1767312000000]) {
      const result = parse(value);
      expect(result.error?.issues ?? [], String(value)).toEqual([]);
    }
  });
});
