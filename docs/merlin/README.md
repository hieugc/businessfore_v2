# BusinessForge — Merlin handoff

**Điểm bắt đầu:** F-01–F-07 và B-01–B-07 đã DONE. Đang triển khai **B-08** (canonical Business IR, revisioning, stable IDs, typed diff), sau đó tiếp tục Architecture Engine và các emitter.

## Progress snapshot

| Metric | Current |
|---|---:|
| Total tasks | 83 |
| DONE | 22 |
| IN_PROGRESS | 1 |
| TODO | 60 |
| BLOCKED | 0 |
| Product tasks | 74 |
| Product tasks DONE | 14 |
| Bootstrap tasks | 9 |

Progress is task-count progress, not engineering-effort estimation. tasks/tasks.json is the status source of truth.

## Verified implementation baseline

- F-04: workspace authentication, role authorization, membership validation and isolation tests are complete.
- F-05: PostgreSQL job registry, idempotency, pinned manifest snapshot, artifact storage and hash verification are complete.
- F-06: worker leases, renewal, retry/fencing, cancellation and telemetry are complete.
- F-07: OSS-first architecture decision and dependency/license audit are complete.
- B-01–B-07: typed status, feature, workflow, permission and validation contracts are complete; integrated Release verification passed (Actions `44873551666`, SHA `cea5f64e1c15f229717b6fe6977d995630330f74`).
- B-08 is IN_PROGRESS: canonical typed IR, immutable project revisions and stable-ID diff are not yet implemented.
- ModelGen still reads manifest JSON and emits C#/TypeScript model files; typed canonical IR is not complete.
- PinnedManifestGenerationExecutor currently stores manifest.json only. It does not generate a backend/frontend application.
- scripts/new-generated-app.sh scaffolds CleanArchitecture but does not map the manifest into a complete application.

Do not redo completed foundation tasks without regression evidence. Do not treat job lifecycle, model generation or bootstrap build as full application generation.

## Architecture blueprint

Read [Architecture Engine & Compiler Blueprint](../14-architecture-engine-blueprint.md) before changing architecture or generator ownership. It separates deployment topology, application dependency style, domain modeling, code organization and presentation. The first supported profile is Modular Monolith + Clean Architecture + DDD tactical where justified + Vertical Slice + Minimal API + EF Core/PostgreSQL + React SPA.

## Recommended execution order

1. B-03 → B-04 → B-05 → B-06 → B-07 → B-08.
2. AR-01 → AR-02: versioned architecture profile and deterministic GenerationPlan.
3. D-01 → D-05 and BE-01 → BE-02: first persistence and backend emitters.
4. AR-03 → BE-03 → BE-07 → AR-04: adapter orchestration, business handlers, safe regeneration and conformance.
5. AR-05: connect real application generation to GenerationWorker and prove CRM/HRM/Inventory.
6. Continue frontend, Studio, visualization, test engine, GitHub publication and release tasks.

This sequence is a recommendation; declared registry dependencies remain authoritative.

## Task registry by phase

### P0 — Foundation

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [F-01](tasks/F-01.md) | Khởi tạo solution .NET và React Studio | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-02](tasks/F-02.md) | Pin version template và các package | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-03](tasks/F-03.md) | Project registry, isolation và project settings | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [F-04](tasks/F-04.md) | Workspace auth và role permissions | DONE | Use ASP.NET Core Identity/JWT Bearer and policy-based authorization; add workspace membership, tenant/resource scope and isolation tests. Do not add ABP dependency in the default stack. |
| [F-05](tasks/F-05.md) | Metadata DB và generation job registry | DONE | Use EF Core + Npgsql/PostgreSQL for metadata and GenerationJob persistence; migrations, transactions, uniqueness/claim concurrency tests; keep business manifests as versioned project artifacts. |
| [F-06](tasks/F-06.md) | CI, logging, worker runtime | DONE | Use .NET BackgroundService/HostedService for worker execution, OpenTelemetry for observability and Quartz.NET only where recurring schedules are required; prove cancellation, retries, shutdown and idempotency. |
| [F-07](tasks/F-07.md) | OSS-first architecture, repository and license decision | DONE | Committed ADR and package/license matrix; compared ABP OSS against CleanArchitecture + permissive packages; recorded reusable components, custom adapters, license exclusions and migration plan. No existing production source or dependencies removed. |

