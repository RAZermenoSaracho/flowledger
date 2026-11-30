import type { Request, Response } from "express";
import { upsertPushSubscription } from "../services/create.service.js";
import { deletePushSubscription } from "../services/delete.service.js";
import { getPushConfig } from "../services/read.service.js";

/** Returns whether push is enabled and the VAPID public key. */
export async function getConfig(_req: Request, res: Response) {
  res.json(getPushConfig());
}

/** Stores the caller's device subscription (body validated by `pushSubscribeSchema`). */
export async function subscribe(req: Request, res: Response) {
  await upsertPushSubscription(req.user!.id, req.body);
  res.status(201).json({ ok: true });
}

/** Removes the caller's device subscription for the given endpoint. */
export async function unsubscribe(req: Request, res: Response) {
  await deletePushSubscription(req.user!.id, req.body.endpoint);
  res.status(204).send();
}
