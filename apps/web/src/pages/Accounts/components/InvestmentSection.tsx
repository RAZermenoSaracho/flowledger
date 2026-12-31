import { useId } from "react";
import type { AccountTypeSectionProps } from "../types/accounts.types";

/** Investment account settings on the General tab: whether the account accepts crypto. Edits the shared account draft, so it saves with the common fields. */
export function InvestmentSection({ draft }: AccountTypeSectionProps) {
  const errorId = useId();
  const error = draft.fieldErrors.acceptsCrypto;
  const dirty = draft.changedKeys.includes("acceptsCrypto");

  return (
    <div className={`mt-4 ${dirty ? "border-l-2 border-amber-500 pl-2" : ""}`}>
      <label className="flex min-h-11 w-fit items-center gap-2 text-base sm:text-sm">
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0"
          checked={draft.values.acceptsCrypto}
          disabled={draft.isSaving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => draft.setField("acceptsCrypto", event.target.checked)}
        />
        Accepts crypto
      </label>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
