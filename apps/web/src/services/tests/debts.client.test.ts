import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../tests/mocks/server";
import {
  approveSettlementReversal,
  cancelSettlementReversal,
  hideSettlement,
  listSettlementReversals,
  rejectSettlementReversal,
  requestSettlementReversal,
  ReversalAlreadyProcessedError,
  withdrawSettlement
} from "../debts.client";

const API = "http://localhost:4000";

describe("settlement reversal client", () => {
  it("hides through DELETE and encodes the settlement id", async () => {
    server.use(
      http.delete(`${API}/settlements/settlement%2Fid`, () =>
        HttpResponse.json({ debt: { id: "debt" } })
      )
    );
    expect(await hideSettlement("settlement/id")).toEqual({
      debt: { id: "debt" }
    });
  });

  it("withdraws through POST and encodes the settlement id", async () => {
    server.use(http.post(`${API}/settlements/settlement%2Fid/withdraw`, () => HttpResponse.json({ settlementRequest: { id: "s" } })));
    expect(await withdrawSettlement("settlement/id")).toEqual({ settlementRequest: { id: "s" } });
  });

  it("requests a reversal with required explicit consent", async () => {
    let body: unknown;
    server.use(
      http.post(`${API}/settlements/sr/reversal`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ reversal: { id: "rev" } }, { status: 201 });
      })
    );
    expect(
      await requestSettlementReversal("sr", { removeMyTransaction: false })
    ).toEqual({ reversal: { id: "rev" } });
    expect(body).toEqual({ removeMyTransaction: false });
  });

  it("approves with own version consent and returns the outcome", async () => {
    let body: unknown;
    server.use(
      http.post(
        `${API}/settlement-reversals/rev/approve`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ reversal: {}, debt: {}, message: "Kept" });
        }
      )
    );
    const consent = {
      removeMyTransaction: true,
      ownTransactionUpdatedAt: "2026-01-01T12:00:00Z"
    };
    expect((await approveSettlementReversal("rev", consent)).message).toBe(
      "Kept"
    );
    expect(body).toEqual(consent);
  });

  it("rejects and cancels through their own endpoints", async () => {
    server.use(
      http.post(`${API}/settlement-reversals/rev/reject`, () =>
        HttpResponse.json({ reversal: { status: "rejected" } })
      ),
      http.post(`${API}/settlement-reversals/rev/cancel`, () =>
        HttpResponse.json({ reversal: { status: "cancelled" } })
      )
    );
    expect((await rejectSettlementReversal("rev")).reversal.status).toBe(
      "rejected"
    );
    expect((await cancelSettlementReversal("rev")).reversal.status).toBe(
      "cancelled"
    );
  });

  it("forwards list status and page", async () => {
    let search = "";
    server.use(
      http.get(`${API}/settlement-reversals`, ({ request }) => {
        search = new URL(request.url).search;
        return HttpResponse.json({
          reversals: [],
          total: 0,
          page: 2,
          pageSize: 20
        });
      })
    );
    expect(
      (await listSettlementReversals({ status: "voided", page: 2 })).page
    ).toBe(2);
    expect(new URLSearchParams(search).get("status")).toBe("voided");
    expect(new URLSearchParams(search).get("page")).toBe("2");
  });

  it("preserves non-conflict server errors", async () => {
    server.use(
      http.post(`${API}/settlement-reversals/rev/approve`, () =>
        HttpResponse.json({ message: "Boom" }, { status: 500 })
      )
    );
    await expect(
      approveSettlementReversal("rev", { removeMyTransaction: false })
    ).rejects.toThrow("Boom");
  });

  it.each(["approve", "reject", "cancel"] as const)("maps a 409 on %s to the already-processed error", async (action) => {
    server.use(
      http.post(`${API}/settlement-reversals/rev/${action}`, () =>
        HttpResponse.json({ message: "Already resolved" }, { status: 409 })
      )
    );
    const call =
      action === "approve"
        ? approveSettlementReversal("rev", { removeMyTransaction: false })
        : action === "reject"
          ? rejectSettlementReversal("rev")
          : cancelSettlementReversal("rev");
    await expect(call).rejects.toBeInstanceOf(ReversalAlreadyProcessedError);
  });
});
