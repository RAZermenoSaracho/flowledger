import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import type { SettlementApprovalPreviewQuery, SettlementReversalsQuery } from "@flowledger/shared";
import { getSettlementApprovalPreview, listDebts } from "../services/read.service.js";
import { listSettlementReversals } from "../services/reversal.service.js";

/** Returns the caller's debts (owed-to-me and i-owe), balances, and settlement requests. */
export async function getDebts(req: Request, res: Response) {
  const result = await listDebts(req.user!.id);
  res.json(serialize(result));
}

/** Returns the creditor's read-only preview of the transactions approving a pending settlement request would create. */
export async function getApprovalPreview(req: Request, res: Response) {
  const preview = await getSettlementApprovalPreview(
    req.user!.id,
    req.params.id!,
    req.query as SettlementApprovalPreviewQuery
  );
  res.json({ preview: serialize(preview) });
}

/** Lists the caller's settlement reversal attempts (as requester or counterparty), newest first. */
export async function getSettlementReversals(req: Request, res: Response) {
  res.json(serialize(await listSettlementReversals(req.user!.id, req.query as unknown as SettlementReversalsQuery)));
}
