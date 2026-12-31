import type { ShareConsequence } from "@flowledger/shared";
import { ApiError } from "../services/api.client";

/** What a 409 `confirmation_required` asks the user to approve: resend with `confirm` to apply exactly these. */
export type Confirmation = { consequences: ShareConsequence[]; confirm: string };

/** The confirmation a failed request asks for, or `null` when it failed for another reason. */
export function confirmationOf(error: unknown): Confirmation | null {
  const body = error instanceof ApiError ? (error.body as ({ code?: string } & Confirmation) | undefined) : undefined;
  return body?.code === "confirmation_required" ? { consequences: body.consequences, confirm: body.confirm } : null;
}
