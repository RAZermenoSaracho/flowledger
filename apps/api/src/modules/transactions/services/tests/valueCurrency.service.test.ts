import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { getDisplayRate } from "../../../currencies/services/read.service.js";
import { valueCondition } from "../valueCurrency.service.js";

vi.mock("../../../currencies/services/read.service.js", () => ({ getDisplayRate: vi.fn() }));

describe("valueCondition", () => {
  it("passes a presence check through", async () => {
    const node = { field: "amountInPreferredCurrency", op: "isNull" };

    expect(await valueCondition("u1", node)).toBe(node);
  });

  it("matches nothing when no held currency has a rate", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    (prismaMock.transaction.groupBy as unknown as { mockResolvedValue: (rows: unknown) => void }).mockResolvedValue([{ valueCurrency: "GBP", executionCurrency: "USD" }] as never);
    vi.mocked(getDisplayRate).mockResolvedValue(null);

    expect(await valueCondition("u1", { field: "amountInPreferredCurrency", op: ">", value: 1 })).toEqual({
      field: "id",
      op: "in",
      value: []
    });
  });
});
