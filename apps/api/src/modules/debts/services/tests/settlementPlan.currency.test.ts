import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { UnpublishedPriceError } from "../../../currencies/utils/priceOutageError.js";

const resolveTransactionCurrencyFields = vi.fn();
vi.mock("../../../transactions/utils/transactionCurrency.js", () => ({ resolveTransactionCurrencyFields }));

const { resolveSettlementCurrencyFields } = await import("../settlementPlan.service.js");

describe("resolveSettlementCurrencyFields", () => {
  it("points to settling directly when the debt's coin has no price", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "USD" } as never);
    resolveTransactionCurrencyFields.mockRejectedValue(new UnpublishedPriceError("XMR"));

    await expect(
      resolveSettlementCurrencyFields(prismaMock, {
        debtorUserId: "d",
        creditorUserId: "c",
        amount: new Prisma.Decimal(1),
        sharedExpenseParticipant: { currency: "XMR" }
      })
    ).rejects.toMatchObject({
      statusCode: 502,
      message:
        'Exchange rate is unavailable for XMR: no current price is published for it. Use "Settle directly" instead, which records no transactions.'
    });
  });
});
