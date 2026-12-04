import { HttpError } from "../../../utils/httpError.js";
import type { SettlementPlanSide } from "../types/debts.types.js";

/** 400 raised by settlement approval planning, tagged with the party it concerns so the preview can list it as a blocker. */
export class SettlementPlanError extends HttpError {
  constructor(
    public side: SettlementPlanSide,
    message: string,
    details?: unknown
  ) {
    super(400, message, details);
  }
}
