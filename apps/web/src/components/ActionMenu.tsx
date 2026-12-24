import { MoreVertical } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useDismiss } from "../hooks/useDismiss";
import type { RecordCardAction } from "./RecordCard";

/** Box of the app chrome that covers that edge of the viewport, when it is shown. */
function insetRect(edge: "top" | "bottom") {
  const rect = document
    .querySelector(`[data-viewport-inset="${edge}"]`)
    ?.getBoundingClientRect();
  return rect && rect.height > 0 ? rect : undefined;
}

/**
 * Three-dot dropdown for row-level actions. Visibility is entirely caller-
 * controlled via `className` (see `RecordCard`, which shows this only when
 * its own width-based measurement decides inline buttons wouldn't fit) —
 * this component has no built-in viewport breakpoint of its own. The menu
 * opens upwards when it would run past the bottom of the usable viewport and
 * there is room above. The sticky header and the fixed bottom bar, marked with
 * `data-viewport-inset`, do not count as usable. Choosing an item gives focus
 * back to the trigger, so a dialog opened by the item returns it there.
 */
export function ActionMenu({
  label,
  children,
  className = "relative shrink-0"
}: {
  label: string;
  children: ReactNode;
  /** Positioning classes for the root element — defaults to an inline `relative` box; pass an `absolute ...` class to corner-anchor it directly (see `RecordCard`, which does this instead of wrapping `<ActionMenu>` in its own extra positioned div). */
  className?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [opensUp, setOpensUp] = useState(false);

  useDismiss(containerRef, () => setIsOpen(false), isOpen);

  useLayoutEffect(() => {
    if (!isOpen) {
      setOpensUp(false);
      return;
    }
    const menu = menuRef.current!.getBoundingClientRect();
    const trigger = containerRef.current!.getBoundingClientRect();
    const top = insetRect("top")?.bottom ?? 0;
    const bottom = insetRect("bottom")?.top ?? window.innerHeight;
    setOpensUp(menu.bottom > bottom && trigger.top - top >= menu.height + 8);
  }, [isOpen]);

  return (
    <div ref={containerRef} className={className}>
      <button
        ref={triggerRef}
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-pine focus:ring-offset-2 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:focus:ring-offset-slate-950"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
      >
        <MoreVertical className="h-4 w-4" aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          ref={menuRef}
          role="menu"
          className={`absolute right-0 ${opensUp ? "bottom-full mb-2" : "top-full mt-2"} z-20 grid w-[min(12rem,calc(100vw-1.5rem))] gap-1 rounded-md border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900`}
          // Capture, so an item that moves focus itself still wins.
          onClickCapture={() =>
            triggerRef.current?.focus({ preventScroll: true })
          }
          onClick={() => setIsOpen(false)}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** Single action row rendered inside `ActionMenu`. */
export function ActionMenuItem({
  variant = "default",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "danger";
}) {
  const variantClasses =
    variant === "danger"
      ? "text-coral hover:bg-red-50 dark:text-orange-300 dark:hover:bg-red-950/40"
      : "text-ink hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800";

  return (
    <button
      type="button"
      role="menuitem"
      className={`rounded px-3 py-2 text-left text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${variantClasses} ${className}`}
      {...props}
    />
  );
}

/** The same action list a `RecordCard` takes, rendered as menu rows (for a form view's actions menu). */
export function actionMenuItems(actions: RecordCardAction[]) {
  return actions.map((action) => (
    <ActionMenuItem
      key={action.key}
      variant={action.variant === "danger" ? "danger" : "default"}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {action.label}
    </ActionMenuItem>
  ));
}

/** Server error from a record action, shown where the action was taken; renders nothing without a message. */
export function ActionError({ message }: { message: string | undefined }) {
  return message ? (
    <p
      role="alert"
      className="mt-2 break-words text-sm text-red-600 dark:text-red-400"
    >
      {message}
    </p>
  ) : null;
}
