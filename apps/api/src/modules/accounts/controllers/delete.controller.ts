import type { Request, Response } from "express";
import type { AccountDeleteQuery } from "@flowledger/shared";
import { deleteAccount } from "../services/delete.service.js";

/** Deletes an account owned by the authenticated user; `?confirm=true` (validated upstream) is required when transactions or holdings reference it. */
export async function deleteAccountHandler(req: Request, res: Response) {
  const { confirm } = req.query as unknown as AccountDeleteQuery;
  await deleteAccount(req.user!.id, req.params.id!, confirm);
  res.status(204).send();
}
