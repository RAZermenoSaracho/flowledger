import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/read.service.js", () => ({
  listDebts: vi.fn(),
  getSettlementApprovalPreview: vi.fn()
}));
vi.mock("../../services/reversal.service.js", () => ({
  listSettlementReversals: vi.fn()
}));

const { listSettlementReversals } = await import("../../services/reversal.service.js");
const { getSettlementApprovalPreview, listDebts } = await import("../../services/read.service.js");
const { getApprovalPreview, getDebts, getSettlementReversals } = await import("../read.controller.js");

describe("getDebts", () => {
  it("returns the caller's debts", async () => {
    vi.mocked(listDebts).mockResolvedValue({ iOwe: [], owedToMe: [] } as never);
    const res = mockResponse();

    await getDebts(mockRequest(), res);

    expect(listDebts).toHaveBeenCalledWith("user-1");
    expect(res.json).toHaveBeenCalledWith({ iOwe: [], owedToMe: [] });
  });
});

describe("getApprovalPreview", () => {
  it("previews for the caller using the id param and query choices", async () => {
    vi.mocked(getSettlementApprovalPreview).mockResolvedValue({ blockers: [] } as never);
    const res = mockResponse();

    await getApprovalPreview(mockRequest({ params: { id: "sr-1" }, query: { accountId: "a" } }), res);

    expect(getSettlementApprovalPreview).toHaveBeenCalledWith("user-1", "sr-1", { accountId: "a" });
    expect(res.json).toHaveBeenCalledWith({ preview: { blockers: [] } });
  });
});

describe("getSettlementReversals", () => {
  it("lists the caller's attempts with the validated query", async () => {
    vi.mocked(listSettlementReversals).mockResolvedValue({ reversals: [] } as never);
    const res = mockResponse();
    await getSettlementReversals(mockRequest({ query: { status: "requested", page: "1" } }), res);
    expect(listSettlementReversals).toHaveBeenCalledWith("user-1", { status: "requested", page: "1" });
    expect(res.json).toHaveBeenCalledWith({ reversals: [] });
  });
});
