# BusinessForge — Roadmap (74 development tasks + 9 bootstrap tasks)

> Status is controlled by python3 tasks/scripts/taskctl.py. Tasks default to TODO unless execution evidence exists.

| Phase | Focus | Tasks | DONE | IN_PROGRESS | TODO |
|---|---|---:|---:|---:|---:|
| P0 | Foundation | 7 | 7 | 0 | 0 |
| P1 | Universal Business Schema | 8 | 8 | 0 | 0 |
| P2 | Database Generator | 5 | 5 | 0 | 0 |
| P3 | Backend Generator | 7 | 7 | 0 | 0 |
| AR | Architecture Engine and Compiler | 5 | 5 | 0 | 0 |
| P4 | Frontend Generator | 5 | 5 | 0 | 0 |
| P5 | Business Studio | 6 | 6 | 0 | 0 |
| P6 | Visualization | 5 | 5 | 0 | 0 |
| P7 | Test Engine | 6 | 6 | 0 | 0 |
| P8 | GitHub Integration | 7 | 7 | 0 | 0 |
| P9 | CLI, Demo, MCP and Release | 6 | 6 | 0 | 0 |
| EX | Execution Graph Extensions | 7 | 7 | 0 | 0 |
| BOOT | Bootstrap Operations | 9 | 9 | 0 | 0 |
| AF | Application Factory & Visual Flow Export | 6 | 6 | 0 | 0 |
| **Total** | | **89** | **89** | **0** | **0** |

[Architecture Engine blueprint](../docs/14-architecture-engine-blueprint.md) · [Superpowers execution plan](../docs/superpowers/README.md)

## Detailed task register

### P0 — Foundation

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [F-01](../docs/merlin/tasks/F-01.md) | Khởi tạo solution .NET và React Studio | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-02](../docs/merlin/tasks/F-02.md) | Pin version template và các package | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-03](../docs/merlin/tasks/F-03.md) | Project registry, isolation và project settings | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-04](../docs/merlin/tasks/F-04.md) | Workspace auth và role permissions | DONE | Use ASP.NET Core Identity/JWT Bearer and policy-based authorization; add workspace membership, tenant/resource scope and isolation tests. Do not add ABP dependency in the default stack. |
| [F-05](../docs/merlin/tasks/F-05.md) | Metadata DB và generation job registry | DONE | Use EF Core + Npgsql/PostgreSQL for metadata and GenerationJob persistence; migrations, transactions, uniqueness/claim concurrency tests; keep business manifests as versioned project artifacts. |
| [F-06](../docs/merlin/tasks/F-06.md) | CI, logging, worker runtime | DONE | Use .NET BackgroundService/HostedService for worker execution, OpenTelemetry for observability and Quartz.NET only where recurring schedules are required; prove cancellation, retries, shutdown and idempotency. |
| [F-07](../docs/merlin/tasks/F-07.md) | OSS-first architecture, repository and license decision | DONE | Committed ADR and package/license matrix; compared ABP OSS against CleanArchitecture + permissive packages; recorded reusable components, custom adapters, license exclusions and migration plan. No existing production source or dependencies removed. |

### P1 — Universal Business Schema

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [B-01](../docs/merlin/tasks/B-01.md) | Parser DSL, schema validator và contract tests | DONE | Use NJsonSchema for JSON Schema parsing/validation/code generation where applicable; custom code is limited to Business Definition → normalized schema/IR adapter and semantic cross-reference validation. |
| [B-02](../docs/merlin/tasks/B-02.md) | Entities, fields, datatypes, relationships | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-03](../docs/merlin/tasks/B-03.md) | Status representations: enum/constants/struct/class/lookup | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-04](../docs/merlin/tasks/B-04.md) | CRUD và feature input/output contracts | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-05](../docs/merlin/tasks/B-05.md) | Workflow/transitions/errors | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-06](../docs/merlin/tasks/B-06.md) | Roles/permissions/scopes | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-07](../docs/merlin/tasks/B-07.md) | Field/database/business validators | DONE | Use FluentValidation for field, request and asynchronous business validation; BusinessForge owns rule metadata, validator composition and generated test cases. |
| [B-08](../docs/merlin/tasks/B-08.md) | IR, revisioning, stable IDs, typed diff | DONE | Typed canonical Business IR covers status, feature, workflow, permission and validation contracts; stable IDs, immutable revisions and typed diff are deterministic. See docs/14-architecture-engine-blueprint.md. |

