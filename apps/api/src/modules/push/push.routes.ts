import { pushSubscribeSchema, pushUnsubscribeSchema } from "@flowledger/shared";
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { getConfig, subscribe, unsubscribe } from "./controllers/push.controller.js";

/** Express router mounted at `/push`. */
export const pushRouter = Router();

pushRouter.get("/config", asyncHandler(getConfig));
pushRouter.post("/subscriptions", validate(pushSubscribeSchema), asyncHandler(subscribe));
pushRouter.delete("/subscriptions", validate(pushUnsubscribeSchema), asyncHandler(unsubscribe));
