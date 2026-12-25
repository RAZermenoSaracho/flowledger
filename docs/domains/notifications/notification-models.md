# Notification Models

Notification models turn notification text into a transaction proposal using a validated Python subset. Models, bindings and runs belong to the owner. Required slots must reference owned, usable records before activation. The playground executes draft code without creating a run or transaction.

## Architecture

Two processes use one `apps/api` codebase and share PostgreSQL:

- HTTP API (`src/server.ts`): authenticates requests, manages models, validates scripts, persists ingests and serves health checks. It never claims queued runs.
- Notification worker (`src/worker.ts`): claims runs, starts isolated sandbox children and calls the existing transaction service.

Postgres stores the durable queue; there is no broker or `apps/engine`. Reusing services avoids cross-app imports, a privileged service credential and a separate package build. Revisit a separate app if the worker needs a different runtime or deployment cadence. Execution could move behind `runScript()` to an egress-disabled Lambda without replacing queue or recovery logic.

Published versions snapshot name, description, code, slots and settings, never bindings. Installation creates a private, inactive copy with empty bindings. Copies keep working when the original becomes private or is deleted; deletion removes update tracking. Source updates keep the user's name, merge settings by key and preserve bindings only for unchanged slot keys and kinds. Missing required bindings reject the update.

## Script contract

Define `process(text, ctx)`. `text` contains 1–4,000 characters; `ctx.received_at` is the server receive time as a UTC ISO string, and `ctx.settings` is a string-to-string dictionary. Return one helper proposal, `skip(reason)`, or `None` (`skipped`, reason `no result`). Other return values fail with `invalid result`; uncaught exceptions report their type, message and script line.

Amounts must be decimal strings or `Decimal` values (converted to strings); floats fail. Account, destination account, category and Group arguments are slot keys, never database IDs. The worker resolves bindings, validates the shared proposal and transaction schemas, and calls `createTransaction` as the owner. Missing mappings fail with `mapping_missing:<key>`. Date defaults to `receivedAt`; currency uses the existing transaction service's fallback rules. Transfers have no category or Group.

### Helper reference

| Signature | Behavior / example |
|---|---|
| `expense(amount, name, account=None, category=None, group=None, date=None, currency=None, notes=None)` | Expense proposal: `expense("10.50", "Lunch", account="card", category="food")` |
| `income(amount, name, account=None, category=None, group=None, date=None, currency=None, notes=None)` | Income proposal: `income("2000.00", "Payment", account="card")` |
| `transfer(amount, name, account, to_account, date=None, currency=None, destination_amount=None, notes=None)` | Transfer proposal: `transfer("500.00", "Savings", "card", "savings")`; optional destination amount for a different currency |
| `skip(reason)` | Deliberate skip; reason truncated to 200 characters: `skip("promotion")` |
| `amount(s, decimal=".", thousands=",")` | Extracts the first number as a decimal string: `amount("$1,234.50")` → `"1234.50"`; raises `ValueError` if no amount is found |
| `normalize(s)` | Lowercases, strips accents and collapses whitespace: `normalize("  PROMOCIÓN  ")` → `"promocion"` |
| `parse_date(s, fmt)` | Uses `strptime`; returns an ISO date, or datetime when the format includes `%H` or `%I`: `parse_date("13/11/2026", "%d/%m/%Y")` → `"2026-11-13"` |
| `Decimal(value)` | Decimal arithmetic: `Decimal("10.50") + Decimal("2.00")` |
| `print(*args, sep=" ", end="\n")` | Captured stdout, truncated to 4,096 characters |
| `re.search`, `re.match`, `re.fullmatch`, `re.findall`, `re.finditer`, `re.sub`, `re.split`, `re.compile`, `re.escape` | Standard regex signatures; e.g. `re.search(r"\d+", text)`. Flags: `I`, `IGNORECASE`, `M`, `MULTILINE`, `S`, `DOTALL` |

### Plata example

Input: `Compraste $1,234.50 MXN en OXXO con tu tarjeta terminación 1234`

