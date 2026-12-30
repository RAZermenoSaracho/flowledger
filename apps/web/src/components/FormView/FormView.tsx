import { CloudUpload, Loader2, X } from "lucide-react";
import {
  Children,
  useEffect,
  useId,
  useRef,
  type ReactNode
} from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import type { FormDraftControls, FormViewTab } from "../../types/common.types";
import type { RecordPagerConfig } from "../../types/recordPager.types";
import { recordBackState } from "../../utils/recordPager";
import { ActionMenu } from "../ActionMenu";
import { ACTION_BUTTON_SIZE } from "../../constants/actionButton";
import { Tabs } from "../Tabs";
import { FormViewHeader } from "./FormViewHeader";
import { LeaveGuard } from "./LeaveGuard";
import { RecordPager } from "./RecordPager";

/**
 * Composition shell for an editable record: a header whose first row holds an optional icon-only `backLink` (top-left) and the action group (top-right), with the
 * `title`, compact icon Save/Cancel buttons that render only while the draft is dirty (Save is
 * also always rendered, disabled until dirty and valid, when `isNew`), an optional "Record
 * actions" menu built from `actions` (`ActionMenuItem`s), the inline `draft.saveError`, optional
 * URL-driven tabs (`?tab=`) and plain `children` sections that never touch the draft.
 * Ctrl/Cmd+S saves when Save is enabled; `onSave` replaces `draft.save`. Cancel discards the draft
 * immediately; leaving for another path while dirty, by any route, asks for confirmation first
 * ({@link LeaveGuard}). The caller owns the draft hook, so the draft survives tab switches. There is no Edit mode.
 * `draft` is optional: without it the view is read-only chrome (title, back link, tabs, actions) with no
 * Save/Cancel, Ctrl/Cmd+S does nothing, and nothing asks before leaving.
 * With `recordPager`, a record opened from a list also gets previous/next controls, and the back link restores that list.
 */
export function FormView({
  title,
  subtitle,
  headerExtra,
  tabs,
  children,
  draft,
  onSave,
  backLink,
  isNew,
  actions,
  recordPager,
  unsaved
}: {
  title: string;
  subtitle?: string;
  headerExtra?: ReactNode;
  tabs?: FormViewTab[];
  children?: ReactNode;
  draft?: FormDraftControls;
  onSave?: () => void | Promise<void>;
  backLink?: { to: string; label: string };
  isNew?: boolean;
  actions?: ReactNode;
  recordPager?: RecordPagerConfig;
  /** Input the page holds outside `draft`; it shares this view's guard. `saving`: all of it is being saved. Needs `draft`. */
  unsaved?: { dirty: boolean; saving: boolean };
}) {
  const reasonId = useId();
  const location = useLocation();
  const listState = recordBackState(location.state);
  const hasErrors = Object.keys(draft?.fieldErrors ?? {}).length > 0;
  const saveReason = draft?.isSaving
    ? "Saving..."
    : !draft?.isDirty
      ? "No changes to save"
      : hasErrors
        ? "Fix the highlighted fields to save"
        : null;
  const doSave = onSave ?? draft?.save;
  const showSave = Boolean(draft) && (draft?.isDirty || Boolean(isNew));
  const iconButton = `${ACTION_BUTTON_SIZE} inline-flex items-center justify-center rounded-md border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-emerald-400 dark:focus-visible:ring-offset-slate-950`;

  const titleId = useId();
  const latest = useRef({ canSave: saveReason === null, doSave });
  latest.current = { canSave: saveReason === null, doSave };
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s")
        return;
      if (!latest.current.canSave) return;
      event.preventDefault();
      void latest.current.doSave?.();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="grid grid-cols-1 gap-4">
      <FormViewHeader
        title={title}
        titleId={titleId}
        subtitle={subtitle}
        backLink={backLink && { ...backLink, state: listState }}
        actions={
          <>
            <RecordPager config={recordPager} disabled={draft?.isSaving} compact={showSave} titleId={titleId} />
            {showSave ? (
              <button
                type="button"
                aria-label="Save"
                title={saveReason ?? "Save"}
                aria-busy={draft?.isSaving}
                disabled={saveReason !== null}
                aria-describedby={saveReason ? `${reasonId}-save` : undefined}
                onClick={() => void doSave?.()}
                className={`${iconButton} border-pine bg-pine text-white hover:bg-emerald-800`}
              >
                {draft?.isSaving ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CloudUpload className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            ) : null}
            {draft?.isDirty ? (
              <button
                type="button"
                aria-label="Cancel"
                title="Cancel"
                disabled={draft?.isSaving}
                onClick={() => draft?.cancel()}
                className={`${iconButton} border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            {showSave && saveReason ? (
              <span id={`${reasonId}-save`} className="sr-only">
                {saveReason}
              </span>
            ) : null}
            {Children.toArray(actions).length > 0 ? (
              <ActionMenu label="Record actions">{actions}</ActionMenu>
            ) : null}
          </>
        }
      />
      {draft?.saveError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {draft.saveError}
        </p>
      ) : null}
      {headerExtra}
      {tabs && tabs.length > 0 ? <UrlTabs tabs={tabs} /> : null}
      {children}
      {draft ? (
        <LeaveGuard
          when={draft.isDirty || Boolean(unsaved?.dirty)}
          // Only when nothing unsaved is left out of a save.
          saving={(!draft.isDirty || draft.isSaving) && (!unsaved?.dirty || unsaved.saving)}
          onDiscard={draft.cancel}
        />
      ) : null}
    </div>
  );
}

function UrlTabs({ tabs }: { tabs: FormViewTab[] }) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const activeId = (tabs.find((t) => t.id === params.get("tab")) ?? tabs[0]!)
    .id;

  return (
    <Tabs
      tabs={tabs}
      activeId={activeId}
      onSelect={(id) =>
        setParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.set("tab", id);
            return next;
          },
          { replace: true, state }
        )
      }
    />
  );
}
