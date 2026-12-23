## Why

A dirty Form View is protected on reload, tab close and its back arrow only. A sidebar link, a related row, a notification click or browser Back discards the edits silently (Odoo #183).

## What Changes

- Leaving a dirty Form View for another path asks "Discard unsaved changes?" with Keep editing and Discard changes, whatever triggered it.
- The back arrow uses the same guard instead of its own check, so there is exactly one dialog.
- Tab switches and other same-path URL changes never ask. Saving, creating, deleting and signing out never ask.

## Decisions

- `useBlocker` needs a data router; `main.tsx` uses `BrowserRouter` (react-router 7.18.5). Smallest switch: `createBrowserRouter([{ path: "*", element: <App/> }])` with today's `<Routes>` tree unchanged inside `App`. No route table rewrite, loaders or actions.
- A small `LeaveGuard` inside `FormView`, mounted only while dirty, owns `useBlocker` and the existing dialog. It blocks when the pathname changes, the draft is not saving (a create navigates to the new record during save), the target is not `/login`, and the navigation state has no `discard: true` (set by delete and leave-group redirects).
- Discard calls `draft.cancel()` and `blocker.proceed()`.
- #134: its pager only calls `navigate`; it must not add its own dirty check.
- Tests use `createMemoryRouter` in `renderWithProviders` and the few suites that dirty a form under `MemoryRouter`.

## Capabilities

### New Capabilities

### Modified Capabilities

- `editable-form-view`: unsaved-change protection covers all in-app navigation.

## Impact

`apps/web` only: `main.tsx` (and a new `App.tsx`), `components/FormView/`, delete/leave redirects in the Transaction, Account, Notification model and Group pages, test utilities. No API change. Lands after the per-record remount fix.