### P1 — Universal Business Schema

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [B-01](tasks/B-01.md) | Parser DSL, schema validator và contract tests | DONE | Use NJsonSchema for JSON Schema parsing/validation/code generation where applicable; custom code is limited to Business Definition → normalized schema/IR adapter and semantic cross-reference validation. |
| [B-02](tasks/B-02.md) | Entities, fields, datatypes, relationships | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-03](tasks/B-03.md) | Status representations: enum/constants/struct/class/lookup | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-04](tasks/B-04.md) | CRUD và feature input/output contracts | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-05](tasks/B-05.md) | Workflow/transitions/errors | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-06](tasks/B-06.md) | Roles/permissions/scopes | DONE | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [B-07](tasks/B-07.md) | Field/database/business validators | DONE | Use FluentValidation for field, request and asynchronous business validation; BusinessForge owns rule metadata, validator composition and generated test cases. |
| [B-08](tasks/B-08.md) | IR, revisioning, stable IDs, typed diff | IN_PROGRESS | Typed canonical Business IR covers status, feature, workflow, permission and validation contracts; stable IDs, immutable revisions and typed diff are deterministic. See docs/14-architecture-engine-blueprint.md. |

### P2 — Database Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [D-01](tasks/D-01.md) | IR to EF Core entity model | TODO | Use EF Core entity configuration and Npgsql provider; custom adapter maps Business IR to EF metadata without building a custom ORM. |
| [D-02](tasks/D-02.md) | PK/FK/index/constraints generation | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [D-03](tasks/D-03.md) | Schema diff và migrations | TODO | Use EF Core migrations/dotnet-ef; custom logic computes safe business-schema diffs, approval gates and rollback/compatibility checks. |
| [D-04](tasks/D-04.md) | Seed data và demo fixtures | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [D-05](tasks/D-05.md) | Migration safety/dry-run approval | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P3 — Backend Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [BE-01](tasks/BE-01.md) | Clean Architecture project scaffolding | TODO | Reuse pinned CleanArchitecture MIT structure/template. Before generation, replace current upstream AutoMapper >=15 and MediatR >=13 dependencies (commercial/RPL path) with Mapster and direct DI handlers, or record explicit license approval. Preserve existing custom code and generated ownership boundaries. |
| [BE-02](tasks/BE-02.md) | CRUD commands/queries/DTOs/endpoints | TODO | Generate CRUD contracts/handlers/endpoints using ASP.NET Core + EF Core + DI; no MediatR dependency required. Reuse NSwag/OpenAPI for downstream client generation. |
| [BE-03](tasks/BE-03.md) | Business action custom API/handler extension | TODO | Use typed handler interfaces registered through Microsoft DI; only custom business orchestration and extension contracts are generated by BusinessForge. |
| [BE-04](tasks/BE-04.md) | Business validations và domain invariants | TODO | Use FluentValidation for validators and async external checks; custom domain invariants remain explicit domain logic with independently generated tests. |
| [BE-05](tasks/BE-05.md) | Workflow to typed C# state transitions | TODO | Use Stateless for state/trigger/guard/entry-exit behavior and graph export; custom adapter maps BusinessForge workflow definitions to typed state machine configuration. |
| [BE-06](tasks/BE-06.md) | Authorization and resource scope policies | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [BE-07](tasks/BE-07.md) | Incremental generation, custom code ownership | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### AR — Architecture Engine and Compiler

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [AR-01](tasks/AR-01.md) | Architecture Profile contract and capability catalog | TODO | Versioned profile schema/catalog, explicit project settings selection, legacy settings migration, immutable profile snapshot and digest pinned to GenerationJob; unsupported combinations fail closed. |
| [AR-02](tasks/AR-02.md) | Compile Business IR into a deterministic GenerationPlan | TODO | Pure compiler maps typed IR + exact profile + pinned toolchain into immutable project graph, output ownership and generator DAG; same inputs yield byte-identical plan digest. |
| [AR-03](tasks/AR-03.md) | OSS-first generator adapter registry and orchestration | TODO | Deterministic adapter DAG execution in per-job staging; reuse dotnet templates, NJsonSchema, Scriban, EF Core/dotnet-ef and NSwag; enforce output declarations, process safety, license policy and BE-07 ownership. |
| [AR-04](tasks/AR-04.md) | Architecture conformance and generated-project validation | TODO | Release build and architecture conformance are separate reports; validate project reference direction, namespace/layout, forbidden dependencies and bounded-context isolation using MSBuild/Roslyn. |
| [AR-05](tasks/AR-05.md) | Connect application-generation pipeline to GenerationWorker | TODO | Replace manifest-only executor with a real IGenerationExecutor implementation; generate, Release-build, conformance-check and store immutable application/report artifacts while preserving leases, fencing, idempotency and workspace isolation. |

