import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

/** The backdrop and the dialog's own padding both target the dialog; only the former is outside its box. */
function isOutside(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

/**
 * Native `<dialog>` shell opened with `showModal()` on mount. Mount it only while open.
 * Escape calls `onCancel`; omit `onCancel` to make Escape inert (the dialog can then only be
 * closed by its own content). `onBackdropClick` fires for a click pressed and released outside the dialog box; without it
 * the backdrop is inert. `widthClass` overrides the default 28rem width. Unmounting gives focus back to the element
 * that had it when the dialog was mounted, unless something else has taken it.
 */
export function ModalDialog({
  titleId,
  title,
  descriptionId,
  onCancel,
  onBackdropClick,
  widthClass = "w-[min(28rem,calc(100vw-2rem))]",
  titleClassName = "text-lg font-semibold",
  children
}: {
  titleId: string;
  title: string;
  descriptionId?: string;
  onCancel?: () => void;
  onBackdropClick?: () => void;
  widthClass?: string;
  titleClassName?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  // Read while rendering: `showModal` moves focus into the dialog.
  const [opener] = useState(() => document.activeElement);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      const lost =
        !document.activeElement || document.activeElement === document.body;
      if (lost && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [opener]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = isOutside(event);
      }}
      onClick={(event) => {
        // Both ends must be outside: a text selection dragged out of an input also ends in a click on the dialog.
        if (pressedOutside.current && isOutside(event)) onBackdropClick?.();
      }}
      className={`${widthClass} rounded-lg bg-white p-6 text-ink backdrop:bg-black/50 dark:bg-slate-900 dark:text-slate-100`}
    >
      <h3 id={titleId} className={titleClassName}>
        {title}
      </h3>
      {children}
    </dialog>
  );
}
