import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import { hideSettlement } from "../services/hide.service.js";

/** `DELETE /settlements/:id`: hides the settlement `req.params.id` from the caller's own history (the name predates hide semantics) and returns the debt as the caller sees it. */
export async function deleteSettlementController(req: Request, res: Response) {
  const result = await hideSettlement(req.user!.id, req.params.id!);
  res.json(serialize(result));
}