### P4 — Frontend Generator

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [FE-01](tasks/FE-01.md) | React template with routing and layouts | TODO | Keep React/Vite base; evaluate Refine MIT for CRUD/admin resources rather than building list/form/filter/pagination state from scratch. |
| [FE-02](tasks/FE-02.md) | OpenAPI TypeScript client generation | TODO | Generate TypeScript clients from ASP.NET Core OpenAPI using NSwag; do not hand-maintain duplicate API client types. |
| [FE-03](tasks/FE-03.md) | CRUD List/Create/Edit/Detail templates | TODO | Reuse Refine MIT hooks/components/data-provider patterns for List/Create/Edit/Show; custom code maps Business IR to resource metadata and bespoke screens. |
| [FE-04](tasks/FE-04.md) | Role-based navigation and workflow actions | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [FE-05](tasks/FE-05.md) | Custom UI extensions, regenerate protection | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P5 — Business Studio

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [ST-01](tasks/ST-01.md) | Multi-project dashboard and repository binding | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-02](tasks/ST-02.md) | Entity/field/relation graphical editor | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-03](tasks/ST-03.md) | Feature and Business Rule editor | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-04](tasks/ST-04.md) | API and validation designer | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-05](tasks/ST-05.md) | Permissions and revision diff reviewer | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [ST-06](tasks/ST-06.md) | Code explorer and build/test result views | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P6 — Visualization

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [V-01](tasks/V-01.md) | MSBuild/Roslyn C# symbol index | TODO | Use Roslyn syntax/semantic APIs and MSBuild project evaluation for symbol/source spans; custom code maps symbols to stable business feature IDs. |
| [V-02](tasks/V-02.md) | React/TypeScript source mapping | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [V-03](tasks/V-03.md) | Unified business-to-code graph | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [V-04](tasks/V-04.md) | React Flow, ERD, Mermaid sequence views | TODO | Use @xyflow/react (React Flow, MIT) for canvas interaction; custom code supplies business nodes, call edges, sequence data and source navigation. |
| [V-05](tasks/V-05.md) | Click to source and impact analysis | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P7 — Test Engine

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [T-01](tasks/T-01.md) | Rule Test Case Designer + simulation | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [T-02](tasks/T-02.md) | Generate NUnit domain/unit tests | TODO | Use NUnit (MIT) already present in the CleanArchitecture template or xUnit (Apache-2.0); generator emits test cases from explicit business acceptance scenarios, not implementation-only assumptions. |
| [T-03](tasks/T-03.md) | Testcontainers PostgreSQL integration | TODO | Use Testcontainers for .NET (MIT) with PostgreSQL container; custom tests cover migration, tenant isolation, job concurrency and persistence semantics. |
| [T-04](tasks/T-04.md) | Playwright end-to-end tests | TODO | Use Microsoft Playwright (Apache-2.0) for browser E2E; custom tests cover generated CRUD/workflow/permission journeys. |
| [T-05](tasks/T-05.md) | Test profile switching and quality gates | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [T-06](tasks/T-06.md) | Regression, concurrency and regen tests | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P8 — GitHub Integration

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [G-01](tasks/G-01.md) | GitHub App connections and scoped tokens | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-02](tasks/G-02.md) | Project-to-repository mapping | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-03](tasks/G-03.md) | Fetch main and generation job lock | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-04](tasks/G-04.md) | Isolated snapshot generation from main | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-05](tasks/G-05.md) | Generation ID, commit and audit metadata | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-06](tasks/G-06.md) | Push main fast-forward only, conflict handling | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [G-07](tasks/G-07.md) | Remote SHA verification/retry/status | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### P9 — CLI, Demo, MCP and Release

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [C-01](tasks/C-01.md) | CLI create/import multiple projects | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-02](tasks/C-02.md) | CLI generate/diff/apply | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-03](tasks/C-03.md) | CLI build and test | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-04](tasks/C-04.md) | Aspire demo, seed and artifacts | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-05](tasks/C-05.md) | MacbookLocal MCP adapter | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [C-06](tasks/C-06.md) | Acceptance tests across CRM, Inventory, HRM and release | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### EX — Execution Graph Extensions

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [EX-01](tasks/EX-01.md) | Reusable feature/method registry | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-02](tasks/EX-02.md) | Execution graph DSL/dependency validation | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-03](tasks/EX-03.md) | Async/await/parallel C# mapping | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-04](tasks/EX-04.md) | Durable background jobs and scheduling | TODO | Use .NET BackgroundService for execution and Quartz.NET (Apache-2.0) only for durable schedules; GenerationJob status/audit/idempotency remain explicit BusinessForge domain data. |
| [EX-05](tasks/EX-05.md) | Typed external API client/resilience policies | TODO | Use Microsoft.Extensions.Http.Resilience for retry/circuit-breaker/timeout policies and typed HttpClient; custom adapter maps per-business API policies and secrets references. |
| [EX-06](tasks/EX-06.md) | Custom handler/validator registry | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |
| [EX-07](tasks/EX-07.md) | Outbox/idempotency/execution trace tests | TODO | Evidence committed: source/config + focused test + documented verification; update this task to DONE only after review |

