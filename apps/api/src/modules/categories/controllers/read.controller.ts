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

/** Returns the authenticated user's category budgets with this month's progress. */
export async function getCategoryBudgets(req: Request, res: Response) {
  res.json(serialize(await listCategoryBudgets(req.user!.id, req.query.timeZone as string | undefined)));
}
