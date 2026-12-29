## Why
Changing a shared transaction's currency left the shares and debts in the old one, and the share total was compared against an amount in another currency (#296).

## What Changes
- The change is refused (400 on `executionCurrency`) unless the same update restates the shares or turns sharing off.
- Restated shares take the new currency under the existing consent and settlement protections. No conversion, no change to stored records.
- The web form empties custom shares (recalculates equal splits) on a currency change.
