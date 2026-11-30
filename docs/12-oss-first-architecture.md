# ADR-001 — OSS-first architecture for BusinessForge

- **Status:** Accepted
- **Date:** 2026-11-12
- **Scope:** Backend framework, React CRUD layer, schema/code generation, workflow, tests and observability

## Context

BusinessForge accepts business definitions and produces maintainable .NET and React applications. Its purpose is not to recreate ASP.NET Core, EF Core, a validation framework, a React admin framework, a code generator or a test runner.

The bootstrap currently has a .NET 10 solution, React/Vite Studio, a small custom C#/TypeScript model proof, an MSBuild orchestrator and a pinned CleanArchitecture template. The package/repository selection was incomplete. The current upstream CleanArchitecture dependency set also contains licensing exceptions that must be normalized before generated projects use it.

The requirement is to prefer free/open-source repositories and packages, avoid commercial tools, minimize custom implementation and retain existing code without deleting or replacing it wholesale.

## Decision

### Backend default: CleanArchitecture + permissive packages

Use the pinned CleanArchitecture template as the structural starting point, not as an unreviewed dependency bundle. The template repository is MIT and supplies a useful ASP.NET Core / EF Core / React solution structure.

Compose:
- ASP.NET Core Identity, JWT Bearer and policy authorization.
- EF Core + Npgsql for persistence and migrations.
- FluentValidation for request, field and asynchronous validation.
- Mapster for object mapping.
- Stateless for state-machine execution.
- .NET BackgroundService for worker lifecycle; Quartz.NET only for recurring schedules.
- OpenTelemetry for logs, metrics and traces.
- NSwag for OpenAPI-derived clients.

Do not adopt ABP as the default backend framework. ABP is a legitimate, no-cost open-source alternative with substantial built-in modules, but its core repository is LGPL-3.0, the free plan has tooling/integration limits, ABP Suite is commercial, and the official modern React template is documented as a license-holder capability. Revisit ABP only if the project explicitly accepts LGPL obligations and the React/tooling constraints.

### Frontend default: existing React/Vite + Refine

Use Refine CORE (MIT) for CRUD data hooks, resource patterns, authentication/access-control integration and supported UI bindings. Generate typed API clients from OpenAPI using NSwag. Use React Flow (MIT) for interactive business/code graphs.

Refine is a React framework, not a complete no-code screen generator. BusinessForge still maps business resources, field metadata, custom forms and workflow actions into Refine configuration and components.

### Schema and code generation

Use NJsonSchema (MIT) for JSON Schema parsing, validation and C#/TypeScript generation. Use Scriban (BSD-2-Clause) for source templates and Roslyn (MIT) for C# syntax/semantic analysis and source mapping. Use EF Core migrations for database evolution and NSwag for API clients.

BusinessForge remains responsible for:
1. Business Definition schema and stable IDs.
2. Business Definition → typed Intermediate Representation (IR).
3. Cross-entity/business semantic validation not expressible in JSON Schema.
4. Mapping IR into JSON Schema, EF Core metadata, OpenAPI and Refine resources.
5. Business-specific custom handlers, validators, workflow guards and external API orchestration.
6. Feature/execution graph and click-through mapping to generated/custom source.
7. Safe incremental generation, custom-code ownership and migration approval.
8. Acceptance scenario derivation and generated business tests.
9. GenerationJob state, audit, idempotency, GitHub main update and evidence.

These are the differentiating platform capabilities. Everything else should be reused where fit and license permit.

## Backend comparison

| Criterion | ABP OSS | CleanArchitecture + packages |
|---|---|---|
| License | LGPL-3.0 | MIT template + permissive package choices |
| Identity/permissions/tenancy | Ready-made modules | ASP.NET Core Identity/policies; workspace isolation is custom |
| EF Core | Built-in ABP integration | EF Core + Npgsql |
| Background/audit | Framework modules | BackgroundService/Quartz + OpenTelemetry |
| React | Official modern React UI requires ABP license holder; community package is WIP/LGPL | Refine CORE + OpenAPI client |
| Code generation | ABP Suite is paid | NJsonSchema + Scriban + NSwag + custom adapter |
| Lock-in | Higher framework conventions | Lower; direct Microsoft and OSS packages |
| Default decision | Not selected | Selected |

## Licensing findings to enforce

The CleanArchitecture repository's MIT license does not automatically cover its NuGet dependencies. At the inspected upstream commit, `Directory.Packages.props` references AutoMapper 16.3.0 and MediatR 14.3.0. Current AutoMapper 15+ and MediatR 13+ require a commercial license or the RPL-1.5 reciprocal licensing path. These are not approved for the default permissive-only generated application.

