# BusinessForge — Architecture

## Verified implementation state

- src/BusinessForge.ControlApi contains workspace authentication/authorization, project registry, PostgreSQL metadata/job persistence, artifact storage, generation endpoints and a BackgroundService worker.
- GenerationWorker owns claims, leases, retries, cancellation and stale-attempt fencing. Its current PinnedManifestGenerationExecutor stores the exact manifest as an artifact; it does not yet generate an application.
- tools/BusinessForge.ModelGen validates the v1 manifest with NJsonSchema and custom semantic checks, then emits C#/TypeScript model files. Its current entry point uses JsonDocument and StringBuilder; typed Business IR is still planned.
- BusinessForge.Build.proj currently exposes ValidateBusiness, GenerateModels, BuildBackend, BuildFrontend and FullBuild. It does not yet run the complete business compiler pipeline.
- scripts/new-generated-app.sh scaffolds the CleanArchitecture template but explicitly does not map a business manifest into a complete application.

Do not treat a job/artifact lifecycle test, model-generation proof or successful bootstrap build as proof of full application generation.

## Platform separation

- Control plane: workspace/project registry, authentication, metadata, job APIs and artifact APIs.
- Generation plane: pinned input snapshots, Business IR compiler, Architecture Profile resolver, GenerationPlan compiler, generator adapters, compiler and conformance validation.
- Application plane: independently generated software; each generated project owns its database, frontend, API and workers.
- Publication plane: isolated checkout, diff, quality gate and fast-forward main update.

## Target architecture

```mermaid
flowchart TB
  U["React Studio"] --> API["Control API"]
  API --> DB[("Metadata PostgreSQL")]
  API --> W["GenerationWorker"]
  W --> SNAP["Pinned manifest + profile + toolchain"]
  SNAP --> IR["Typed Business IR"]
  IR --> PROFILE["Architecture Profile validation"]
  PROFILE --> PLAN["Deterministic GenerationPlan"]
  PLAN --> ORCH["Generator Orchestrator"]
  ORCH --> OSS["dotnet templates / NJsonSchema / Scriban / EF Core / NSwag"]
  OSS --> APP["Independent generated application"]
  APP --> BUILD["Release build + tests"]
  BUILD --> ARCH["Architecture conformance"]
  ARCH --> ART["Immutable artifacts"]
  ART --> GH["GitHub main publisher"]
```

## Architecture dimensions

These patterns belong to different dimensions and must not be modeled as mutually exclusive choices:

| Dimension | Options |
|---|---|
| Deployment topology | Modular Monolith / Microservices |
| Application dependency style | Clean Architecture / Hexagonal / Layered |
| Domain modeling | DDD tactical / Transaction Script |
| Code organization | Vertical Slice / Layered |
| API/presentation | Minimal API / MVC / React SPA / MVVM |
| Integration | REST / gRPC / Messaging |
| Use-case organization | CRUD / Command-Query / Workflow |

The first supported profile is Modular Monolith + Clean Architecture + DDD tactical where justified + Vertical Slice + ASP.NET Core Minimal API + EF Core/PostgreSQL + React SPA. Microservices must be decomposed by bounded context and data ownership, not by entity or CRUD endpoint.

## Source ownership and generation rules

- Business manifest and typed IR are the source of truth; generated files are never manually edited.
- GenerationPlan declares every project, reference, output path, owner and generator step.
- All writes occur in per-job staging and use BE-07 ownership, diff and atomic publication.
- Build, tests and architecture conformance are separate gates and reports.
- EF migration generation is reviewable; normal generation must never apply migrations to production.
- GitHub publication is a separate stage and follows main-only, fast-forward policy.

## OSS-first baseline

Reuse NJsonSchema, Scriban, EF Core/Npgsql, dotnet-ef, ASP.NET Core OpenAPI, NSwag, FluentValidation, Stateless, Mapster, Roslyn/MSBuild, Refine, NUnit/xUnit, Testcontainers and Playwright where fit and license-approved. BusinessForge owns the business IR, architecture profile, semantic mapping, safe regeneration, conformance rules and acceptance mapping.

Full implementation contract: [docs/14-architecture-engine-blueprint.md](14-architecture-engine-blueprint.md).