### P2 — Database Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [D-01](../docs/merlin/tasks/D-01.md) | IR to EF Core entity model | DONE | Use EF Core entity configuration and Npgsql provider; custom adapter maps Business IR to EF metadata without building a custom ORM. |
| [D-02](../docs/merlin/tasks/D-02.md) | PK/FK/index/constraints generation | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [D-03](../docs/merlin/tasks/D-03.md) | Schema diff và migrations | DONE | Use EF Core migrations/dotnet-ef; custom logic computes safe business-schema diffs, approval gates and rollback/compatibility checks. |
| [D-04](../docs/merlin/tasks/D-04.md) | Seed data và demo fixtures | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [D-05](../docs/merlin/tasks/D-05.md) | Migration safety/dry-run approval | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P3 — Backend Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [BE-01](../docs/merlin/tasks/BE-01.md) | Clean Architecture project scaffolding | DONE | Reuse pinned CleanArchitecture MIT structure/template. Before generation, replace current upstream AutoMapper >=15 and MediatR >=13 dependencies (commercial/RPL path) with Mapster and direct DI handlers, or record explicit license approval. Preserve existing custom code and generated ownership boundaries. |
| [BE-02](../docs/merlin/tasks/BE-02.md) | CRUD commands/queries/DTOs/endpoints | DONE | Generate CRUD contracts/handlers/endpoints using ASP.NET Core + EF Core + DI; no MediatR dependency required. Reuse NSwag/OpenAPI for downstream client generation. |
| [BE-03](../docs/merlin/tasks/BE-03.md) | Business action custom API/handler extension | DONE | Use typed handler interfaces registered through Microsoft DI; only custom business orchestration and extension contracts are generated by BusinessForge. |
| [BE-04](../docs/merlin/tasks/BE-04.md) | Business validations và domain invariants | DONE | Use FluentValidation for validators and async external checks; custom domain invariants remain explicit domain logic with independently generated tests. |
| [BE-05](../docs/merlin/tasks/BE-05.md) | Workflow to typed C# state transitions | DONE | Use Stateless for state/trigger/guard/entry-exit behavior and graph export; custom adapter maps BusinessForge workflow definitions to typed state machine configuration. |
| [BE-06](../docs/merlin/tasks/BE-06.md) | Authorization and resource scope policies | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [BE-07](../docs/merlin/tasks/BE-07.md) | Incremental generation, custom code ownership | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### AR — Architecture Engine and Compiler

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [AR-01](../docs/merlin/tasks/AR-01.md) | Architecture Profile contract and capability catalog | DONE | Versioned profile schema/catalog, explicit project settings selection, legacy settings migration, immutable profile snapshot and digest pinned to GenerationJob; unsupported combinations fail closed. |
| [AR-02](../docs/merlin/tasks/AR-02.md) | Compile Business IR into a deterministic GenerationPlan | DONE | Pure compiler maps typed IR + exact profile + pinned toolchain into immutable project graph, output ownership and generator DAG; same inputs yield byte-identical plan digest. |
| [AR-03](../docs/merlin/tasks/AR-03.md) | OSS-first generator adapter registry and orchestration | DONE | Deterministic adapter DAG execution in per-job staging; reuse dotnet templates, NJsonSchema, Scriban, EF Core/dotnet-ef and NSwag; enforce output declarations, process safety, license policy and BE-07 ownership. |
| [AR-04](../docs/merlin/tasks/AR-04.md) | Architecture conformance and generated-project validation | DONE | Release build and architecture conformance are separate reports; validate project reference direction, namespace/layout, forbidden dependencies and bounded-context isolation using MSBuild/Roslyn. |
| [AR-05](../docs/merlin/tasks/AR-05.md) | Connect application-generation pipeline to GenerationWorker | DONE | Replace manifest-only executor with a real IGenerationExecutor implementation; generate, Release-build, conformance-check and store immutable application/report artifacts while preserving leases, fencing, idempotency and workspace isolation. |

