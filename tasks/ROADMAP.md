# BusinessForge — Active Roadmap (50 active tasks)

> **Codebase Audit Summary**: 44 legacy/bootstrap/Studio tasks verified as genuinely implemented (`F-01..F-05, F-07`, `B-01..B-08`, `D-01, D-04`, `BE-01`, `AR-01..AR-02`, `ST-01..ST-06`, `V-03..V-04`, `T-01`, `EX-02`, `BOOT-01..BOOT-09`, `AF-01..AF-06`) were removed from the active backlog. 45 partially implemented, stubbed, or `.NET/PG/GitHub`-unverified tasks remain open with honest statuses (`IN_PROGRESS` / `TODO` / `BLOCKED`), alongside 5 new `DF` tasks for typed Flow Dataflow & Query/Detail CRUD code generation.
>
> Status is controlled by `python3 tasks/scripts/taskctl.py`.

| Phase | Focus | Tasks | DONE | IN_PROGRESS | TODO | BLOCKED |
|---|---|---:|---:|---:|---:|---:|
| P0 | Foundation | 1 | 0 | 1 | 0 | 0 |
| P2 | Database Generator | 3 | 0 | 3 | 0 | 0 |
| P3 | Backend Generator | 6 | 0 | 5 | 1 | 0 |
| AR | Architecture Engine and Compiler | 3 | 0 | 1 | 1 | 1 |
| P4 | Frontend Generator | 5 | 0 | 3 | 2 | 0 |
| P6 | Visualization | 3 | 0 | 2 | 0 | 1 |
| P7 | Test Engine | 5 | 0 | 3 | 2 | 0 |
| P8 | GitHub Integration | 7 | 0 | 3 | 4 | 0 |
| P9 | CLI, Demo, MCP and Release | 6 | 0 | 5 | 0 | 1 |
| EX | Execution Graph Extensions | 6 | 0 | 3 | 3 | 0 |
| DF | Typed Flow Dataflow & Query/CRUD Codegen | 5 | 3 | 2 | 0 | 0 |
| **Total** | | **50** | **3** | **31** | **13** | **3** |

[Architecture Engine blueprint](../docs/14-architecture-engine-blueprint.md)

## Active task register

### P0 — Foundation

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [F-06](../docs/merlin/tasks/F-06.md) | CI, logging, worker runtime | `IN_PROGRESS` | Control API POST /generation-jobs runs synchronously in-request (status immediately Completed, attemptCount=1). Async background worker runtime, lease reclaim, cancellation, retry backoff, and OpenTelemetry tracing remain unimplemented in Node.js Control API. |

### P2 — Database Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [D-02](../docs/merlin/tasks/D-02.md) | PK/FK/index/constraints generation | `IN_PROGRESS` | sql-emitter.ts emits PK/FK/CHECK/UNIQUE DDL and csharp-emitter.ts DbContext.OnModelCreating now emits HasOne/WithMany/WithOne/HasForeignKey/UsingEntity/OnDelete from relationships; real PostgreSQL constraint verification remains pending. |
| [D-03](../docs/merlin/tasks/D-03.md) | Schema diff và migrations | `IN_PROGRESS` | ir-diff.ts generates review-only SQL DDL diff previews (upSql/downSql); real dotnet-ef incremental migrations, rollback validation, and design-time DbContext execution remain unimplemented. |
| [D-05](../docs/merlin/tasks/D-05.md) | Migration safety/dry-run approval | `IN_PROGRESS` | publication/routes.ts enforces migrationApproved for Destructive diffs, but pg_dump/pg_restore backup verification, advisory-lock apply, and audit receipts are not implemented in Node Control API. |

### P3 — Backend Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [BE-02](../docs/merlin/tasks/BE-02.md) | CRUD commands/queries/DTOs/endpoints | `IN_PROGRESS` | csharp-emitter.ts now emits ExtractFlowInputAsync (RouteValues + Query + JSON body), parameterized EF Core Skip/Take PagedResult List and FirstOrDefaultAsync 200/404 Detail endpoints, and real Feature CRUD/Query handlers; Update/Delete mutations and real dotnet build verification remain open. |
| [BE-03](../docs/merlin/tasks/BE-03.md) | Business action custom API/handler extension | `IN_PROGRESS` | csharp-emitter.ts & packager.ts emit I{Feature}CustomHandler interfaces and stub .custom.cs files returning input, but handlers are not wired into DI/routes and flow ExecuteStepAsync is a stub. |
| [BE-04](../docs/merlin/tasks/BE-04.md) | Business validations và domain invariants | `IN_PROGRESS` | RuleDef simulation passes in JS, but csharp-emitter.ts stubs ValidateRule as value is not null; FluentValidation validator classes, async external rule registry, and constraint-to-domain error mapping are not emitted. |
| [BE-05](../docs/merlin/tasks/BE-05.md) | Workflow to typed C# state transitions | `IN_PROGRESS` | csharp-emitter.ts emits Stateless StateMachine configuration, but flow stateTransition calls dummy ExecuteStepAsync stub without guards, EF Core state persistence, or concurrency checks. |
| [BE-06](../docs/merlin/tasks/BE-06.md) | Authorization and resource scope policies | `TODO` | Control API enforces workspace RBAC, but generated .NET Web apps lack JWT bearer auth, .RequireAuthorization(), workspace claim checks, and owner predicate query filtering. |
| [BE-07](../docs/merlin/tasks/BE-07.md) | Incremental generation, custom code ownership | `IN_PROGRESS` | planner.ts/packager.ts classify generated/custom-owned/scaffold paths, but packager.ts outputs fresh archives without on-disk incremental diff, custom source carry-forward, or overwrite protection. |

