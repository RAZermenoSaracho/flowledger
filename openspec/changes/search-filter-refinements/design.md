## Context

`FilterBuilder` is a hand-rolled overlay `div` with no key handling. The chip row is `h-10` with `overflow-x-auto`; pills are `shrink-0` with a 16rem text cap and the input is `min-w-32`, so at 320-375 px one long pill exceeds the visible track.

## Decisions

- Replace the overlay with `ModalDialog` (`widthClass` for the 42rem width, scrollable body). Native Escape and focus containment beat a second key listener. Keep backdrop-click-to-close (click whose target is the dialog element). On close, focus the filter menu button: the button that opened the editor is unmounted by then.
- A control inside the editor that handles Escape itself (open select list) must `preventDefault` so the dialog stays open; verify each one.
- Mobile: `flex-wrap`, automatic height and `max-w-full` pills below `sm` only. Rejected: a "N filters" summary with expand (more state, hides filters).

## Risks / Trade-offs

- Many filters make the search box taller on phones. Accepted: every filter stays visible and removable.
- Reproduce the chip problem at 375 px before changing CSS; #204 changed wrapping after the original report.
