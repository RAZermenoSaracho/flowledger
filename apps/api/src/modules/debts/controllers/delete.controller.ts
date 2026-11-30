import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import { deleteSettlement } from "../services/delete.service.js";

/** Deletes the applied settlement `req.params.id`, if the caller is its creditor, and returns the restored debt. */
export async function deleteSettlementController(req: Request, res: Response) {
  const result = await deleteSettlement(req.user!.id, req.params.id!);
  res.json(serialize(result));
}
