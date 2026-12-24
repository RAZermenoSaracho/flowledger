## Context

`FilterBuilder` is a hand-rolled overlay `div` with no key handling. The chip row is `h-10` with `overflow-x-auto`; pills are `shrink-0` with a 16rem text cap and the input is `min-w-32`, so at 320-375 px one long pill exceeds the visible track.

## Decisions

- Replace the overlay with `ModalDialog` (`widthClass` for the 42rem width, scrollable body). Native Escape and focus containment beat a second key listener. Keep backdrop-click-to-close (click whose target is the dialog element). On close, focus the filter menu button: the button that opened the editor is unmounted by then.
- A control inside the editor that handles Escape itself (open select list) must `preventDefault` so the dialog stays open; verify each one.
- One non-wrapping, natively scrolling chip row at every width; chips are `shrink-0`, capped to 80% of the row below `sm`. The row scrolls to its end when a chip is added while the input has focus; a pointer removal leaves the row where it is, while a keyboard removal scrolls its focus target into view. Rejected: wrapping (the bar grows with each filter; superseded by the owner) and a "N filters" summary (more state, hides filters).

## Risks / Trade-offs

- With many filters some chips are off screen. Accepted: they are reachable by swiping.
- Reproduce the chip problem at 375 px before changing CSS; #204 changed wrapping after the original report.
