import { describe, expect, it } from "vitest";
import { collectSettlementIds, withReversals } from "../reversalAttach.js";

const row = (id: string) => ({ id, debtorUserId: "d", creditorUserId: "c", sharedExpenseParticipantId: "p" });

describe("reversalAttach", () => {
  it("collects settlement ids anywhere in the payload", () => {
    const payload = { a: [{ settlementRequests: [row("s1")] }], b: { nested: row("s2") }, other: { id: "x" } };
    expect([...collectSettlementIds(payload)].sort()).toEqual(["s1", "s2"]);
  });

  it("adds reversals to every settlement row, defaulting to an empty list", () => {
    const map = new Map<string, unknown[]>([["s1", [{ id: "r1" }]]]);
    const result = withReversals({ rows: [row("s1"), row("s2")] }, map);
    expect(result.rows.map((r) => (r as unknown as { reversals: unknown[] }).reversals)).toEqual([[{ id: "r1" }], []]);
  });
});
