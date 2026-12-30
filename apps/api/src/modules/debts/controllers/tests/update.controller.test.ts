import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/update.service.js", () => ({
  approveBatchSettlements: vi.fn(),
  approveSettlement: vi.fn(),
  rejectSettlement: vi.fn(),
  withdrawSettlement: vi.fn(),
  settleDebtDirectly: vi.fn()
}));
vi.mock("../../services/reversal.service.js", () => ({
  approveSettlementReversal: vi.fn(),
  cancelSettlementReversal: vi.fn(),
  rejectSettlementReversal: vi.fn()
}));

const { approveSettlementReversal, cancelSettlementReversal, rejectSettlementReversal } = await import("../../services/reversal.service.js");
const {
  approveBatchSettlements,
  approveSettlement,
  rejectSettlement,
  withdrawSettlement,
  settleDebtDirectly
} = await import("../../services/update.service.js");
const {
  postApproveSettlement,
  postApproveSettlementReversal,
  postBatchApproveSettlements,
  postCancelSettlementReversal,
  postRejectSettlement,
  postRejectSettlementReversal,
  postSettle,
  postWithdrawSettlement
} = await import("../update.controller.js");

describe("postSettle", () => {
  it("settles the debt directly", async () => {
    vi.mocked(settleDebtDirectly).mockResolvedValue({ debt: {} } as never);
    const res = mockResponse();

    await postSettle(mockRequest({ params: { id: "debt-1" } }), res);

    expect(settleDebtDirectly).toHaveBeenCalledWith("user-1", "debt-1", {});
  });
});

describe("postApproveSettlement", () => {
  it("approves the settlement request", async () => {
    vi.mocked(approveSettlement).mockResolvedValue({ debt: {} } as never);
    const res = mockResponse();

    await postApproveSettlement(
      mockRequest({ params: { id: "sr-1" }, body: { accountId: "a", categoryId: "c" } }),
      res
    );

    expect(approveSettlement).toHaveBeenCalledWith("user-1", "sr-1", {
      accountId: "a",
      categoryId: "c"
    });
  });
});

describe("postBatchApproveSettlements", () => {
  it("approves multiple settlement requests", async () => {
    vi.mocked(approveBatchSettlements).mockResolvedValue([{ debt: {} }] as never);
    const res = mockResponse();

    await postBatchApproveSettlements(
      mockRequest({ body: { approvals: [{ settlementRequestId: "sr-1" }] } }),
      res
    );

    expect(approveBatchSettlements).toHaveBeenCalledWith("user-1", [
      { settlementRequestId: "sr-1" }
    ]);
  });
});

describe("postRejectSettlement", () => {
  it("rejects the settlement request", async () => {
    vi.mocked(rejectSettlement).mockResolvedValue({ id: "sr-1" } as never);
    const res = mockResponse();

    await postRejectSettlement(mockRequest({ params: { id: "sr-1" } }), res);

    expect(rejectSettlement).toHaveBeenCalledWith("user-1", "sr-1");
  });
});

describe("postWithdrawSettlement", () => {
  it("withdraws the settlement request as the caller", async () => {
    vi.mocked(withdrawSettlement).mockResolvedValue({ id: "sr-1" } as never);
    const res = mockResponse();

    await postWithdrawSettlement(mockRequest({ params: { id: "sr-1" } }), res);

    expect(withdrawSettlement).toHaveBeenCalledWith("user-1", "sr-1");
    expect(res.json).toHaveBeenCalledWith({ settlementRequest: { id: "sr-1" } });
  });
});

describe("settlement reversal decisions", () => {
  it("approve passes the caller, the attempt id and the consent body", async () => {
    vi.mocked(approveSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    const res = mockResponse();
    await postApproveSettlementReversal(mockRequest({ params: { id: "r1" }, body: { removeMyTransaction: false } }), res);
    expect(approveSettlementReversal).toHaveBeenCalledWith("user-1", "r1", { removeMyTransaction: false });
    expect(res.json).toHaveBeenCalledWith({ reversal: { id: "r1" } });
  });

  it("reject and cancel pass the caller and the attempt id", async () => {
    vi.mocked(rejectSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    vi.mocked(cancelSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    await postRejectSettlementReversal(mockRequest({ params: { id: "r1" } }), mockResponse());
    await postCancelSettlementReversal(mockRequest({ params: { id: "r1" } }), mockResponse());
    expect(rejectSettlementReversal).toHaveBeenCalledWith("user-1", "r1");
    expect(cancelSettlementReversal).toHaveBeenCalledWith("user-1", "r1");
  });
});
