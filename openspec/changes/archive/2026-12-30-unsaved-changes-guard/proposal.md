## Why

A dirty Form View is protected on reload, tab close and its back arrow only. A sidebar link, a related row, a notification click or browser Back discards the edits silently (Odoo #183).

## What Changes

- Leaving a dirty Form View for another path asks "Discard unsaved changes?" with Keep editing and Discard changes, whatever triggered it.
- The back arrow uses the same guard instead of its own check, so there is exactly one dialog.
- The category create and inline edit forms (not Form Views), personal and group, ask the same way while they have unsaved input; their Cancel does not ask, except that closing a filled group create modal asks first. Category input on a group page survives tab switches.
- A group page has one guard: its category forms report to the group's `FormView`, because a router supports only one blocker.
- Tab switches and other same-path URL changes never ask. Saving, creating, deleting and signing out never ask.

## Decisions

- `useBlocker` needs a data router; `main.tsx` uses `BrowserRouter` (react-router 7.18.5). Smallest switch: `createBrowserRouter([{ path: "*", element: <App/> }])` with today's `<Routes>` tree unchanged inside `App`. No route table rewrite, loaders or actions.
- A small `LeaveGuard` inside `FormView`, active only while dirty, owns `useBlocker`, the `beforeunload` handler (moved from `useFormDraft`) and the existing dialog. It stays mounted when the draft turns clean, so a save that succeeds while the dialog is open continues to the pending destination, and a create redirect made then is held. If the draft is still dirty after that create, "Keep editing" becomes "Open saved record" and follows the held redirect. It blocks when the pathname changes, the target is not `/login`, and the navigation is not a redirect made after a create, delete or leave. Such a redirect carries `discard: <path it leaves>` in its state (`utils/discardState.ts`), honored only when it matches the current path and never on Back or Forward. (Refined during implementation: a plain `discard: true` stays in the history entry and would silence later Back or Forward, and exempting any navigation while saving would lose the draft if that save then failed.)
- Discard calls `draft.cancel()` and `blocker.proceed()`.
- #134: its pager only calls `navigate`; it must not add its own dirty check.
- Tests use `createMemoryRouter` in `renderWithProviders` and the few suites that dirty a form under `MemoryRouter`.

## Capabilities

### New Capabilities

### Modified Capabilities

- `editable-form-view`: unsaved-change protection covers all in-app navigation.

## Impact

`apps/web` only: `main.tsx` (and a new `App.tsx`), `components/FormView/`, create redirects and delete/leave redirects in the Transaction, Account, Notification model, Group and Shared Expense pages, test utilities. No API change. Lands after the per-record remount fix.
