## Decisions

- One column holds the currency of the side reports count: the source account for income and expense, the destination card for a transfer. Source legs of transfers are counted by no figure, so their currency is not stored (that would need a second column).
- `fromDeletedCard` and `deletedAccountCurrency` are both needed: a currency does not say the account was a card, and the flag does not say which currency. The flag now also marks transfers into a deleted card, because the unlinked row is otherwise identical to any external transfer.
- Only an account on the counted side, or a type change, clears the two fields.

## Limits

Accounts deleted earlier cannot be recovered. A row is disclosed only when its applied amount differs from its amount; a transfer into a card deleted earlier cannot be recognised at all. A row entered in the figure's own currency is exact and not disclosed. Personal budgets and the group summary carry the same disclosure.