### BOOT — Bootstrap Operations

| ID | Task | Status | Acceptance |
|---|---|---|---|
| [BOOT-01](tasks/BOOT-01.md) | Clone reference repositories | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-02](tasks/BOOT-02.md) | Create source workspace skeleton | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-03](tasks/BOOT-03.md) | Link an existing external project | TODO | Review actual execution result; do not mark DONE without evidence |
| [BOOT-04](tasks/BOOT-04.md) | Package task registry and roadmap | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-05](tasks/BOOT-05.md) | Package documentation | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-06](tasks/BOOT-06.md) | Write model generator and MSBuild target | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-07](tasks/BOOT-07.md) | Implement task status CLI | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-08](tasks/BOOT-08.md) | Initialize GitHub remote | DONE | Review actual execution result; do not mark DONE without evidence |
| [BOOT-09](tasks/BOOT-09.md) | Push initial source to main | DONE | Review actual execution result; do not mark DONE without evidence |

## Low-context workflow for Merlin

1. Fetch origin/main and inspect the current SHA before editing. Use only main; do not create feature branches or pull requests.
2. Run python3 scripts/taskctl.py summary and python3 scripts/taskctl.py show TASK-ID.
3. Read only the selected task blueprint, linked contract, source entry and focused tests.
4. Inspect current code before creating proposed files. Reuse packages, CLIs, templates and generators listed in docs/11-resources.md, docs/12-oss-first-architecture.md and docs/13-dependency-first-code-generation.md.
5. Implement one task at a time. Keep changes scoped and preserve existing contracts/custom-owned files.
6. Run focused tests, then Release verification. Record command, result, files, artifact hashes and commit.
7. Mark DONE only when dependencies and acceptance evidence pass. Push a task-coded commit to main with fast-forward only; verify remote SHA.

## Prompt for Merlin

> Work in the existing BusinessForge clone. Fetch and verify origin/main. Keep a single main branch; do not create branches or pull requests. Read docs/merlin/README.md, tasks/tasks.json, docs/14-architecture-engine-blueprint.md and the current task blueprint. Start at B-03 and follow declared dependencies. For each task, inspect source before editing, reuse approved OSS packages/generators, implement focused tests, run Release verification, update task status/evidence, commit with the task ID and push main fast-forward. Do not rewrite F-04/F-05/F-06/F-07, the current Control API job lifecycle, artifact store or worker lease implementation. AR-05 is not DONE until CRM, HRM and Inventory generate independently buildable applications through GenerationWorker, with correct workspace-scoped artifacts and verified hashes. Never claim success without actual test output and remote SHA.
