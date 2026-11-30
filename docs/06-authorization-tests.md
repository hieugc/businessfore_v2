# Permissions, validation and test profiles

## Permission layers
Studio roles: Owner, Architect, Analyst, Developer, Reviewer. Generated apps: RBAC + resource permission + tenant/legal-entity scope + optional field-level permissions. Client-side hiding is UX only; server-side policies enforce access.

## Validators
Field/cross-field: FluentValidation. Database uniqueness: pre-check plus DB unique index. Domain invariant: aggregate/policy. External API check: typed HTTP client with resilience. Custom validator: DI-registered extension point, remains separate from generated files. When async checks exist, run `ValidateAsync`.

## Modes
- Simulation: rule expressions on sample fixtures only, not evidence that C# works.
- Unit: NUnit, domain rules.
- Integration: Testcontainers/PostgreSQL and API.
- E2E: Playwright with isolated test services.
- Regression: tests associated with impacted feature IDs.

## Switching
Test profile changes which suites run, never disables production validation or permissions. For each rule, store independent positive/negative/edge expected results, test ID, source reference and Git SHA. Status vocabulary: PASS / FAIL / NOT_EXECUTED / BLOCKED.

## Quality gate before main
No push unless configured required checks pass. Generator must fail closed on missing custom implementations, unknown type, broken migration, denied policy, ambiguous feature mapping or incompatible source reference. Avoid claiming that generated tests prove requirements were correctly elicited.