Before `BE-01` uses the template to generate a customer project:
- Replace AutoMapper with Mapster (MIT) or explicit mapping.
- Replace MediatR with direct typed application handlers registered by Microsoft DI; do not pin old MediatR solely to avoid licensing.
- Inspect the exact template output and all transitive dependencies.
- Store direct package versions centrally and preserve npm lockfiles.

LGPL-3.0 is no-cost open source, but is not the same as a permissive MIT/Apache license. The default approved license family is MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC and PostgreSQL License. LGPL requires an explicit review; commercial-key, RPL, GPL/AGPL and non-commercial dependencies are excluded by default.

## MSBuild orchestration

MSBuild coordinates tools; it does not understand business semantics by itself. Planned target flow:

```text
ValidateBusiness
  → CompileBusinessIR
  → GenerateModels (NJsonSchema)
  → GenerateBackend (EF Core + Scriban templates + Roslyn validation)
  → GenerateOpenApi
  → GenerateFrontendClient (NSwag)
  → GenerateFrontendResources (Refine)
  → GenerateTests (NUnit/xUnit + Testcontainers + Playwright)
  → BuildAll
  → TestAll
  → VerifyAll
```

React build/test targets invoke npm scripts. Database migration generation and application require explicit dry-run/approval gates. No target may overwrite custom-owned files.

## Migration plan — preserve existing code

1. Keep current Control API, ModelGen proof, React Studio, project manifests, scripts and CleanArchitecture reference clone unchanged.
2. Record package/license inventory and central pinning policy.
3. In BE-01, add a template normalization step that replaces disallowed generated dependency references in newly created application projects; do not rewrite the BusinessForge bootstrap solution.
4. In B-01, prove Business Definition → NJsonSchema validation/IR adapter against CRM, HRM and Inventory.
5. In generator phases, adopt NJsonSchema, Scriban, EF Core and NSwag incrementally behind tests; keep current ModelGen until parity is demonstrated.
6. In FE-01/FE-03, integrate Refine into existing React Studio without replacing custom Studio navigation or screens.
7. In V-04, integrate React Flow for graph canvas only; keep graph semantics and source linking in BusinessForge.
8. Add dependency/license verification to CI before generated projects can be marked production-ready.

## Consequences

Positive:
- Reuses mature packages for identity, ORM, validation, schema generation, API clients, UI CRUD, workflow, testing and telemetry.
- Reduces custom code to business-specific adapters and platform differentiators.
- Avoids commercial generator dependencies and unnecessary framework lock-in.

Trade-offs:
- CleanArchitecture requires BusinessForge to compose workspace tenancy and some infrastructure.
- The template must be normalized for current MediatR/AutoMapper licensing.
- No single OSS package converts arbitrary business prose into a correct production application; the Business Definition and IR compiler remain custom.
- Package and transitive license auditing becomes a release gate.

## Source references

- [ABP Framework](https://github.com/abpframework/abp) — LGPL-3.0.
- [ABP pricing](https://abp.io/pricing) and [ABP FAQ](https://abp.io/faq).
- [ABP React UI documentation](https://abp.io/docs/latest/framework/ui/react).
- [CleanArchitecture](https://github.com/jasontaylordev/CleanArchitecture) — MIT.
- [CleanArchitecture current package manifest](https://github.com/jasontaylordev/CleanArchitecture/blob/main/Directory.Packages.props).
- [MediatR licensing FAQ](https://luckypennysoftware.com/faq) and [AutoMapper licensing](https://docs.automapper.io/en/latest/License-configuration.html).
- [NJsonSchema](https://github.com/RicoSuter/NJsonSchema), [Scriban](https://github.com/scriban/scriban), [Roslyn](https://github.com/dotnet/roslyn).
- [Refine](https://github.com/refinedev/refine), [React Flow](https://github.com/xyflow/xyflow), [NSwag](https://github.com/RicoSuter/NSwag).
- [FluentValidation](https://github.com/FluentValidation/FluentValidation), [Mapster](https://github.com/MapsterMapper/Mapster), [Stateless](https://github.com/dotnet-state-machine/stateless).
- [Quartz.NET](https://github.com/quartznet/quartznet), [OpenTelemetry .NET](https://github.com/open-telemetry/opentelemetry-dotnet), [Testcontainers](https://github.com/testcontainers/testcontainers-dotnet), [Playwright](https://github.com/microsoft/playwright).
