import { useId, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { ModalDialog } from "./ModalDialog";

/**
 * Confirmation modal for a destructive action; Escape or Cancel dismisses it. With `requireText`, Confirm stays
 * disabled until the user types that exact text into the input, for actions that deserve a deliberate check.
 * `body` may be rich content; `secondaryAction` adds a safer alternative button (e.g. "Archive instead") beside Cancel.
 * Omit `onConfirm` when the action is not allowed: no Confirm button or typed input is shown.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  pending,
  requireText,
  secondaryAction,
  onConfirm,
  onCancel
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  pending?: boolean;
  requireText?: string;
  secondaryAction?: { label: string; onClick: () => void };
  onConfirm?: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const blocked = requireText !== undefined && typed !== requireText;

  return (
    <ModalDialog titleId={titleId} title={title} onCancel={onCancel}>
      <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">{body}</div>
      {onConfirm && requireText !== undefined ? (
        <div className="mt-3">
          <label htmlFor={inputId} className="block text-sm [overflow-wrap:anywhere]">
            Type <span className="whitespace-pre-wrap font-semibold">{requireText}</span> to confirm
          </label>
          <input
            id={inputId}
            type="text"
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
      ) : null}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        {onConfirm ? (
          <Button type="button" variant="danger" className="min-h-11" disabled={pending || blocked} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        ) : null}
        {secondaryAction ? (
          <Button type="button" variant="secondary" className="min-h-11" disabled={pending} onClick={secondaryAction.onClick}>
            {secondaryAction.label}
          </Button>
        ) : null}
        <Button type="button" variant="secondary" className="min-h-11" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </ModalDialog>
  );
}
