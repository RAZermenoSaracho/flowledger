import type { DirectSettlementInput } from "@flowledger/shared";
import type { ApproveSettlementReversalInput, BatchSettlementApprovalInput } from "@flowledger/shared";
import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import {
  approveBatchSettlements,
  approveSettlement,
  rejectSettlement,
  settleDebtDirectly,
  withdrawSettlement
} from "../services/update.service.js";
import {
  approveSettlementReversal,
  cancelSettlementReversal,
  rejectSettlementReversal
} from "../services/reversal.service.js";

/** Settles a debt directly, without a separate approval step from the counterparty. */
export async function postSettle(req: Request, res: Response) {
  const result = await settleDebtDirectly(req.user!.id, req.params.id!, req.body as DirectSettlementInput);
  res.json(serialize(result));
}

/** Approves a pending settlement request and records its transaction. */
export async function postApproveSettlement(req: Request, res: Response) {
  const result = await approveSettlement(
    req.user!.id,
    req.params.id!,
    req.body
  );
  res.json(serialize(result));
}

/** Approves multiple pending settlement requests in one call. */
export async function postBatchApproveSettlements(
  req: Request,
  res: Response
) {
  const body = req.body as BatchSettlementApprovalInput;
  const results = await approveBatchSettlements(req.user!.id, body.approvals);
  res.json({ results: serialize(results) });
}

/** Rejects a pending settlement request. */
export async function postRejectSettlement(req: Request, res: Response) {
  const rejectedRequest = await rejectSettlement(req.user!.id, req.params.id!);
  res.json({ settlementRequest: serialize(rejectedRequest) });
}

/** The sender withdraws their own pending settlement request. */
export async function postWithdrawSettlement(req: Request, res: Response) {
  const withdrawnRequest = await withdrawSettlement(req.user!.id, req.params.id!);
  res.json({ settlementRequest: serialize(withdrawnRequest) });
}

/** The counterparty approves the open reversal attempt `req.params.id`, with their own transaction consent. */
export async function postApproveSettlementReversal(req: Request, res: Response) {
  const result = await approveSettlementReversal(req.user!.id, req.params.id!, req.body as ApproveSettlementReversalInput);
  res.json(serialize(result));
}

/** The counterparty rejects the open reversal attempt `req.params.id`. */
export async function postRejectSettlementReversal(req: Request, res: Response) {
  res.json(serialize(await rejectSettlementReversal(req.user!.id, req.params.id!)));
}

/** The requester cancels their own open reversal attempt `req.params.id`. */
export async function postCancelSettlementReversal(req: Request, res: Response) {
  res.json(serialize(await cancelSettlementReversal(req.user!.id, req.params.id!)));
}