### P4 — Frontend Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [FE-01](../docs/merlin/tasks/FE-01.md) | React template with routing and layouts | DONE | Keep React/Vite base; evaluate Refine MIT for CRUD/admin resources rather than building list/form/filter/pagination state from scratch. |
| [FE-02](../docs/merlin/tasks/FE-02.md) | OpenAPI TypeScript client generation | DONE | Generate TypeScript clients from ASP.NET Core OpenAPI using NSwag; do not hand-maintain duplicate API client types. |
| [FE-03](../docs/merlin/tasks/FE-03.md) | CRUD List/Create/Edit/Detail templates | DONE | Reuse Refine MIT hooks/components/data-provider patterns for List/Create/Edit/Show; custom code maps Business IR to resource metadata and bespoke screens. |
| [FE-04](../docs/merlin/tasks/FE-04.md) | Role-based navigation and workflow actions | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [FE-05](../docs/merlin/tasks/FE-05.md) | Custom UI extensions, regenerate protection | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P5 — Business Studio

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [ST-01](../docs/merlin/tasks/ST-01.md) | Multi-project dashboard and repository binding | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-02](../docs/merlin/tasks/ST-02.md) | Entity/field/relation graphical editor | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-03](../docs/merlin/tasks/ST-03.md) | Feature and Business Rule editor | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-04](../docs/merlin/tasks/ST-04.md) | API and validation designer | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-05](../docs/merlin/tasks/ST-05.md) | Permissions and revision diff reviewer | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-06](../docs/merlin/tasks/ST-06.md) | Code explorer and build/test result views | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P6 — Visualization

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [V-01](../docs/merlin/tasks/V-01.md) | MSBuild/Roslyn C# symbol index | DONE | Use Roslyn syntax/semantic APIs and MSBuild project evaluation for symbol/source spans; custom code maps symbols to stable business feature IDs. |
| [V-02](../docs/merlin/tasks/V-02.md) | React/TypeScript source mapping | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [V-03](../docs/merlin/tasks/V-03.md) | Unified business-to-code graph | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [V-04](../docs/merlin/tasks/V-04.md) | React Flow, ERD, Mermaid sequence views | DONE | Use @xyflow/react (React Flow, MIT) for canvas interaction; custom code supplies business nodes, call edges, sequence data and source navigation. |
| [V-05](../docs/merlin/tasks/V-05.md) | Click to source and impact analysis | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P7 — Test Engine

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [T-01](../docs/merlin/tasks/T-01.md) | Rule Test Case Designer + simulation | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [T-02](../docs/merlin/tasks/T-02.md) | Generate NUnit domain/unit tests | DONE | Use NUnit (MIT) already present in the CleanArchitecture template or xUnit (Apache-2.0); generator emits test cases from explicit business acceptance scenarios, not implementation-only assumptions. |
| [T-03](../docs/merlin/tasks/T-03.md) | Testcontainers PostgreSQL integration | DONE | Use Testcontainers for .NET (MIT) with PostgreSQL container; custom tests cover migration, tenant isolation, job concurrency and persistence semantics. |
| [T-04](../docs/merlin/tasks/T-04.md) | Playwright end-to-end tests | DONE | Use Microsoft Playwright (Apache-2.0) for browser E2E; custom tests cover generated CRUD/workflow/permission journeys. |
| [T-05](../docs/merlin/tasks/T-05.md) | Test profile switching and quality gates | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [T-06](../docs/merlin/tasks/T-06.md) | Regression, concurrency and regen tests | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P8 — GitHub Integration

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [G-01](../docs/merlin/tasks/G-01.md) | GitHub App connections and scoped tokens | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-02](../docs/merlin/tasks/G-02.md) | Project-to-repository mapping | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-03](../docs/merlin/tasks/G-03.md) | Fetch main and generation job lock | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-04](../docs/merlin/tasks/G-04.md) | Isolated snapshot generation from main | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-05](../docs/merlin/tasks/G-05.md) | Generation ID, commit and audit metadata | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-06](../docs/merlin/tasks/G-06.md) | Push main fast-forward only, conflict handling | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-07](../docs/merlin/tasks/G-07.md) | Remote SHA verification/retry/status | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P9 — CLI, Demo, MCP and Release

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [C-01](../docs/merlin/tasks/C-01.md) | CLI create/import multiple projects | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-02](../docs/merlin/tasks/C-02.md) | CLI generate/diff/apply | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-03](../docs/merlin/tasks/C-03.md) | CLI build and test | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-04](../docs/merlin/tasks/C-04.md) | Aspire demo, seed and artifacts | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-05](../docs/merlin/tasks/C-05.md) | MacbookLocal MCP adapter | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-06](../docs/merlin/tasks/C-06.md) | Acceptance tests across CRM, Inventory, HRM and release | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### EX — Execution Graph Extensions

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [EX-01](../docs/merlin/tasks/EX-01.md) | Reusable feature/method registry | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-02](../docs/merlin/tasks/EX-02.md) | Execution graph DSL/dependency validation | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-03](../docs/merlin/tasks/EX-03.md) | Async/await/parallel C# mapping | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-04](../docs/merlin/tasks/EX-04.md) | Durable background jobs and scheduling | DONE | Use .NET BackgroundService for execution and Quartz.NET (Apache-2.0) only for durable schedules; GenerationJob status/audit/idempotency remain explicit BusinessForge domain data. |
| [EX-05](../docs/merlin/tasks/EX-05.md) | Typed external API client/resilience policies | DONE | Use Microsoft.Extensions.Http.Resilience for retry/circuit-breaker/timeout policies and typed HttpClient; custom adapter maps per-business API policies and secrets references. |
| [EX-06](../docs/merlin/tasks/EX-06.md) | Custom handler/validator registry | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-07](../docs/merlin/tasks/EX-07.md) | Outbox/idempotency/execution trace tests | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### BOOT — Bootstrap Operations

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [BOOT-01](../docs/merlin/tasks/BOOT-01.md) | Clone reference repositories | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-02](../docs/merlin/tasks/BOOT-02.md) | Create source workspace skeleton | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-03](../docs/merlin/tasks/BOOT-03.md) | Link an existing external project | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-04](../docs/merlin/tasks/BOOT-04.md) | Package task registry and roadmap | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-05](../docs/merlin/tasks/BOOT-05.md) | Package documentation | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-06](../docs/merlin/tasks/BOOT-06.md) | Write model generator and MSBuild target | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-07](../docs/merlin/tasks/BOOT-07.md) | Implement task status CLI | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-08](../docs/merlin/tasks/BOOT-08.md) | Initialize GitHub remote | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-09](../docs/merlin/tasks/BOOT-09.md) | Push initial source to main | DONE | Review actual execution result; do not mark DONE without evidence |

