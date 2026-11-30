# Dependency-first development and automatic code generation

- **Policy:** Mandatory for new BusinessForge implementation tasks
- **Date:** 2026-11-13
- **Companion:** `AGENTS.md`; `docs/11-resources.md`; `docs/12-oss-first-architecture.md`; `docs/04-generation-msbuild.md`

## Principle

**Describe business → validate/compile into Business IR → generate only what can be generated → build → run independent acceptance tests → review → publish.**

Before implementing any task, complete this mini-design record:

| Field | Required answer |
|---|---|
| Business task / canonical model | Task ID, project, schema/feature IDs |
| Reuse-first evaluation | Framework/package/scaffolder chosen; why it fits; compatible OSS license |
| Input | Business IR, JSON Schema, C# model, OpenAPI, EF model, or acceptance examples |
| Output | Exact generated files/contracts/runtime components |
| Remaining custom work | Business-specific adapters, rules, UI or authorization boundaries |
| Verification | Determinism, ownership, tests, migration/permission boundaries, release checks |
| Dependency scope | Build-time vs runtime; pinned version and transitive license review |

Reject handwritten duplication when a maintained generator can derive the output from a canonical contract. A package that **executes behavior at runtime** is distinct from a generator that **writes source files**; do not claim one is the other.

## Capability matrix

| Capability | Input/source of truth | Reusable tool | Result | Automation | Task |
|---|---|---|---|---|---|
| C# models, DTOs, enums | JSON Schema derived from IR | NJsonSchema.CodeGeneration.CSharp | C# types | Direct generation after adapter | B-01, B-02, B-03 |
| TypeScript interfaces, enums | Same canonical schema | NJsonSchema.CodeGeneration.TypeScript | TS types | Direct generation after adapter | B-01, FE-02 |
| Entity/relationship business model | Versioned project manifest | JSON Schema + BusinessManifestValidator + ModelGen | Validated entities, fields, keys, relationship graph and C#/TS navigation models | Direct validation + deterministic model generation | B-02 |
| Entity/relationship persistence | Business IR → .NET entity model | EF Core + Npgsql; Scriban templates | EF entity config, PK/FK/index mappings | Template/adapter | D-01, D-02 |
| Database schema changes | EF Core model and snapshot | dotnet-ef migrations | C# migration, generated SQL script | Direct generation, **manual approval** | D-03, D-05 |
| CRUD API | C# model + DbContext | ASP.NET Core `dotnet aspnet-codegenerator minimalapi`; scoped templates | Basic endpoints | Official scaffolder for CRUD; customize extension/permission boundaries | BE-02 |
| Business handlers & contracts | Business IR/feature contracts | Scriban + Microsoft DI | Handler interfaces/classes, DTOs, endpoint wiring | Template/adapter | B-04, BE-02, BE-03 |
| Validation | Field constraints/rule metadata | FluentValidation + templates | Validator classes | Template/adapter; async invariants remain custom | B-07, BE-04 |
| State/transition handling | Workflow definition | Stateless + templates | State-machine configuration & typed triggers | Adapter; engine executes at runtime | B-05, BE-05 |
| Auth scaffolding | User and workspace policy | ASP.NET Core Identity scaffolder/Identity APIs | Auth infrastructure | Framework scaffolder/runtime, not automatic custom permissions | F-04 |
| Authorization | Resource/role/tenant metadata | ASP.NET Core policy authorization | Policy registrations, authorization checks | Template/adapter; always add isolation tests | B-06, BE-06 |
| OpenAPI contract | Compiled ASP.NET Core endpoints | Microsoft.AspNetCore.OpenApi + Microsoft.Extensions.ApiDescription.Server | OpenAPI JSON on build | Direct build-time generation | BE-02, FE-02 |
| TypeScript/C# HTTP clients | OpenAPI JSON | NSwag.MSBuild/CLI | Typed fetch C#/TS clients | Direct generation | FE-02, EX-05 |
| React CRUD screens | Refine resources/data provider or API-inferred resource shape | Refine core + `@refinedev/inferencer` | List/Show/Create/Edit proof or copyable components | Experimental inference; custom business UI adapter required | FE-01, FE-03 |
| React forms & filtering | Business IR resource metadata | Refine + form/table integrations + templates | Inputs, tables, filters | Template/configuration | FE-03, FE-04 |
| Entity ↔ DTO mapping | C# type declarations | Mapster | Mapping behavior, optional mapping compilation | Runtime/configuration | BE-02 |
| Background scheduling | GenerationJob execution config | .NET BackgroundService / Quartz.NET | Execution and schedules | Runtime, **not source code generation** | F-06, EX-04 |
| API resilience | External API contract and policy | NSwag + Microsoft.Extensions.Http.Resilience | Typed clients, timeout/retry/circuit breaker policies | Generation + runtime configuration | EX-05 |
| Unit/contract tests | Explicit business acceptance cases + generated feature contract | NUnit or xUnit + templates | Unit test classes/assertions | Template/adapter | T-01, T-02 |
| Database/API integration tests | Business invariants/SQL schema and service contract | Testcontainers for .NET + test templates | Integration suites against PostgreSQL | Template/adapter | T-03 |
| Browser/E2E tests | User journeys & permissions | Playwright + templates | E2E scripts | Template/adapter | T-04 |
| C# symbols/dependency graph | Compiled C# source | Roslyn semantic APIs | Symbol IDs, call/source map, diagnostic metadata | Analysis at build/index time, graph mapping custom | V-01, V-03, V-05 |
| Interactive graph | Graph nodes/edges | @xyflow/react / React Flow | Rendered, interactive graph | Runtime UI, not code generation | V-04 |
| Build trace/metrics/logging | Instrumented services | OpenTelemetry | Telemetry | Runtime, not code generation | F-06 |
| Release output | Verified app source + dependencies | dotnet publish; npm build/Vite | Published .NET directory, static `dist/` | Direct build output | C-04, C-06 |

