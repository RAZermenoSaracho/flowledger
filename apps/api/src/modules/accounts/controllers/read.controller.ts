import type { AccountBreakdownQuery } from "@flowledger/shared";
import { getAccountBreakdown } from "../services/breakdown.service.js";
import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import { listAccounts } from "../services/read.service.js";

/** Lists the authenticated user's accounts per a DSQL query. */
export async function getAccounts(req: Request, res: Response) {
  const accounts = await listAccounts(req.user!.id, req.query.query as string | undefined);
  res.json({ accounts: serialize(accounts) });
}

/** Returns how one account's balance is reached, for the authenticated user. */
export async function getAccountBreakdownHandler(req: Request, res: Response) {
  res.json(await getAccountBreakdown(req.user!.id, req.params.id!, (req.query as AccountBreakdownQuery).limit));
}
