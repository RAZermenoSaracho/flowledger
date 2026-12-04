# Background jobs

What runs without a user request, in which process, and where it is documented. Job behavior is documented once, on the linked page.

| Job | Process | Cadence | Details |
|---|---|---|---|
| Syncfy auto-sync scheduler | API (`server.ts`) | Every `SYNCFY_AUTO_SYNC_INTERVAL_MINUTES` (default 60), runs never overlap; disabled unless the Syncfy availability gate is open | [Auto-sync scheduler](../integrations/syncfy.md#auto-sync-scheduler) |
| Syncfy webhook event processing | API | Asynchronously after each verified webhook | [Event processing](../integrations/syncfy.md#event-processing-async-fire-and-forget) |
| Push dispatcher | API (`server.ts`) | Every 15 seconds, only when VAPID is configured; ticks never overlap | [Delivery](../domains/notifications/push.md#delivery) |
| Notification-model run claiming | Notification worker (`worker.ts`) | Polls every 2 seconds, bounded by global and per-user concurrency | [Queue and concurrency](../domains/notifications/notification-models.md#queue-and-concurrency) |
| Worker maintenance (stale-run recovery, retention, credit card reminders) | Notification worker | At startup and every minute | [Lifecycle and recovery](../domains/notifications/notification-models.md#lifecycle-and-recovery), [Retention](../domains/notifications/notification-models.md#retention), [Credit card reminders](../domains/notifications/notification-models.md#credit-card-reminders) |
| Worker heartbeat | Notification worker | Every 15 seconds | [Lifecycle and recovery](../domains/notifications/notification-models.md#lifecycle-and-recovery), [health check](../operations/deployment.md#notification-worker) |
| Stock and ETF quote refresh | On demand (no scheduler) | Triggered by holdings requests, with a shared credit budget | [Provider-linked securities](../domains/accounts/holdings.md#provider-linked-securities-stock-and-etf) |

Exchange-rate and currency-list lookups are cached in memory with the TTLs in [Market data](../integrations/market-data.md). Process start and restart order is in [Deployment](../operations/deployment.md).
