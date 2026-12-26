import type { KeyboardEvent } from "react";

/** Makes Enter in a form field submit its form exactly like the submit button, ignoring IME composition and key auto-repeat. */
export function submitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
  // Suppresses the browser's implicit submission, which would otherwise submit a second time.
  event.preventDefault();
  if (!event.repeat) event.currentTarget.form?.requestSubmit();
}