### AR — Architecture Engine and Compiler

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [AR-03](../docs/merlin/tasks/AR-03.md) | OSS-first generator adapter registry and orchestration | `IN_PROGRESS` | Deterministic TS emitter pipeline runs in-process, but pluggable external tool adapters (dotnet, dotnet-ef, nswag, Scriban) and worker-driven stage orchestration remain unimplemented. |
| [AR-04](../docs/merlin/tasks/AR-04.md) | Architecture conformance and generated-project validation | `BLOCKED` | checkConformance validates manifest/profile rules (with ARCH-001..003 & ARCH-007 hardcoded true). Real dotnet build -c Release and MSBuild/Roslyn conformance validation are blocked without .NET SDK in this container. |
| [AR-05](../docs/merlin/tasks/AR-05.md) | Connect application-generation pipeline to GenerationWorker | `TODO` | POST /generation-jobs runs synchronously in-request without background worker, lease fencing, Release build receipt, or conformance quality gate enforcement. |

### P4 — Frontend Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [FE-01](../docs/merlin/tasks/FE-01.md) | React template with routing and layouts | `IN_PROGRESS` | emitRunnableFrontendFiles generates single-page App.tsx without React Router routing, deep links, auth/login layout, or permission-filtered navigation. |
| [FE-02](../docs/merlin/tasks/FE-02.md) | OpenAPI TypeScript client generation | `IN_PROGRESS` | frontend-emitter.ts now emits OpenAPI 3.0 components.schemas & path/query parameters and typed ApiClient with buildUrl route/query interpolation and ApiError; 401 session refresh & full ProblemDetails parsing remain open. |
| [FE-03](../docs/merlin/tasks/FE-03.md) | CRUD List/Create/Edit/Detail templates | `IN_PROGRESS` | frontend-emitter.ts now emits interactive {Entity}ListPage (pagination/search/live API client + fallback items), {Entity}DetailPage (loading/404), and {Entity}CreateForm wired into App.tsx; Edit form and 409 concurrency conflict handling remain open. |
| [FE-04](../docs/merlin/tasks/FE-04.md) | Role-based navigation and workflow actions | `TODO` | Generated React pages have no role/permission navigation filtering or workflow state transition actions. |
| [FE-05](../docs/merlin/tasks/FE-05.md) | Custom UI extensions, regenerate protection | `TODO` | frontend-emitter.ts emits only placeholder comment // <businessforge-custom-slot>; UI custom slot registry and safe regeneration preservation remain unimplemented. |

### P6 — Visualization

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [V-01](../docs/merlin/tasks/V-01.md) | MSBuild/Roslyn C# symbol index | `BLOCKED` | Currently replaced by heuristic findLine text search in tests-emitter.ts; real MSBuild/Roslyn semantic C# symbol & overload indexing is blocked without .NET SDK/Roslyn. |
| [V-02](../docs/merlin/tasks/V-02.md) | React/TypeScript source mapping | `IN_PROGRESS` | tests-emitter.ts uses simple line substring search; AST-based React/TypeScript symbol mapping and import alias resolution remain unimplemented. |
| [V-05](../docs/merlin/tasks/V-05.md) | Click to source and impact analysis | `IN_PROGRESS` | VisualizationView jumps to Codegen artifact tabs, but line-level scroll/highlight, reverse rule-to-feature impact analysis, and revision SHA source inspection remain incomplete. |

