import { refineCreditCardAccount, updateAccountSchema } from "@flowledger/shared";
import { amountPrecisionError } from "../../../utils/currency";
import type { FormErrors } from "../../../types/common.types";
import type { AccountDraft } from "../types/accounts.types";
import { creditCardFields } from "./creditCardDraft";
import { isHoldingType, validateHoldingRows } from "./holdingsDraft";

/**
 * Validates the account draft with the shared update schema plus the card rules, returning the first message per field.
 * `stored` is the saved account: its untouched target is not checked against a new currency, which removes it.
 */
export function validateAccountDraft(
  values: AccountDraft,
  stored?: { currency: string; goalAmount?: string | null } | null
): FormErrors {
  const { name, type, identifier, currency } = values;
  const hidesBalance = isHoldingType(type);
  const result = updateAccountSchema.superRefine(refineCreditCardAccount).safeParse({
    name,
    type,
    identifier,
    currency,
    initialBalance:
      hidesBalance || values.initialBalance.trim() === ""
        ? undefined
        : values.initialBalance,
    ...(values.type === "credit_card"
      ? creditCardFields(values)
      : { goalAmount: values.goalAmount.trim() || null, goalDate: values.goalDate || null })
  });
  const errors: FormErrors = {};
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (key) errors[key] ??= issue.message;
    }
  }
  if (!errors.initialBalance && !hidesBalance && values.initialBalance.trim() !== "") {
    const precision = amountPrecisionError(values.initialBalance, values.currency);
    if (precision) errors.initialBalance = precision;
  }
  if (type !== "credit_card") {
    const goal = values.goalAmount.trim();
    if (values.goalDate && !goal) errors.goalAmount ??= "Set a target amount, or clear the date";
    const removedByCurrency = stored != null && currency !== stored.currency && goal === String(stored.goalAmount);
    const precision = goal && !errors.goalAmount && !removedByCurrency ? amountPrecisionError(goal, currency) : null;
    if (precision) errors.goalAmount = precision;
  }
  return { ...validateHoldingRows(values.holdings), ...errors };
}
