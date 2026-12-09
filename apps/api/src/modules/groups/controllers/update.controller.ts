import type { Request, Response } from "express";
import { notFound } from "../../../utils/httpError.js";
import { serialize } from "../../../utils/serialize.js";
import { archiveGroup, restoreGroup, updateGroup, updateGroupMemberRole } from "../services/update.service.js";

/** Updates a group's name/description. */
export async function putGroup(req: Request, res: Response) {
  const groupId = req.params.id;
  if (!groupId) throw notFound("Group");

  const group = await updateGroup(req.user!.id, groupId, req.body);
  res.json({ group: serialize(group) });
}

/** Archives a group. */
export async function postGroupArchive(req: Request, res: Response) {
  const groupId = req.params.id;
  if (!groupId) throw notFound("Group");

  const group = await archiveGroup(req.user!.id, groupId);
  res.json({ group: serialize(group) });
}

/** Restores an archived group. */
export async function postGroupRestore(req: Request, res: Response) {
  const groupId = req.params.id;
  if (!groupId) throw notFound("Group");

  const group = await restoreGroup(req.user!.id, groupId);
  res.json({ group: serialize(group) });
}

/** Sets a group member's role. */
export async function patchGroupMemberRole(req: Request, res: Response) {
  const { id: groupId, userId: memberUserId } = req.params;
  if (!groupId || !memberUserId) throw notFound("Group");

  const member = await updateGroupMemberRole(req.user!.id, groupId, memberUserId, req.body.role);
  res.json({ member: serialize(member) });
}
