## Context

`RecordCard` already is `relative`; its `ActionMenu` is absolutely positioned and comes after the content in the DOM.

## Decisions

- Stretched link/button (`after:absolute after:inset-0` on the title's `Link`/`button`), not an `onClick` on the card. It keeps native link behaviour (middle and modifier click, context menu), one tab stop, and needs no event-propagation handling. Rejected: wrapping the card in `<Link>` (nests the menu button in an anchor); card `onClick` (no keyboard or new-tab support).
- Stacking: give the inline actions row and `children` controls `relative z-10`. Do not give the `ActionMenu` root a z-index: each card would then create a stacking context and the next card's trigger would paint over an open menu.
- Focus: `focus-visible` ring drawn by the stretched pseudo-element, so it outlines the card for keyboard focus on the link only.
- While a category card is being edited the other cards get no `onOpen`, so a stray tap cannot discard the form.
- Categories: `onOpen` only when `actions` are passed (read-only cards stay inert). The title markup becomes `span`s so it is valid inside a button.

- Hover style derived from `to`/`onOpen` inside `RecordCard`, not passed by callers, so "clickable" and "looks clickable" cannot drift.

## Risks / Trade-offs

- Text under the overlay cannot be selected by dragging. Accepted.
- jsdom cannot hit-test the overlay: click-through is verified in the Playwright suite.
