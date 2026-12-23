/**
 * Navigation state for the redirect that follows a create, delete or leave: the draft of the record
 * at `from` is finished with, so leaving that path does not ask. It names the path, so a late
 * redirect (or the same state copied onward) never skips the question on another record.
 */
export function discardState(from: string, state?: unknown) {
  return { ...(state as object | undefined), discard: from };
}

/** Whether `state` marks a redirect away from `from` as already settled. */
export function discardsDraftOf(from: string, state: unknown) {
  return (state as { discard?: unknown } | null)?.discard === from;
}