### P7 — Test Engine

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [T-02](../docs/merlin/tasks/T-02.md) | Generate NUnit domain/unit tests | `IN_PROGRESS` | tests-emitter.ts emits NUnit [Test] skeletons whose bodies contain only Assert.Pass(); generated acceptance tests do not exercise real C# validators/handlers or run via dotnet test. |
| [T-03](../docs/merlin/tasks/T-03.md) | Testcontainers PostgreSQL integration | `TODO` | tests-emitter.ts emits a single Assert.Pass() placeholder; real PostgreSqlBuilder integration, migration/rollback, and tenant concurrency tests remain unimplemented (no Docker/.NET in container). |
| [T-04](../docs/merlin/tasks/T-04.md) | Playwright end-to-end tests | `TODO` | tests-emitter.ts emits minimal visibility assertions only; full login/CRUD/RBAC Playwright journeys and @playwright/test execution are not configured. |
| [T-05](../docs/merlin/tasks/T-05.md) | Test profile switching and quality gates | `IN_PROGRESS` | TestPublishView switches preview tabs and runs JS rule/workflow simulation, but real Unit/Integration/E2E test runner profiles and fail-closed skipped-suite release gates remain unimplemented. |
| [T-06](../docs/merlin/tasks/T-06.md) | Regression, concurrency and regen tests | `IN_PROGRESS` | Platform JS/TS test suite passes (41/41 in npm test covering compiler, RBAC, SQLite persistence, dataflow query/detail, and HTTP/stdio MCP), but generated C# concurrency, idempotency, and incremental regeneration regression suites remain unimplemented. |

### P8 — GitHub Integration

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [G-01](../docs/merlin/tasks/G-01.md) | GitHub App connections and scoped tokens | `TODO` | GitHub App OAuth/installations, scoped installation tokens, and token redaction remain unimplemented in Node Control API. |
| [G-02](../docs/merlin/tasks/G-02.md) | Project-to-repository mapping | `IN_PROGRESS` | PUT /api/projects/:id/repository persists owner/repo string in SQLite, but GitHub API repositoryId resolution, rename sync, and duplicate binding conflict checks are unimplemented. |
| [G-03](../docs/merlin/tasks/G-03.md) | Fetch main and generation job lock | `TODO` | Remote git fetch origin main and distributed repository generation leases remain unimplemented. |
| [G-04](../docs/merlin/tasks/G-04.md) | Isolated snapshot generation from main | `TODO` | Isolated per-job git clone/worktree checkout from main and selective staged paths remain unimplemented in Node Control API. |
| [G-05](../docs/merlin/tasks/G-05.md) | Generation ID, commit and audit metadata | `IN_PROGRESS` | publication/routes.ts stores local SQLite publicationHistory entries (generationId, irDigest), not real Git commits with audit trailers. |
| [G-06](../docs/merlin/tasks/G-06.md) | Push main fast-forward only, conflict handling | `IN_PROGRESS` | publication/routes.ts validates expectedBaseSha against SQLite remoteMainSha locally without executing real fast-forward git push to GitHub. |
| [G-07](../docs/merlin/tasks/G-07.md) | Remote SHA verification/retry/status | `TODO` | Real remote Git SHA ancestry verification, transport error recovery, and remote status reconciliation remain unimplemented. |

### P9 — CLI, Demo, MCP and Release

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [C-01](../docs/merlin/tasks/C-01.md) | CLI create/import multiple projects | `IN_PROGRESS` | cli.ts implements list/validate/ir/plan/codegen/diff/test/mcp, but projects create and projects import commands are missing. |
| [C-02](../docs/merlin/tasks/C-02.md) | CLI generate/diff/apply | `IN_PROGRESS` | cli.ts codegen writes flat .txt files instead of full buildStandaloneAppFiles layout; apply with source-inventory SHA-256 verification and overwrite protection is unimplemented. |
| [C-03](../docs/merlin/tasks/C-03.md) | CLI build and test | `IN_PROGRESS` | cli.ts test runs JS runTestSuite only; real .NET Release build, generated frontend build, and generated test execution remain unimplemented. |
| [C-04](../docs/merlin/tasks/C-04.md) | Aspire demo, seed and artifacts | `IN_PROGRESS` | packager.ts generates docker-compose.yml and Dockerfile (no Aspire AppHost), and live multi-app isolated demo execution is unverified. |
| [C-05](../docs/merlin/tasks/C-05.md) | MacbookLocal MCP adapter | `IN_PROGRESS` | Implemented real MCP 2024-11-05 JSON-RPC 2.0 server in backend/mcp/mcp-service.ts with 12 tools, workspace/RBAC checks, resources, POST /api/mcp, cli.ts mcp --stdio (npm run mcp), and TestPublishView interactive MCP Console (verified in HTTP & stdio tests). Remains IN_PROGRESS pending C-01 dependency & create_job idempotency MCP tool parity. |
| [C-06](../docs/merlin/tasks/C-06.md) | Acceptance tests across CRM, Inventory, HRM and release | `BLOCKED` | JS compiler suites pass across CRM/HRM/Inventory, but full Release acceptance from exported standalone apps is blocked on .NET SDK, BE-02, and T-02..T-04. |