### AF — Application Factory & Visual Flow Export

| ID | Task | Status | Acceptance |
|---|---|---|---|
| AF-01 | Operator Registry & Extended BusinessFlow Schema | DONE | Operator Registry covers Control Flow (switch, forEach, while, parallel, merge, delay, subflow), Data Ops (variable, transform), Business Ops (execution, stateTransition, notification), Validation, and Error Handling (tryCatch) with deterministic validation & simulation. |
| AF-02 | React Flow (@xyflow/react) Visual Business Logic Designer & NL Flow Draft | DONE | FlowBuilderView uses @xyflow/react with minimap, zoom/pan, categorized Operator Registry palette, multi-port edge wiring, NL-to-Flow draft generator, and live simulation trace highlighting. |
| AF-03 | Multi-Profile Architecture & Source Structure Designer | DONE | Supports 5 Architecture Profiles (Modular Monolith Clean DDD, Clean Layered, Hexagonal Ports & Adapters, Microservices Event-Driven, Simple Monolith) with live Source Tree & file ownership preview. |
| AF-04 | Elsa Workflows Adapter & Complete .NET/React Application Scaffold Emitters | DONE | Emits Elsa Workflows 3.x JSON definitions + C# Custom Activities alongside runnable .NET (.slnx, .csproj, Program.cs, appsettings.json) and React+Vite (package.json, vite.config.ts, App.tsx) + Docker Compose files. |
| AF-05 | Standalone Application Packager & ZIP Export Endpoint + Studio Action | DONE | Authenticated GET /api/projects/:projectId/export.zip and /api/generation-jobs/:jobId/export.zip package full standalone app into deterministic ZIP archive downloadable directly from Studio. |
| AF-06 | End-to-End Application Factory Verification & Regression Tests | DONE | Automated tests verify all new Flow operators, Elsa JSON generation, multi-profile conformance, source tree preview, NL-to-Flow draft API, ZIP archive contents, TypeScript build/lint, and full test suite. |

## Update and inspect

```bash
python3 tasks/scripts/taskctl.py summary
python3 tasks/scripts/taskctl.py list --phase AR
python3 tasks/scripts/taskctl.py show AR-01
python3 tasks/scripts/taskctl.py set AR-01 IN_PROGRESS
```

Use DONE only after dependencies and acceptance evidence are verified and committed. The CLI enforces declared dependencies when transitioning to DONE.
