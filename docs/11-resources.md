# Open-source resources and dependency/license matrix

## Audited dependency provenance

`config/dependency-policy.json` is the authoritative direct-package decision register: exact ecosystem/version, resolved license, runtime/development/test/build scope, approval, and rationale. The starter template `Clean.Architecture.Solution.Template@10.8.0` is pinned in `scripts/init.sh` and separately marked as scaffolding-time only. Run `python3 scripts/audit_dependencies.py --report` for a JSON inventory of direct decisions and resolved NuGet/npm licenses; `scripts/verify.sh` enforces the audit. It detects manifest/policy drift, unapproved direct packages, unknown/disallowed resolved licenses, stale exceptions and template-pin drift.

The sole non-permissive resolved license exception is `caniuse-lite@1.0.30001826` (`CC-BY-4.0`), a transitive browser-compatibility dataset used by Browserslist in Studio tooling, not executable application code. It has a package+version-scoped rationale and upstream license URL in the policy; CC-BY is not part of the general software-license allowlist. Legacy NuGet license URL mappings are similarly restricted to exact package, version and nuspec URL.

Review date: 2026-11-12. This is an architecture baseline, not a lockfile. Pin exact versions only after .NET 10 / Node 22 compatibility, security advisories and transitive licenses are checked.

## Backend architecture comparison

