# Integrations

How FlowLedger talks to external services. Bank providers go through one adapter abstraction; market-data clients are separate and read-only.

- [Syncfy](syncfy.md): the current bank provider (connection widget, webhooks, availability gate, auto-sync scheduler).
- [Market data](market-data.md): Binance, Frankfurter and Twelve Data.
- [Imported-transaction review](../domains/transactions/imports.md): what happens to provider transactions after they land.

Provider implementations must remain interchangeable. Do not create provider-specific parallel systems: every new integration extends the existing provider architecture below.

## Provider architecture

The generic provider abstraction (adapter contract, registry, generic `/providers/*` and `/providers/webhooks/*` routes) lives on the `accounts` module, since account-provider syncing is what it exists for, not in a standalone `providers` module (`apps/api/src/modules/accounts`). Important files:

- `types/provider.types.ts`
- `utils/providerRegistry.ts`
- `services/providerConnections.*.ts`
- `services/providerWebhooks.service.ts`

The current Syncfy implementation lives in `accounts/providers/syncfy/`: `syncfy.adapter.ts`, `syncfy.client.ts`, `syncfy.webhookSecurity.ts`, `syncfyAutoSyncScheduler.ts` and a `services/` folder split into create, read and update.


## Provider abstraction

FlowLedger uses a `FinancialProviderAdapter` interface (`apps/api/src/modules/accounts/types/provider.types.ts`) that any bank integration must implement. This allows future providers (Plaid, Belvo, MX, open banking APIs) to be added without touching shared business logic.

The adapter defines optional capabilities:

| Capability | Method | Used for |
|---|---|---|
| Institution list | `listInstitutions()` | Show available banks |
| Connector list | `listConnectors()` | Show regional connectors |
| User creation | `createUser()` | Create a provider-side user |
| Session creation | `createSession()` | Get a provider session token |
| Connection flow | `createConnectionFlow()` | Launch the provider widget/OAuth |
| Webhook handling | `handleWebhook()` | Process incoming events |
| Account fetch | `fetchAccounts()` | Pull accounts for a credential |
| Transaction fetch | `fetchTransactions()` | Pull transactions |
| Account normalize | `normalizeAccount()` | Map raw payload to internal type |
| Transaction normalize | `normalizeTransaction()` | Map raw payload to internal type |

Adapters are registered in `providerRegistry.ts`. Currently only `"syncfy"` is registered.
