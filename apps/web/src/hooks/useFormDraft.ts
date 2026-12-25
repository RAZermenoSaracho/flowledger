import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import type { FormDraft, FormErrors, UseFormDraftOptions } from "../types/common.types";
import { structuralEqual } from "../utils/structuralEqual";

const BLOCKED_SAVE_MESSAGE = "Fix the highlighted fields to save";

function changedKeysOf<T extends object>(draft: T | null, baseline: T | null) {
  if (!draft || !baseline) return [];
  return (Object.keys(draft) as (keyof T & string)[]).filter(
    (key) => !structuralEqual(draft[key], baseline[key])
  );
}

function overlayKeys<T extends object>(base: T | null, source: T | null, keys: (keyof T & string)[]) {
  if (!base || !source || keys.length === 0) return base;
  const next = { ...base };
  for (const key of keys) next[key] = source[key];
  return next;
}

/**
 * The form state machine behind every editable record view: a local draft over `initial`, per-key
 * dirty tracking (structural equality, so retyping the saved value is clean), a validation gate,
 * one batch `save` and a `beforeunload` guard while dirty. Nothing persists until `save()`, which also gets the keys the
 * user entered (`touched`, a reverted key excluded), including ones typed back to the saved value.
 *
 * When `initial` changes the draft rebases onto it and keeps only the keys the user edited, so a
 * refetch never clobbers edits nor saves back stale values for untouched keys. After a successful save the saved draft becomes the clean baseline until
 * `initial` next changes; if `initial` changed while `save` ran (a refetch with server-assigned
 * values), the draft and baseline become that fresher `initial` instead, keeping keys edited while `save` ran. A save blocked by validation errors sets `saveError` to "Fix the highlighted fields to save" until the next edit or save. A save rejection keeps the draft and sets `saveError`; when the
 * rejection carries a string `field`, the message also lands in `fieldErrors` for that field.
 * `fieldErrors` only contains touched fields (or all of them after a blocked save attempt).
 * `values` is an empty object while `initial` is `null`.
 */
export function useFormDraft<T extends object>({
  initial,
  validate,
  save: persist
}: UseFormDraftOptions<T>): FormDraft<T> {
  const [prevInitial, setPrevInitial] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FormErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const initialRef = useRef(initial);
  initialRef.current = initial;

  if (!structuralEqual(prevInitial, initial)) {
    // A clean draft holds no entry, so keys entered on a previous record do not follow the form to the next one.
    if (changedKeysOf(draft, baseline).length === 0) setTouched(new Set());
    setPrevInitial(initial);
    setBaseline(initial);
    setDraft(overlayKeys(initial, draft, changedKeysOf(draft, baseline)));
  }

  const changedKeys = changedKeysOf(draft, baseline);
  const isDirty = changedKeys.length > 0;

  useEffect(() => {
    if (!isDirty) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [isDirty]);

  const errors = draft ? validate(draft) : {};
  const fieldErrors: FormErrors = { ...serverErrors };
  for (const [key, message] of Object.entries(errors)) {
    if (submitted || touched.has(key.split(".")[0]!)) fieldErrors[key] ??= message;
  }

  function clearBlockedSaveError() {
    setSaveError((current) => (current === BLOCKED_SAVE_MESSAGE ? null : current));
  }

  function touch(key: string) {
    setTouched((current) => new Set(current).add(key));
    setServerErrors({});
    clearBlockedSaveError();
  }

  function setField<K extends keyof T>(key: K, value: T[K]) {
    setDraft((current) => current && { ...current, [key]: value });
    touch(String(key));
  }

  function update(fn: (draft: T) => T) {
    setDraft((current) => current && fn(current));
    setServerErrors({});
    clearBlockedSaveError();
  }

  function revertField(key: keyof T) {
    if (baseline) setDraft((current) => current && { ...current, [key]: baseline[key] });
    touch(String(key));
    // A reverted field is no longer one the user entered.
    setTouched((current) => new Set([...current].filter((entry) => entry !== key)));
  }

  function cancel() {
    setDraft(baseline);
    setTouched(new Set());
    setSubmitted(false);
    setServerErrors({});
    setSaveError(null);
  }

  async function save() {
    if (!draft || savingRef.current || !isDirty) return;
    if (Object.keys(errors).length > 0) {
      setSubmitted(true);
      setSaveError(BLOCKED_SAVE_MESSAGE);
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    const initialAtStart = initialRef.current;
    try {
      await persist(draft, changedKeys, touched);
      const refreshed = initialRef.current;
      if (refreshed && !structuralEqual(refreshed, initialAtStart)) {
        setBaseline(refreshed);
        setDraft((current) => overlayKeys(refreshed, current, changedKeysOf(current, draft)));
      } else {
        // Synchronous so the clean baseline commits before a refetch's own sync-lane render can rebase against the stale one.
        flushSync(() => setBaseline(draft));
      }
      setTouched(new Set());
      setSubmitted(false);
      setServerErrors({});
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Changes could not be saved";
      setSaveError(message);
      const field = (caught as { field?: unknown } | null)?.field;
      if (typeof field === "string") setServerErrors({ [field]: message });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  return {
    values: draft ?? ({} as T),
    setField,
    update,
    revertField,
    cancel,
    save,
    isDirty,
    changedKeys,
    isSaving,
    fieldErrors,
    saveError
  };
}