```python
def process(text, ctx):
    t = normalize(text)
    if "aprovecha" in t or "promocion" in t:
        return skip("promotion")
    m = re.search(r"compraste \$([\d,]+\.\d{2}) (\w{3}) en (.+?) con tu tarjeta", t)
    if not m:
        return skip("not a purchase")
    return expense(amount=amount(m.group(1)), currency=m.group(2).upper(),
                   name=m.group(3).upper(), account="card", category="general")
```

With `card` bound to the owner's Plata account and `general` to their category, this creates an expense named `OXXO`, amount `"1234.50"`, currency `MXN`, dated at receive time. `¡Aprovecha 10% de cashback!` is skipped as `promotion`.

## Visual rules (Form ↔ Code)

The saved Python script is the only definition. It is what the Playground and the worker run. Form's rule builder is a view derived from that script:

- **Form → Code:** every rule edit regenerates the script immediately with `generateNotificationCode(rules)` from `@flowledger/shared`. The output is deterministic and canonical.
- **Code → Form:** when Form opens, or when you leave Code after changing the script, `POST /notification-models/parse-rules` parses it in the sandbox with Python's `ast`.
  - **Supported:** if the script is in the supported subset, it returns the rules.
  - **Unsupported:** otherwise it lists each unsupported construct with its line.
  - **Syntax errors:** returned with their line.

  Opening Form never rewrites the script.
- **Unsupported scripts** keep running. Form shows the notice instead of rules. "Replace with visual rules" replaces the whole script only after you confirm.
- **Supported subset:**
  - optional `normalize`;
  - ordered rules, each with contains, not-contains and regex conditions (optionally case-insensitive) joined by all or any;
  - one regex extraction per rule, with a skip reason when it does not match;
  - an action of skip, `expense`, `income` or `transfer`, whose amount and name are fixed values or capture groups, with optional slots, currency, notes and a captured date;
  - a fallback skip reason.

  Comments other than rule labels, and custom formatting, are not kept once you edit rules. Form warns before the first rewrite.

Default rules, which are also the script a new model starts with:

```python
def process(text, ctx):
    t = normalize(text)

    # Purchase
    if "purchase completed for" in t:
        m = re.search(r"\$\s*([\d,]+(?:\.\d{1,2})?)", t)
        if not m:
            return skip("no amount")
        return expense(amount=amount(m.group(1)), name="Purchase completed")

    return skip("not a purchase")
```

`Purchase completed for $150.00` becomes an expense of `150.00` named "Purchase completed" in your default currency, with no account or category.

## Sandbox

Pyodide **314.0.7** runs CPython in a fresh child for each execution, with roughly **2.5–3 s cold start** and no shared script state. Three layers apply:

1. AST validation on save and before execution: maximum 20,000 code characters; rejects imports, classes, global/nonlocal, with, async/await, yield, generator expressions, decorators and match. Names and attributes starting with `_`, frame/code traversal attributes and `format`, `format_map`, `mro` are forbidden. Validation errors include line and column.
2. Restricted builtins and helper namespace. Ordinary collection, numeric and string operations plus `Exception` and `ValueError` are available; `open`, `eval`, `exec`, `getattr` and imports are unavailable to scripts. `re` is a restricted namespace. Bootstrap removes Python-to-JS bridge modules and deletes child `fetch` and `WebSocket` globals.
3. Process isolation: empty environment, no shell, JSON-line stdin/stdout protocol, Node 22 permission model denying file writes, child processes, workers and native addons. Read access is limited to Pyodide and sandbox directories, with a separate `--allow-fs-read=<dir>/*` flag for each. The child shims only `process.binding("constants")` using public `fs.constants`; other bindings throw.

The child uses `--max-old-space-size=128` (128 MB V8 heap) and `--wasm-max-mem-pages=4096` (256 MB WebAssembly linear memory). These are separate limits, not a total RSS cap. The parent kills children after 2 s of script execution following readiness, 15 s total lifetime, or over 64 KB protocol stdout. Resource exhaustion and regex backtracking fail with `resource_limit` or `timeout`. Playground capacity is separate: 2 per API process, 1 per user; busy requests return 503.

