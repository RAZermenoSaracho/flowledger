# Notifications

Notifications are created by calling `createNotifications()` (`notifications/services/create.service.ts`) whenever significant domain events occur:

| Event | Type | Who receives |
|---|---|---|
| Group member added | `group_member_added` | New member |
| Share proposed | `shared_expense_invited` | App-user participant |
| Proposal materially changed | `shared_expense_updated` | App-user participant |
| Accepted share lowered or cancelled | `shared_expense_updated` (opens the shared expense and its history) | App-user participant |
| Share accepted / rejected | `shared_expense_accepted` / `shared_expense_rejected` | Owner |
| Debt created | `debt_owes_money` / `debt_owed_money` | Debtor / Creditor |
| Settlement requested | `settlement_requested` | Creditor |
| Settlement approved | `settlement_approved` | Debtor |
| Settlement rejected | `settlement_rejected` | Debtor |
| Settlement request withdrawn | `settlement_withdrawn` | Creditor |
| Settlement payment needed | `settlement_payment_registration_needed` | Debtor |
| Provider transactions pending | `provider_transactions_pending` | Transaction owner |
| Notification model run completed / failed / skipped, when the model's setting is on | `notification_run_completed` / `notification_run_failed` / `notification_run_skipped` | Model owner ([details](notification-models.md#outcome-notifications)) |

The `provider_transactions_pending` notification is upserted (one per user, updated with current count). It is automatically marked read when all pending imported transactions are resolved.

Notifications triggered by another user (shared-expense and settlement events) store `senderUserId` and a `{sender}` placeholder (`SENDER_PLACEHOLDER`) in `message`. The read service (`listNotifications`, `markNotificationRead`, so web, `/v1` and MCP alike) replaces it with the sender's current public label using one batched query and omits `senderUserId` from responses, so a sender who switches to username-only is hidden in notifications already created. A deleted sender renders as "Someone". Rows created before `senderUserId` existed keep their stored text, and Web Push bodies are generic, so neither is affected.

Navigation targets for notifications are computed in `apps/web/src/layout/utils/notificationTarget.ts` → `notificationTarget()`.

## Credit card reminders

`notifications/services/creditCardReminders.service.ts` runs in the notification worker's maintenance (every minute) over every active, fully configured card, reusing `loadCardEntries` and `buildCardBilling`. Every rule uses the period's required amount: the [confirmed statement amount](../accounts/credit-cards.md#confirmed-statement-amount) when the owner stored one (the message then says so and also gives the calculated closing debt), else the closing debt. For the latest closed period it creates `credit_card_period_closed` (required > 0), `credit_card_payment_due_soon` (due in 0-3 days, remaining > 0), `credit_card_period_partially_paid` (credits > 0, remaining > 0) and `credit_card_period_paid` (required > 0, remaining 0). For the most recent period whose due day has ended it creates `credit_card_payment_overdue` when remaining and the current card debt are both > 0; for a period with a confirmed amount only its remaining has to be > 0, because the bank can ask for more than the recorded debt. Each carries the dedupe key `cc:<type>:<accountId>:<closingDate>` (no amounts), unique per user in the database, so reruns, concurrent workers and later history edits never resend an event. Only the card owner is notified; archived cards are skipped.

## Account net contributions

Account lists expose informational `contributions` for investment and crypto accounts, and `null` for other types. Only transfers count: incoming transfers use the recorded `destinationAmount`; outgoing transfers use the recorded `accountAmount`, including its fee effect. Self-transfers, income, expenses and initial balances never count. A deleted counterpart account does not disqualify a transfer. A missing relevant amount is excluded without estimation and increments `excludedCount`; `transferCount` counts included transfers.

`incoming`, `outgoing` and `net` (incoming minus outgoing) use exact decimal arithmetic and are each rounded once to the account currency's minor units. These are historical native amounts recorded when each transfer was saved; current exchange rates never revalue them. Contributions are computed from current transaction rows, so edits replace amounts, deletions remove contributions and reverse transfers reduce net. Contributions never enter holdings valuation, totals or net worth.

## Related pages

- [Browser push](push.md): opt-in Web Push delivery of these notifications.
- [Notification models](notification-models.md): scripts that turn notification text into transaction proposals.
- [Credit cards](../accounts/credit-cards.md): billing periods that drive the reminders.
