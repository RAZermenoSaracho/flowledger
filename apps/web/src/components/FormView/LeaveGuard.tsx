import { useEffect, useId, useRef, useState } from "react";
import { useBlocker, useLocation, type Blocker } from "react-router-dom";
import { routes } from "../../constants/routes";
import { discardsDraftOf } from "../../utils/discardState";
import { Button } from "../Button";
import { ModalDialog } from "../ModalDialog";

/**
 * The unsaved-changes guard, active `when` a draft is dirty: the browser's own prompt on reload or tab close, and a
 * dialog before in-app navigation. A save that finishes while the dialog is open continues to where the user was
 * heading, so it stays mounted across `when`. If a create succeeds while the draft is still dirty (typed during the
 * save), the dialog only offers the saved record or the chosen page, never the create form again. Asks before any navigation to another path (links, browser
 * Back and Forward, the record pager, notification clicks); query changes, the redirect to sign-in
 * and redirects made with `discardState` go straight through. "Keep editing" returns focus to the
 * control that started the navigation. Needs a data router.
 */
export function LeaveGuard({ when, saving, onDiscard }: { when: boolean; saving?: boolean; onDiscard: () => void }) {
  const titleId = useId();
  // A control disabled while it works (the pager's) has already lost focus when the navigation starts.
  const lastFocused = useRef<Element | null>(document.activeElement);
  const opener = useRef<Element | null>(null);
  const stayed = useRef(false);
  // The navigation the user asked for: its `proceed` still leads there if a later one is held in its place.
  const pending = useRef<Extract<Blocker, { state: "blocked" }> | null>(null);
  const left = useRef(false);
  // The create redirect held while the dialog was open: the record exists, so staying would save it twice.
  const [saved, setSaved] = useState<Extract<Blocker, { state: "blocked" }> | null>(null);
  const { pathname } = useLocation();
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const from = currentLocation.pathname;
    if (!when) return false;
    if (nextLocation.pathname === from || nextLocation.pathname === routes.login) return false;
    // Not on Back or Forward: a history entry keeps the state it was created with.
    // While the dialog is open such a redirect (a create that just succeeded) is held, so it does not replace the
    // user's destination.
    if (historyAction !== "POP" && !pending.current && discardsDraftOf(from, nextLocation.state)) return false;
    const active = document.activeElement;
    opener.current = active === document.body ? lastFocused.current : active;
    return true;
  });

  useEffect(() => {
    const remember = (event: FocusEvent) => {
      lastFocused.current = event.target as Element;
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, []);

  // Once: Discard cleans the draft too, possibly before the router has left the blocked state.
  function leave() {
    if (left.current) return;
    left.current = true;
    pending.current!.proceed();
  }

  useEffect(() => {
    if (blocker.state !== "blocked") {
      pending.current = null;
      left.current = false;
      setSaved(null);
      return;
    }
    pending.current ??= blocker;
    if (blocker !== pending.current && discardsDraftOf(pathname, blocker.location.state)) setSaved(blocker);
    if (!when) leave();
  }, [blocker, when, pathname]);

  useEffect(() => {
    if (!when) return;
    const prompt = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", prompt);
    return () => window.removeEventListener("beforeunload", prompt);
  }, [when]);

  // After the dialog is gone: the page behind a modal dialog cannot take focus.
  useEffect(() => {
    if (blocker.state !== "unblocked" || !stayed.current) return;
    stayed.current = false;
    (opener.current as HTMLElement | null)?.focus();
  }, [blocker.state]);

  if (blocker.state !== "blocked") return null;

  function stay() {
    if (saved) {
      saved.proceed();
      return;
    }
    stayed.current = true;
    blocker.reset!();
  }

  return (
    <ModalDialog titleId={titleId} title="Discard unsaved changes?" onCancel={stay}>
      <p className="mt-2 text-sm">
        {saved
          ? "Saved. What you typed while saving will be lost."
          : saving
            ? "A save is in progress: your changes may still be saved."
            : "Your edits will be lost."}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={stay}>
          {saved ? "Open saved record" : "Keep editing"}
        </Button>
        <Button
          type="button"
          variant="danger"
          onClick={() => {
            leave();
            onDiscard();
          }}
        >
          Discard changes
        </Button>
      </div>
    </ModalDialog>
  );
}