**Residual network risk:** Node 22 permissions do not block outbound network. A Python/WebAssembly/JS escape past the first two layers could reach it. An execution service with disabled egress is the upgrade path.

## Queue and concurrency

Each accepted notification is a durable `NotificationRun`; each model has a logical queue in the same table. Workers poll every 2 s. A claim uses one Serializable Prisma transaction to count all processing runs, exclude users at their limit, and select a queued head by lowest user processing count, then lowest model processing count, then oldest head. Within the chosen model, `receivedAt` then `id` give FIFO claim order; concurrent runs can finish out of order. A guarded update sets `processing`, `workerId` and `startedAt`. Serialization conflicts (`P2034`) get at most three attempts. Limits hold across worker processes sharing the database; fairness prevents one user's backlog monopolizing available capacity.

| Variable | Default | Valid values |
|---|---|---|
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_GLOBAL` | `4` | Integer 1–64 |
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_PER_USER` | `2` | Integer 1–64, no greater than global |

Both processes validate their environment at startup. Invalid values or per-user greater than global throw a configuration error and prevent startup; limits are not clamped. Use matching values on all processes. Tune concurrency to host memory and sandbox cold-start cost.

Capacity is a soft cap of **500 queued runs per user** across models, excluding processing runs. At capacity, ingestion returns **429** with **`Retry-After: 60`**; simultaneous count-and-insert requests can slightly exceed the cap. The existing `/v1` per-credential limiter also applies (120/min). Clients should back off on 429 and retry unavailable ingests with a stable idempotency key. Even duplicate requests encounter the capacity check first.

## Lifecycle and recovery

```mermaid
stateDiagram-v2
    [*] --> queued: persisted ingest
    queued --> processing: atomic claim
    processing --> completed: transaction and run commit together
    processing --> skipped: skip / no result / model_inactive
    processing --> failed: script / mapping / validation / internal_error / worker_lost
    processing --> queued: graceful abort before create
    processing --> queued: crypto price unavailable
```

Every terminal update is guarded by run ID, `processing` status and claiming worker ID. Transaction creation and the `completed` update commit together; a guard miss rolls back creation. Unexpected processing failures on a live worker become `failed` / `internal_error`, rather than holding capacity forever. Error reasons are capped at 500 characters; notification text is not logged.

- **Price outage:** when the transaction needs a crypto price that is unavailable, nothing is created and the run goes back to `queued` with the reason. It is claimed again no sooner than 5 minutes after its last attempt, while later runs of the model continue, and fails with that reason once 24 hours have passed since receipt. The rate is the one current at the successful attempt. A coin with no traded pair fails at once.
- **Never started:** queued rows survive crashes and restarts and are claimed when capacity returns.
- **In flight at crash:** never automatically re-executed. Workers heartbeat every 15 s; maintenance runs at startup and every minute. Processing runs without a worker seen within 2 minutes become `failed` / `worker_lost`, with no transaction. A late worker cannot commit through the terminal guard. Lost runs can occupy capacity until recovery. Worker rows unseen for 1 hour are removed.
- **Graceful shutdown:** SIGTERM/SIGINT stop claims, abort executing sandbox children and requeue those runs with cleared ownership/start time. Runs already creating a transaction finish. Shutdown waits at most 10 s, removes the worker row and disconnects Prisma; unfinished processing runs use crash recovery. The worker's 15 s process kill timeout (see [Deployment](../../operations/deployment.md#notification-worker)) allows this drain.

To resend a terminal failure, use a new idempotency key or a new text/time bucket; repeating the old key returns the old run.

## Credit card reminders

The same maintenance timer (startup and every minute) also calls `runCreditCardReminders()` (`notifications/services/creditCardReminders.service.ts`). A failure there is logged by code only and never stops the worker or the other maintenance steps. Notifications use a `(userId, dedupeKey)` unique key with `skipDuplicates`, so several workers or restarts leave one notification per event. It evaluates all configured cards each run; pre-filtering by the date windows is the upgrade path when card counts grow. See [Credit cards](../accounts/credit-cards.md).