### Important caveats

1. `NJsonSchema` supports schema→C#/TS code generation. It does not understand multi-project business semantics without BusinessForge's IR adapter.
2. Official ASP.NET Core scaffolding creates **basic** Minimal API CRUD from a model/DbContext, not full business rules. Use as a basis or for comparison, avoiding `--force` overwrite of custom code.
3. `dotnet ef migrations add` is an explicit step after changing the EF model. Ordinary `dotnet build` does **not** create a safe migration automatically. Review/destructive-change approval is mandatory before applying.
4. ASP.NET Core can generate OpenAPI at build time with `Microsoft.Extensions.ApiDescription.Server`; generate typed clients **after** producing a valid contract. Avoid cyclic MSBuild targets.
5. Refine Inferencer is experimental. Use for a proof/initial screen, not as the source of truth for business workflows, security or complex forms.
6. Roslyn incremental source generators are useful when output belongs to a C# compilation; MSBuild/custom external generators fit full application file layouts better. Incremental source generators cannot replace migration governance or React build tooling.
7. Packages that provide runtime behavior (Identity, Mapster, Stateless, Quartz, OpenTelemetry) should not be described as magically generating full business code.

## Canonical input and derived artifacts

For new generated applications, use one canonical versioned Business Definition and typed IR.

```text
business/projects/{project}.json  [currently implemented: basic type/entity manifests]
                 |
                 v
       Business schema validation
                 |
                 v
        Typed Business IR [planned]
              /  |  \
             /   |   \
      JSON Schema  EF model  Feature/workflow graph
         |           |                 |
    NJsonSchema  dotnet-ef / templates  Stateless adapters + tests
         |           |
       C#/TS      Database migrations (approval required)
         |
  Domain/API + business handlers (scaffolding/templates)
         |
       ASP.NET Core OpenAPI at build
         |
        NSwag client
         |
       Refine resources/screens
         |
       Tests + build + ownership audit + publish
```

All derived outputs must embed business feature IDs and/or maintain a source mapping manifest. No duplicate manually maintained API DTO/TS client definitions. Generated and custom files must have non-overlapping ownership.

## MSBuild target contract

### Targets already implemented in `BusinessForge.Build.proj`

```bash
dotnet msbuild BusinessForge.Build.proj -t:GenerateModels
dotnet msbuild BusinessForge.Build.proj -t:FullBuild -p:Configuration=Release
bash scripts/verify.sh
```

These currently generate only C#/TS model proofs and build backend/frontend; they **do not** generate CRUD, migrations, full React screens, business tests or workflows.

### Targets to implement incrementally

```text
ValidateBusiness
  -> CompileBusinessIR
  -> GenerateModels
  -> GenerateBackend
  -> BuildBackend
  -> GenerateOpenApi
  -> GenerateApiClients
  -> GenerateFrontendResources
  -> GenerateTests
  -> BuildFrontend
  -> TestAll
  -> VerifyAll
```

`GenerateMigrations` should be an explicit *separate* approval-gated step, not a side effect of regular compile/build. `PublishRelease` should occur only after verification, using published binaries/static assets. Build/test-time dependencies should not ship unless needed by runtime.

## Coding review policy (mandatory)

- For each change, document **library/tool considered → reuse decision → generated artifacts → custom code justification → tests**.
- Prefer official framework scaffolding/maintained OSS to ad-hoc string concatenation.
- Pin versions in NuGet central package management, dotnet tool manifest, and npm lockfile as appropriate. Validate exact license and transitive dependency set before enabling each package.
- Preserve custom extension files; generated output must be deterministic/idempotent (generate twice without diff).
- Add tests validating business scenarios independently from generated implementation, plus authorization, multi-workspace isolation, migration safety and rollback when relevant.
- Never apply database migrations to production as an automatic consequence of build or publish.
- Do not clone upstream Git repositories to deploy; source references under `.references/` are explicitly excluded from app build and release.
- When no suitable package exists, record the gap and build only the smallest BusinessForge-specific adapter.
- A task can be marked DONE only when generation/build/tests/ownership verification have concrete evidence.

## Official source documents

- [NJsonSchema model generators](https://github.com/RicoSuter/NJsonSchema)
- [ASP.NET Core scaffolder](https://learn.microsoft.com/aspnet/core/fundamentals/tools/dotnet-aspnet-codegenerator?view=aspnetcore-10.0)
- [EF Core migrations](https://learn.microsoft.com/ef/core/managing-schemas/migrations/managing)
- [ASP.NET Core build-time OpenAPI](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/aspnetcore-openapi?view=aspnetcore-10.0)
- [NSwag typed clients](https://github.com/RicoSuter/NSwag)
- [Refine Inferencer](https://refine.dev/core/docs/packages/inferencer/)
- [Roslyn source generators](https://learn.microsoft.com/dotnet/csharp/roslyn-sdk/source-generators-overview)
