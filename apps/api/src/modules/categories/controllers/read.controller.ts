import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import { listCategoryBudgets } from "../services/budget.read.service.js";
import { listCategories } from "../services/read.service.js";

/** Lists categories visible to the authenticated user for the given scope, per a DSQL query. */
export async function getCategories(req: Request, res: Response) {
  const { groupId, scope } = req.query as { groupId?: string; scope?: "all" };
  const categories = await listCategories(
    req.user!.id,
    { groupId, scope },
    req.query.query as string | undefined
  );
  res.json({ categories });
}

/** Returns this month's budget progress: the authenticated user's own, or a group's with `groupId`. */
export async function getCategoryBudgets(req: Request, res: Response) {
  const { timeZone, groupId } = req.query as { timeZone?: string; groupId?: string };
  res.json(serialize(await listCategoryBudgets(req.user!.id, timeZone, groupId)));
}