## Outcome notifications

Each model has three owner settings, editable in the Form tab (General), `POST`/`PUT /notification-models` and the MCP create/update tools:

| Setting | Default | Outcome |
|---|---|---|
| `notifyOnFailure` | on | run ended `failed`, including `internal_error` and `worker_lost` |
| `notifyOnSuccess` | off | run ended `completed` |
| `notifyOnSkip` | off | run ended `skipped`, which is always intentional (`skip`, no result, model inactive). This includes messages that match no rule, for example after a bank changes its message format; they are always listed in the logs |

Models that existed before these settings got the same defaults. The settings are not script `settings`: publishing, installing and updating from the library neither carry nor overwrite them.

`notifyRunOutcome` (`services/notify.service.ts`) runs after a run is terminal, from the worker and from lost-run recovery, and writes a normal `Notification` row (in-app list, unread badge and browser push). The `(userId, dedupeKey)` unique key, not a prior read, limits them: success and skip use `run:<runId>`; failure uses `run-failed:<modelId>:<hour of finishedAt>`, so there is at most one failure notification per model per clock hour across workers and restarts. Every run stays in the logs, and the failure text says more may be there. Retried deliveries map to the same run. Ingest requests that are rejected create no run and no notification.

The notification names the model and the outcome only, never the captured text, run reason or amounts (push bodies are fixed per type). It opens `/notification-models/:id?tab=logs&run=<runId>`, which filters the owner-scoped logs query by `id` and says when the run is no longer available. A failure to create the notification is logged by error code and never changes the run; a crash between the two writes loses that one notification.

## Retention

Maintenance clears terminal run text 7 days after `finishedAt` and deletes terminal runs after 30 days. Deleting a run never deletes its transaction. Queued and processing runs are never deleted by retention, regardless of age. Deleting a model explicitly cascades its runs, including pending work.

## Ingest contract

`POST /v1/notification-models/:id/notifications` requires an **ingest-only** API key (`Authorization: Bearer fl_...`) owned by the model owner. Read/write keys and OAuth grants do not imply `ingest`; ingest keys cannot access other `/v1` routes. The model must be active.

Send `Content-Type: application/json` and exactly `{"text": "..."}` (1–4,000 characters, no extra fields). Optional `Idempotency-Key` is 1–128 characters. Without it, dedupe uses `sha256(text):floor(receivedAt / 600000)`, unique per model. A retry across a ten-minute boundary can produce another run; dedupe lasts only while the run is retained.

```bash
curl -X POST 'http://127.0.0.1:4000/v1/notification-models/MODEL_ID/notifications' \
  -H 'Authorization: Bearer fl_REPLACE_WITH_INGEST_KEY' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: plata-purchase-001' \
  --data '{"text":"Compraste $1,234.50 MXN en OXXO con tu tarjeta terminación 1234"}'
```

| Status | Meaning |
|---|---|
| `202` | Persisted run: `{ "runId": "...", "status": "queued", "duplicate": false }`; duplicate returns existing status and `duplicate: true`. Acceptance does not mean transaction creation. |
| `400` | Invalid JSON contract or idempotency key |
| `401` | Missing or invalid credential |
| `403` | Credential lacks `ingest` scope |
| `404` | Missing, foreign or inactive model |
| `429` | Queue capacity (`Retry-After: 60`) or `/v1` rate limit |
| `503` | Database/queue unavailable; ingest not acknowledged |

## Archived bindings

A binding must reference an active record of the slot's kind that the owner owns. A binding equal to the stored one for the same slot key and kind may reference a record archived since it was bound, so renaming the model, editing slot labels or resending the stored bindings succeeds on web, REST and MCP; a new or changed binding to an archived record is rejected with 400. The model editor keeps the current archived binding selected and labelled "(archived)" and does not offer other archived records.
