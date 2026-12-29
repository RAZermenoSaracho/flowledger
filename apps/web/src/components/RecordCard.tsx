import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ActionMenu, ActionMenuItem } from "./ActionMenu";
import { Button } from "./Button";

/** One action offered on a `RecordCard`, rendered inline when it fits, and behind a three-dot menu otherwise. Inline buttons use the shared Button variant, defaulting to secondary. */
export type RecordCardAction = {
  key: string;
  label: string;
  onClick: () => void;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
};

/** Actions render inline only while their natural width is strictly less than this fraction of the card's own width — reaching exactly this ratio counts as "too wide to stay inline". */
const INLINE_ACTIONS_MAX_WIDTH_RATIO = 0.4;

/** Stretches the title's link or button over the whole card (the nearest positioned ancestor) and draws the keyboard focus ring there. */
const STRETCHED_TARGET_CLASS =
  "block w-full text-left focus:outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-pine";

/** Highlights the whole card under the pointer; applied only to a card that can be opened. */
const CLICKABLE_CARD_CLASS = "cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800";

/**
 * Generic list-row card: leading content, title/subtitle, optional trailing content, and an
 * optional actions list. Model-agnostic — callers supply everything record-specific via props;
 * this component only knows how to lay the pieces out and how to present `actions` (inline, or
 * behind a three-dot menu anchored to the card's top-right corner).
 *
 * The inline-vs-menu choice is a measured width comparison, not a viewport breakpoint — see
 * `INLINE_ACTIONS_MAX_WIDTH_RATIO`, re-measured via `ResizeObserver` whenever either the card or
 * the actions' natural width changes. A card with few/short actions can stay inline at any screen
 * size; a card with many/long actions collapses to the three-dot menu even on a wide screen if
 * inline buttons would dominate the row.
 *
 * On a narrow card, trailing content that would leave the title less than 7rem wraps below it.
 *
 * With `to` or `onOpen` the title becomes the card's single link or button and the whole card is
 * its click target, so `title` must then hold only phrasing content. Only such a card highlights on
 * hover. The actions stay above the target; any other control placed in the card needs its own `relative z-10`.
 */
export function RecordCard({
  id,
  leading,
  title,
  subtitle,
  trailing,
  actions,
  actionsLabel = "Actions",
  actionsDisplay = "auto",
  highlightClassName,
  children,
  className = "",
  to,
  linkState,
  onOpen
}: {
  id?: string;
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  actions?: RecordCardAction[];
  actionsLabel?: string;
  /** `"auto"` (default) shows actions inline when they fit and in the menu otherwise; `"menu"` always uses the three-dot menu. */
  actionsDisplay?: "auto" | "menu";
  highlightClassName?: string;
  children?: ReactNode;
  className?: string;
  /** Route the whole card links to. */
  to?: string;
  /** Router state passed along with `to`. */
  linkState?: unknown;
  /** Called when the card is activated; ignored when `to` is set. */
  onOpen?: () => void;
}) {
  const hasActions = Boolean(actions && actions.length > 0);
  const cardRef = useRef<HTMLDivElement>(null);
  const actionsProbeRef = useRef<HTMLDivElement>(null);
  const [fitsInline, setFitsInline] = useState(false);
  const showInlineActions = actionsDisplay === "auto" && fitsInline;

  useLayoutEffect(() => {
    if (!hasActions) return;
    const card = cardRef.current;
    const probe = actionsProbeRef.current;
    if (!card || !probe) return;

    function recompute() {
      const cardWidth = card!.getBoundingClientRect().width;
      const actionsWidth = probe!.scrollWidth;
      // Collapse into the menu once actions reach (not just exceed) the
      // threshold ratio of the card's width, so exactly that ratio counts as
      // "too wide to stay inline".
      setFitsInline(
        cardWidth > 0 &&
          actionsWidth < cardWidth * INLINE_ACTIONS_MAX_WIDTH_RATIO
      );
    }

    recompute();
    const observer = new ResizeObserver(recompute);
    observer.observe(card);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [hasActions]);

  return (
    <div
      id={id}
      ref={cardRef}
      className={`relative break-words rounded-md border p-3 text-sm ${
        highlightClassName ?? "border-slate-200 dark:border-slate-800"
      } ${to || onOpen ? CLICKABLE_CARD_CLASS : ""} ${className}`}
    >
      <div
        className={`flex flex-wrap items-center gap-3 ${
          hasActions && !showInlineActions ? "pr-11" : ""
        }`}
      >
        {leading}
        <div className="min-w-0 flex-[1_1_7rem]">
          {to ? (
            <Link to={to} state={linkState} data-card-target="" className={STRETCHED_TARGET_CLASS}>
              {title}
            </Link>
          ) : onOpen ? (
            <button type="button" onClick={onOpen} data-card-target="" className={STRETCHED_TARGET_CLASS}>
              {title}
            </button>
          ) : (
            title
          )}
          {subtitle}
        </div>
        {trailing ? <div className="ml-auto max-w-full shrink-0">{trailing}</div> : null}
        {hasActions ? (
          <div
            className={`relative z-10 shrink-0 flex-wrap gap-2 ${showInlineActions ? "flex" : "hidden"}`}
          >
            {actions!.map((action) => (
              <Button
                key={action.key}
                type="button"
                variant={action.variant ?? "secondary"}
                disabled={action.disabled}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {hasActions ? (
        // Off-flow, invisible twin of the inline actions row above, laid out
        // unwrapped so its natural width is measurable — the source of truth
        // `useLayoutEffect` compares against `cardRef`'s width. Never visible;
        // exists purely so we know how wide the actions WOULD be before
        // deciding whether to actually render them inline.
        <div
          ref={actionsProbeRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 flex flex-nowrap gap-2 whitespace-nowrap"
        >
          {actions!.map((action) => (
            <Button
              key={action.key}
              type="button"
              variant={action.variant ?? "secondary"}
              disabled={action.disabled}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}

      {children}

      {hasActions ? (
        <ActionMenu
          label={actionsLabel}
          className={`absolute right-2 top-2 ${showInlineActions ? "hidden" : ""}`}
        >
          {actions!.map((action) => (
            <ActionMenuItem
              key={action.key}
              variant={action.variant === "danger" ? "danger" : "default"}
              disabled={action.disabled}
              onClick={action.onClick}
            >
              {action.label}
            </ActionMenuItem>
          ))}
        </ActionMenu>
      ) : null}
    </div>
  );
}