### EX — Execution Graph Extensions

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [EX-01](../docs/merlin/tasks/EX-01.md) | Reusable feature/method registry | `IN_PROGRESS` | graph-simulator.ts lists reusable features/queries, and validator.ts now emits FLOW_SIGNATURE_MISMATCH checks for call-feature Guid/uuid arguments; C# FeatureMethodRegistry DI emission remains open. |
| [EX-03](../docs/merlin/tasks/EX-03.md) | Async/await/parallel C# mapping | `IN_PROGRESS` | csharp-emitter.ts emits only // Parallel Fork comment and continues sequentially; real Task.WhenAll async fan-out/join C# emission remains unimplemented. |
| [EX-04](../docs/merlin/tasks/EX-04.md) | Durable background jobs and scheduling | `TODO` | csharp-emitter.ts emits ExecuteStepAsync("background", ...) stub; Quartz.NET scheduling, BackgroundService workers, and transactional outbox execution are unimplemented. |
| [EX-05](../docs/merlin/tasks/EX-05.md) | Typed external API client/resilience policies | `TODO` | csharp-emitter.ts emits ExecuteStepAsync("external-api", ...) stub; typed HttpClient, Microsoft.Extensions.Http.Resilience policies, and idempotency checks are unimplemented. |
| [EX-06](../docs/merlin/tasks/EX-06.md) | Custom handler/validator registry | `IN_PROGRESS` | Emits I{Feature}CustomHandler interfaces only; DI AddScoped handler registry resolution, exclusive slot conflict checks, and async validator execution remain unimplemented. |
| [EX-07](../docs/merlin/tasks/EX-07.md) | Outbox/idempotency/execution trace tests | `TODO` | tests-emitter.ts emits Assert.Pass() placeholder; transactional outbox rollback and idempotent delivery verification tests remain unimplemented. |

### DF — Typed Flow Dataflow & Query/CRUD Codegen

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| DF-01 | Typed Node Input/Output Schema Contracts & Binding Validation | `DONE` | FlowPortField contracts added in contracts.ts/session-api.ts, all 17 OPERATOR_REGISTRY operators declare defaultInputSchema/defaultOutputSchema, and validator.ts validates FLOW_INVALID_IO_FIELD, FLOW_IO_MISSING_TARGET, FLOW_SIGNATURE_MISMATCH, and FLOW_UNBOUND_VARIABLE (41/41 tests pass). |
| DF-02 | React Flow Dataflow Canvas (useNodeConnections / useNodesData) & Node I/O Inspector | `DONE` | FlowBuilderView.tsx uses useNodeConnections + useNodesData to render compact IN/OUT port badges on nodes, adds Dataflow I/O Contract editor (inputSchema/outputSchema + clickable upstream chips), Start routeParams/queryParams editor, and Query mode/filter/sort/paging inspector. |
| DF-03 | Parameterized Query (List Filter/Sort/Pagination & Detail Lookup) Flow Simulation | `DONE` | operator-registry.ts drafts typed GET List/Detail flows from Vietnamese/English prompts; graph-simulator.ts resolves missing input.id cleanly and simulates query[list\|detail\|count] against project fixtures with 200 PagedResult and 404 detail outcomes. |
| DF-04 | Production ASP.NET Core [FromRoute]/[FromQuery] & EF Core Query/Detail Emitter | `IN_PROGRESS` | Emitter implementation completed & verified in dataflow-mcp.test.mjs (ExtractFlowInputAsync, EF Core HasOne/WithMany, AsNoTracking/Skip/Take/FirstOrDefaultAsync, real Feature endpoints). Remains IN_PROGRESS because .NET SDK is unavailable in container to execute dotnet build -c Release. |
| DF-05 | OpenAPI Param/Response Schemas, TS Client Route Interpolation & Live CRUD/Detail Pages | `IN_PROGRESS` | Implemented OpenAPI schemas/parameters, ApiClient buildUrl + URLSearchParams, and interactive ListPage/DetailPage/CreateForm wired in App.tsx. Remains IN_PROGRESS until Edit form & standalone exported app build are added/verified. |

## Update and inspect

```bash
python3 tasks/scripts/taskctl.py summary
python3 tasks/scripts/taskctl.py list --phase DF
python3 tasks/scripts/taskctl.py show BE-02
python3 tasks/scripts/taskctl.py set DF-01 IN_PROGRESS
```

Use `DONE` only after dependencies and acceptance evidence are verified and committed. `taskctl.py` enforces declared dependencies when transitioning to `DONE`.
