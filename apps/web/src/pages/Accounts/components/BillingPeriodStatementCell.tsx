import type { BillingPeriod } from "@flowledger/shared";
import { currencyFractionDigits } from "@flowledger/shared";
import { useEffect, useRef, useState } from "react";
import { editableControlClassName } from "../../../components/EditableField";
import { formatMoney } from "../../../utils/currency";
import { parseUnits } from "../../../utils/money";
import { useUpdateBillingPeriod } from "../hooks/useUpdateBillingPeriod";

const linkClassName =
  "rounded px-1 text-xs text-pine underline underline-offset-2 hover:bg-slate-100 disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-slate-800";

/** An amount that never breaks across lines. */
function money(value: string, currency: string) {
  return <span className="whitespace-nowrap tabular-nums">{formatMoney(value, currency)}</span>;
}

/** A negative difference means the bank asks for more than was calculated; nothing is carried forward then. */
function differenceText(difference: string, currency: string) {
  return difference.startsWith("-") ? (
    <>Bank asks {money(difference.slice(1), currency)} more than calculated</>
  ) : (
    <>Difference carried forward {money(difference, currency)}</>
  );
}

/**
 * "Debt at closing" of one billing period: the calculated figure and, once the period is closed, the bank-reported amount
 * required to avoid interest. The amount is entered in place (Enter or blur saves, Escape or an empty value closes); a
 * confirmed one is shown beside the calculated figure with the difference and a reset. A month that is open again shows its
 * stored amount as not applied, with the reset only.
 */
export function BillingPeriodStatementCell({
  accountId,
  period,
  currency
}: {
  accountId: string;
  period: BillingPeriod;
  currency: string;
}) {
  const update = useUpdateBillingPeriod(accountId, period.key);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const finished = useRef(false);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const closed = period.closingDebt != null;
  const confirmed = period.statementAmount;
  if (!closed && confirmed == null) return <>—</>;
  const error = invalid
    ? `Enter an amount of 0 or more with at most ${currencyFractionDigits(currency)} decimals, without separators.`
    : update.error?.message;

  const close = () => {
    finished.current = true;
    update.reset();
    setInvalid(false);
    refocus.current = true;
    setEditing(false);
  };

  const commit = () => {
    if (finished.current || update.isPending) return;
    const value = draft.trim();
    if (!value || value === confirmed) {
      close();
      return;
    }
    if (parseUnits(value, currency) === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    finished.current = true;
    update.mutate({ statementAmount: value }, { onSuccess: close, onError: () => (finished.current = false) });
  };

  return (
    <div>
      <div>{period.closingDebt == null ? "—" : money(period.closingDebt, currency)}</div>
      {confirmed != null ? (
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
            Confirmed by you
          </span>
          <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{money(confirmed, currency)}</span>
          {period.carriedForward != null ? (
            <span className="block">{differenceText(period.carriedForward, currency)}</span>
          ) : null}
          {closed ? null : <span className="block">Not applied until this period closes</span>}
        </div>
      ) : null}
      {editing ? (
        <>
          <input
            type="text"
            inputMode="decimal"
            autoFocus
            aria-label={`Bank amount to avoid interest, period ${period.key}`}
            aria-invalid={error ? true : undefined}
            className={editableControlClassName}
            value={draft}
            readOnly={update.isPending}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit();
              if (event.key === "Escape") close();
            }}
          />
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Enter the amount printed on your statement (not the minimum payment); payments dated after closing are
            subtracted automatically.
          </span>
        </>
      ) : (
        <span className="flex flex-wrap items-center gap-x-2 xl:justify-end">
          {closed ? (
            <button
              ref={buttonRef}
              type="button"
              className={linkClassName}
              aria-label={`${confirmed == null ? "Enter" : "Edit"} bank amount for period ${period.key}`}
              disabled={update.isPending}
              onClick={() => {
                finished.current = false;
                update.reset();
                setInvalid(false);
                setDraft(confirmed ?? "");
                setEditing(true);
              }}
            >
              {confirmed == null ? "Enter bank amount" : "Edit"}
            </button>
          ) : null}
          {confirmed != null ? (
            <button
              type="button"
              className={linkClassName}
              aria-label={`Reset bank amount for period ${period.key}`}
              disabled={update.isPending}
              onClick={() => {
                refocus.current = true;
                update.mutate({ statementAmount: null }, { onSuccess: () => buttonRef.current?.focus() });
              }}
            >
              Reset
            </button>
          ) : null}
        </span>
      )}
      {update.isPending ? (
        <span role="status" className="text-xs text-slate-500 dark:text-slate-400">
          Saving…
        </span>
      ) : null}
      <div aria-live="polite">
        {error ? (
          <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