| Dimension | ABP Framework — Open Source | CleanArchitecture + packages |
|---|---|---|
| Upstream | [abpframework/abp](https://github.com/abpframework/abp) | [jasontaylordev/CleanArchitecture](https://github.com/jasontaylordev/CleanArchitecture) |
| Project license | LGPL-3.0 | MIT template |
| Cost | Free Open-source plan for core/basic modules | Free template and selected OSS packages |
| Architecture | Full modular framework, DDD, multi-tenancy and cross-cutting infrastructure | Reference solution structure; choose and compose packages |
| Identity/permissions | Ready-made open-source modules | ASP.NET Core Identity + policy authorization; workspace-specific scope is custom |
| Tenant isolation | First-class framework support | Implement workspace resolver, query filters and tests |
| Persistence | ABP EF Core integration | EF Core + Npgsql |
| Jobs/audit | Framework modules available | BackgroundService/Quartz + OpenTelemetry; domain job registry remains custom |
| React | Official modern React template is documented for ABP license holders; community abpjs React repo is WIP/LGPL | Existing React/Vite + Refine; direct REST/OpenAPI integration |
| Code generation | ABP Suite is commercial; free plan has tooling/integration limits | Compose NJsonSchema, NSwag, Refine and templates; adapter remains custom |
| Fit | Strong if LGPL is accepted and free-plan/tooling limits fit | **Selected default** for a free, permissively licensed React-first platform |

ABP is genuinely free/open source at the core, but its repository is LGPL-3.0. The official pricing page places ABP Suite and professional tooling/modules in paid plans; the free plan lists limits for module/package integrations and solution runner. Official React UI docs describe the modern React template as a license-holder capability. A separate community React implementation exists, but is marked work-in-progress and LGPL-3.0. ABP remains a valid alternative if those trade-offs are explicitly accepted; it is not the default baseline.

## Selected reusable components

| Capability | Reuse this repository/package | License | Reuse vs. BusinessForge-owned work |
|---|---|---|---|
| Backend solution structure | [CleanArchitecture](https://github.com/jasontaylordev/CleanArchitecture); `Clean.Architecture.Solution.Template` | MIT (template repo) | Reuse layers, project references, test and hosting structure. Audit every generated dependency separately. |
| Authentication | `Microsoft.AspNetCore.Identity.EntityFrameworkCore`, `Microsoft.AspNetCore.Authentication.JwtBearer`, ASP.NET Core authorization | MIT | Reuse identity, JWT validation and policy engine; implement workspace membership, tenant resolution and resource scope. |
| ORM and migrations | [EF Core](https://github.com/dotnet/efcore); `Microsoft.EntityFrameworkCore.*` | MIT | Reuse DbContext, mapping, change tracking, migrations and provider abstraction; map Business IR to EF metadata. |
| PostgreSQL | [Npgsql](https://github.com/npgsql/efcore.pg); `Npgsql.EntityFrameworkCore.PostgreSQL` | PostgreSQL License | Reuse driver/provider and PostgreSQL-specific features; own project metadata and job schema. |
| Validation | [FluentValidation](https://github.com/FluentValidation/FluentValidation); `FluentValidation.DependencyInjectionExtensions` | Apache-2.0 | Reuse fluent, conditional and async validators; own rule metadata, composition and test-case generation. |
| Object mapping | [Mapster](https://github.com/MapsterMapper/Mapster); `Mapster` | MIT | Reuse mapping engine; own mappings between generated domain, DTO and API contracts. |
| JSON Schema parse/validate/codegen | [NJsonSchema](https://github.com/RicoSuter/NJsonSchema); `NJsonSchema`, `NJsonSchema.CodeGeneration.CSharp`, `NJsonSchema.CodeGeneration.TypeScript` | MIT | Reuse schema reader, validator and C#/TS generation; own Business Definition → JSON Schema/IR adapter and semantic validation. |
| Source templates | [Scriban](https://github.com/scriban/scriban); `Scriban` | BSD-2-Clause | Reuse safe text-template engine; own business-specific templates and deterministic output manifest. |
| C# source analysis | [Roslyn](https://github.com/dotnet/roslyn); `Microsoft.CodeAnalysis.CSharp` | MIT | Reuse syntax trees, symbols, semantic model and source spans; own business-feature-to-symbol graph. |
| OpenAPI and client generation | [NSwag](https://github.com/RicoSuter/NSwag); `NSwag.MSBuild` / NSwag CLI | MIT | Reuse OpenAPI and TypeScript client generation; own Business API metadata → endpoint/contract mapping. |
| React CRUD | [Refine](https://github.com/refinedev/refine); `@refinedev/core` and selected providers/UI bindings | MIT | Reuse data hooks, CRUD patterns, auth/access-control providers and UI integrations; own resource metadata, custom forms and business-specific screens. Refine is not a complete no-code visual builder. |
| Interactive graph | [React Flow](https://github.com/xyflow/xyflow); `@xyflow/react` | MIT | Reuse canvas, zoom, pan, node/edge selection and interactions; own business graph data, layout semantics and click-to-source navigation. |
| Workflow state machine | [Stateless](https://github.com/dotnet-state-machine/stateless); `Stateless` | Apache-2.0 | Reuse state/trigger/guard/entry-exit execution and graph export; own workflow definition mapping and persistence. |
| Background execution | .NET `Microsoft.Extensions.Hosting` / `BackgroundService` | MIT (.NET runtime repo) | Reuse host lifecycle, dependency injection and cancellation; own durable generation-job state, claiming, idempotency and audit. |
| Recurring scheduling | [Quartz.NET](https://github.com/quartznet/quartznet); `Quartz`, `Quartz.Extensions.Hosting` | Apache-2.0 | Use only when recurring/cron schedules are required; scheduler storage is not the BusinessForge GenerationJob domain registry. |
| HTTP resilience | `Microsoft.Extensions.Http.Resilience` | MIT | Reuse timeout, retry, circuit breaker and rate-limit integration; own per-integration business policy configuration. |
| Observability | [OpenTelemetry .NET](https://github.com/open-telemetry/opentelemetry-dotnet); hosting, ASP.NET Core, HTTP and OTLP packages | Apache-2.0 | Reuse logs/metrics/traces instrumentation/exporters; define BusinessForge correlation attributes and dashboards. |
| Unit tests | [NUnit](https://github.com/nunit/nunit) or [xUnit](https://github.com/xunit/xunit) | MIT / Apache-2.0 | Reuse test runner/assertion ecosystem; generate business acceptance tests from explicit rules and scenarios. Keep one default framework per generated project. |
| Database integration tests | [Testcontainers for .NET](https://github.com/testcontainers/testcontainers-dotnet); PostgreSQL module | MIT | Reuse ephemeral real PostgreSQL containers; own migration, tenant and concurrency scenarios. |
| Browser E2E | [Playwright](https://github.com/microsoft/playwright); `Microsoft.Playwright` | Apache-2.0 | Reuse browser automation; own generated application journeys and acceptance assertions. |
| Frontend unit tests | [Vitest](https://github.com/vitest-dev/vitest); `vitest` | MIT | Reuse runner; own tests for generated resources/forms and business-specific behavior. |
| Message broker (optional later) | [MassTransit](https://github.com/MassTransit/MassTransit) | Apache-2.0 (current upstream repository) | Do not add for the first worker. Adopt only when broker-based cross-process messaging is required. |

## License exceptions and exclusions

- **ABP Framework:** no-cost open-source core, but LGPL-3.0. Requires a conscious LGPL review; not selected as default. ABP Suite and professional modules/tooling are commercial.
- **MediatR 13+ and AutoMapper 15+:** current releases use commercial licensing or the RPL-1.5 reciprocal path. The inspected CleanArchitecture upstream package manifest currently references MediatR 14.3.0 and AutoMapper 16.3.0. Do not pull these into generated projects under the default permissive-only policy. Use direct typed handlers registered by Microsoft DI and Mapster instead. Older versions retain older OSS terms but are not the recommended route because they do not receive current updates.
- **Hangfire:** LGPL-3.0 or commercial licensing; not in the default stack. Prefer built-in BackgroundService and Quartz.NET when scheduling is needed.
- Avoid GPL/AGPL, RPL, non-commercial and packages requiring a paid license key in the default generated application unless a task explicitly records an approved exception.

## Clone and package policy

- Keep upstream reference clones under ignored `.references/`; do not vendor full repositories into BusinessForge source.
- Prefer official NuGet/npm packages over copying upstream implementation.
- Pin direct and transitive versions; keep `Directory.Packages.props` and npm lockfiles in sync.
- Record package name, repository, license, version, purpose and runtime/build-time scope.
- Recheck actual package metadata and transitive licenses whenever upgrading a template or package.
- Do not add every candidate at bootstrap. Install a dependency only when the corresponding task is implemented and tested.
