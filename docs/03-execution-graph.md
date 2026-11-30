# Business execution graph

## Step types
- `CallFeature`: invoke a reusable typed feature contract, scope/authorization propagated explicitly.
- `CallMethod`: DI-injected domain/application service call; custom code resides in separate class.
- `Await`: call async method and await in request; cancellation token flows through.
- `Parallel`: `Task.WhenAll` for independent reads; enforce concurrency/resource limits.
- `BackgroundJob`: durable job queue with stable job ID, retry, dead-letter, idempotency.
- `ExternalApi`: typed HttpClient, auth secret, timeout, retry (only safe/idempotent requests).
- `CustomValidator`: FluentValidation or business policy; no silent bypass.
- `Persistence`: EF Core transaction boundaries, optimistic concurrency, durable event outbox when required.

## Example CRM AssignLead
Authorize `Lead.Assign` and tenant scope → validate field + custom policy → invoke reusable `EnsureLeadAssignable` → await HRM status client → update assignment and persist with outbox event → return 200 after commit. Separate worker reads outbox and sends notification; notification failure does not retroactively roll back assigned Lead.

## Operational invariants
Never equate async with background. A transaction cannot cover a remote HTTP service. Use outbox for durable events and compensation for distributed failures. Retries of commands must use an idempotency key; job consumers should tolerate duplicates. Cross-tenant access is checked on the backend. Test lost responses, timeout, duplicate delivery and concurrent requests.

## Package choices
`System.Threading.Tasks`, DI, HttpClientFactory and .NET resilience are built in. Add Stateless for state machine, FluentValidation for validators. For basic persistent jobs evaluate Hangfire; for durable messaging/outbox evaluate MassTransit. Do not enable both in a generated app by default.
