# BusinessForge — Active Roadmap (50 active tasks)

> **Codebase Audit Summary**: 44 legacy/bootstrap/Studio tasks verified as genuinely implemented (`F-01..F-05, F-07`, `B-01..B-08`, `D-01, D-04`, `BE-01`, `AR-01..AR-02`, `ST-01..ST-06`, `V-03..V-04`, `T-01`, `EX-02`, `BOOT-01..BOOT-09`, `AF-01..AF-06`) were removed from the active backlog. 45 partially implemented, stubbed, or `.NET/PG/GitHub`-unverified tasks remain open with honest statuses (`IN_PROGRESS` / `TODO` / `BLOCKED`), alongside 5 new `DF` tasks for typed Flow Dataflow & Query/Detail CRUD code generation.
>
> Status is controlled by `python3 tasks/scripts/taskctl.py`.

| Phase | Focus | Tasks | DONE | IN_PROGRESS | TODO | BLOCKED |
|---|---|---:|---:|---:|---:|---:|
| P0 | Foundation | 1 | 1 | 0 | 0 | 0 |
| P2 | Database Generator | 3 | 0 | 3 | 0 | 0 |
| P3 | Backend Generator | 6 | 0 | 6 | 0 | 0 |
| AR | Architecture Engine and Compiler | 3 | 1 | 1 | 0 | 1 |
| P4 | Frontend Generator | 5 | 2 | 3 | 0 | 0 |
| P6 | Visualization | 3 | 2 | 0 | 0 | 1 |
| P7 | Test Engine | 5 | 1 | 3 | 1 | 0 |
| P8 | GitHub Integration | 7 | 7 | 0 | 0 | 0 |
| P9 | CLI, Demo, MCP and Release | 6 | 2 | 3 | 0 | 1 |
| EX | Execution Graph Extensions | 6 | 3 | 2 | 1 | 0 |
| DF | Typed Flow Dataflow & Query/CRUD Codegen | 5 | 3 | 2 | 0 | 0 |
| **Total** | | **50** | **22** | **23** | **2** | **3** |

[Architecture Engine blueprint](../docs/14-architecture-engine-blueprint.md)

## Active task register

### P0 — Foundation

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [F-06](../docs/merlin/tasks/F-06.md) | CI, logging, worker runtime | `DONE` | Verified in worker-orchestrator-registry.test.mjs: GenerationWorker + sqlite-store.ts implement lease claim/reclaim, 409 owner/attempt fencing, bounded retry exhaustion with secret-safe diagnostics, allowlisted BusinessForge.GenerationWorker spans, shutdown Running recovery, and ?async=true job queueing. |

### P2 — Database Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [D-02](../docs/merlin/tasks/D-02.md) | PK/FK/index/constraints generation | `IN_PROGRESS` | sql-emitter.ts emits PK/FK/CHECK/UNIQUE DDL and csharp-emitter.ts DbContext.OnModelCreating now emits HasOne/WithMany/WithOne/HasForeignKey/UsingEntity/OnDelete from relationships; real PostgreSQL constraint verification remains pending. |
| [D-03](../docs/merlin/tasks/D-03.md) | Schema diff và migrations | `IN_PROGRESS` | ir-diff.ts generates review-only SQL DDL diff previews (upSql/downSql); real dotnet-ef incremental migrations, rollback validation, and design-time DbContext execution remain unimplemented. |
| [D-05](../docs/merlin/tasks/D-05.md) | Migration safety/dry-run approval | `IN_PROGRESS` | ir-diff.ts emits upSqlSha256/downSqlSha256 and publication/routes.ts rejects 1-byte SQL digest mismatch on publish (422 MIGRATION_SQL_DIGEST_MISMATCH); pg_dump/pg_restore verification remains open without PG. |

### P3 — Backend Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [BE-02](../docs/merlin/tasks/BE-02.md) | CRUD commands/queries/DTOs/endpoints | `IN_PROGRESS` | csharp-emitter.ts emits ExtractFlowInputAsync, Skip/Take PagedResult List, FirstOrDefaultAsync 200/404 Detail, and PUT/PATCH/DELETE mutations with concurrency & constraint conflict mapping; dotnet build remains open without .NET SDK. |
| [BE-03](../docs/merlin/tasks/BE-03.md) | Business action custom API/handler extension | `IN_PROGRESS` | csharp-emitter.ts & packager.ts emit I{Feature}CustomHandler, BusinessForgeExtensionRegistry, and AddBusinessForgeServices() DI invocation in endpoints; dotnet build remains open without .NET SDK. |
| [BE-04](../docs/merlin/tasks/BE-04.md) | Business validations và domain invariants | `IN_PROGRESS` | csharp-emitter.ts emits typed {Entity}Validator : AbstractValidator<{Entity}> classes (.WithErrorCode), switch-based ValidateRule evaluator, IValidator<T> endpoint checks, and DbUpdateException UNIQUE_CONSTRAINT_VIOLATION mapping; dotnet test remains open. |
| [BE-05](../docs/merlin/tasks/BE-05.md) | Workflow to typed C# state transitions | `IN_PROGRESS` | csharp-emitter.ts emits Stateless PermitIf guards, transactional {Workflow}TransitionService.FireAsync with terminal/concurrency checks & outbox event write, and wires stateTransition flow nodes directly; dotnet test remains open. |
| [BE-06](../docs/merlin/tasks/BE-06.md) | Authorization and resource scope policies | `IN_PROGRESS` | csharp-emitter.ts emits AddBusinessForgeAuthorization, .RequireAuthorization(Policy_*), ApplyWorkspaceScope<T> predicate filtering, and JWT bearer wiring; runtime .NET/PG enforcement remains open without .NET SDK. |
| [BE-07](../docs/merlin/tasks/BE-07.md) | Incremental generation, custom code ownership | `IN_PROGRESS` | orchestrator.ts + generation-commands.ts implement disk-based incremental generate/diff/apply with inventory SHA-256 verification, atomic rollback, conflict aborts, and byte-identical custom preservation; BE-02 .NET runtime remains open. |

### AR — Architecture Engine and Compiler

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [AR-03](../docs/merlin/tasks/AR-03.md) | OSS-first generator adapter registry and orchestration | `DONE` | Verified in worker-orchestrator-registry.test.mjs: backend/compiler/orchestrator.ts implements exact (adapterId, adapterVersion) GeneratorAdapterRegistry, SPDX OSS license policy, topological DAG execution with atomic rollback & custom-owned preservation, allowlisted ProcessRunner, and default emitters passing CRM zero-diff rerun. |
| [AR-04](../docs/merlin/tasks/AR-04.md) | Architecture conformance and generated-project validation | `BLOCKED` | checkConformance structurally verifies generated .csproj project references (ARCH-001..003), manifest/RBAC/topology (ARCH-004..006), and NuGet license allowlists (ARCH-007) across all 6 presets including Onion (verified in compiler-phases.test.mjs); real dotnet build -c Release and MSBuild/Roslyn validation remain blocked without .NET SDK. |
| [AR-05](../docs/merlin/tasks/AR-05.md) | Connect application-generation pipeline to GenerationWorker | `IN_PROGRESS` | BusinessApplicationGenerationExecutor wired into GenerationWorker & POST /generation-jobs with fail-closed conformance, isolated per-attempt staging, pinned manifest/profile/settings snapshots, zip/build/architecture/test/result reports across CRM/HRM/Inventory; dotnet Release build remains open without .NET SDK. |

### P4 — Frontend Generator

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [FE-01](../docs/merlin/tasks/FE-01.md) | React template with routing and layouts | `DONE` | Verified in frontend-visualization.test.mjs: frontend-emitter.ts emits AppShell.tsx (session check, returnUrl preservation across SignIn deep links, responsive nav drawer + focus return, 403/404 handling) and buildRoutes/matchRoute with :id deep links and collision detection. |
| [FE-02](../docs/merlin/tasks/FE-02.md) | OpenAPI TypeScript client generation | `IN_PROGRESS` | frontend-emitter.ts emits OpenAPI 3.0 components.schemas & path/query parameters and typed ApiClient with single-flight 401 refresh + retry, ProblemDetails parsing, AbortError handling, and buildUrl interpolation (verified in frontend-visualization.test.mjs); NSwag/.NET BE-02 dependency remains open without .NET SDK. |
| [FE-03](../docs/merlin/tasks/FE-03.md) | CRUD List/Create/Edit/Detail templates | `IN_PROGRESS` | frontend-emitter.ts emits buildFieldView, encodeWritableDraft (nullable FK -> null), lookup/enum/decimal inputs, per-field ProblemDetails alerts, 409 draft preservation, and List/Detail/Create/Edit pages passing strict tsc + vite build; FE-02 (.NET BE-02) dependency remains open. |
| [FE-04](../docs/merlin/tasks/FE-04.md) | Role-based navigation and workflow actions | `DONE` | Verified in frontend-visualization.test.mjs: PermissionActions.tsx and CRUD pages provide visibleResources filtering, Create/Edit/Delete capability gating, inline React workflow confirmation, double-submit locking, 403 refresh, and 409 conflict reload. |
| [FE-05](../docs/merlin/tasks/FE-05.md) | Custom UI extensions, regenerate protection | `IN_PROGRESS` | frontend-emitter.ts emits extensionRegistry.ts (ExtensionSlotBoundary, validateExtensions) and custom-owned overrides.ts wired into Entity pages, preserving custom bytes across regen and passing Vite + strict tsc; FE-03/FE-02 .NET dependency remains open. |

### P6 — Visualization

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [V-01](../docs/merlin/tasks/V-01.md) | MSBuild/Roslyn C# symbol index | `BLOCKED` | Currently replaced by heuristic findLine text search in tests-emitter.ts; real MSBuild/Roslyn semantic C# symbol & overload indexing is blocked without .NET SDK/Roslyn. |
| [V-02](../docs/merlin/tasks/V-02.md) | React/TypeScript source mapping | `DONE` | Verified in frontend-visualization.test.mjs: backend/compiler/ts-indexer.ts uses TypeScript 5.9 Compiler API (createProgram + getTypeChecker) to emit module-qualified TsSymbol spans + SHAs, separate same-named components across modules, resolve import aliases, and map resources to client/page symbols. |
| [V-05](../docs/merlin/tasks/V-05.md) | Click to source and impact analysis | `DONE` | Verified in frontend-visualization.test.mjs: backend/compiler/impact-analyzer.ts + ImpactPanel.tsx implement cycle-safe BFS impact analysis across rules/workflows/features/entities, GET /api/projects/:id/impact and /source-at revision SHA inspection, and line-level highlight/scroll jump in CodegenDatabaseView. |

### P7 — Test Engine

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [T-02](../docs/merlin/tasks/T-02.md) | Generate NUnit domain/unit tests | `IN_PROGRESS` | tests-emitter.ts emits real NUnit validator and StateMachine assertions (no Assert.Pass() stubs); dotnet test execution remains open without .NET SDK. |
| [T-03](../docs/merlin/tasks/T-03.md) | Testcontainers PostgreSQL integration | `TODO` | tests-emitter.ts emits ScheduledJobDispatcher PostgreSqlBuilder integration C# test code, but container execution and migration rollback remain unverified without Docker/.NET. |
| [T-04](../docs/merlin/tasks/T-04.md) | Playwright end-to-end tests | `IN_PROGRESS` | tests-emitter.ts emits full Playwright journeys (returnUrl sign-in, list/create/RBAC actions); @playwright/test execution against running .NET host remains open without .NET SDK/Playwright browsers. |
| [T-05](../docs/merlin/tasks/T-05.md) | Test profile switching and quality gates | `DONE` | Verified in test-gates-github.test.mjs: backend/compiler/test-profile-runner.ts, cli.ts --profile, POST /api/projects/:id/test-profiles/run, and TestPublishView implement profile switching, capability checks, fail-closed missing-Docker release gates, and AbortSignal cancellation partial GateReports. |
| [T-06](../docs/merlin/tasks/T-06.md) | Regression, concurrency and regen tests | `IN_PROGRESS` | Platform JS/TS test suite passes (68/68 in npm test covering compiler, all 6 architecture presets including Onion, RBAC, SQLite persistence, dataflow, MCP, AR-05 worker pipeline, BE-02..07, FE-01..05, V-02, V-05, T-02/04/05, G-01..07, C-01..04, EX-01/03..06, D-05, F-06); generated .NET/Testcontainers concurrency remains open without .NET/Docker. |

### P8 — GitHub Integration

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [G-01](../docs/merlin/tasks/G-01.md) | GitHub App connections and scoped tokens | `DONE` | Verified in test-gates-github.test.mjs: InstallationConnectionService persists workspace-scoped github_installations, caches short-lived token leases, enforces allowlists + immediate revocation, redacts GitHub secrets, and exposes /api/github/installations. |
| [G-02](../docs/merlin/tasks/G-02.md) | Project-to-repository mapping | `DONE` | Verified in test-gates-github.test.mjs: RepositoryBindingService persists project_repo_bindings with unique repositoryId 409 conflict checks, optimistic expectedVersion locking, rename sync preserving repositoryId, and /api/projects/:id/repository-binding routes. |
| [G-03](../docs/merlin/tasks/G-03.md) | Fetch main and generation job lock | `DONE` | Verified in test-gates-github.test.mjs: GenerationLeaseService provides atomic SQLite lease claims, monotonic fenceToken increments, expired-lease reclamation, fenced releaseLease, and real git ls-remote base SHA pinning. |
| [G-04](../docs/merlin/tasks/G-04.md) | Isolated snapshot generation from main | `DONE` | Verified in test-gates-github.test.mjs: SnapshotWorkspace isolates per-job detached git checkouts, stages only allowlisted plan paths (excluding .env/keys/non-plan custom files), and scopes cleanup to aborted jobs. |
| [G-05](../docs/merlin/tasks/G-05.md) | Generation ID, commit and audit metadata | `DONE` | Verified in test-gates-github.test.mjs: GenerationAuditWriter reserves monotonic BF-<SCOPE>-<NNNNNN> IDs idempotently, skips NoChanges commits, commits with BusinessForge-Generation-ID/Gate-ID/Job-ID trailers, and exposes /api/projects/:id/audits/:generationId. |
| [G-06](../docs/merlin/tasks/G-06.md) | Push main fast-forward only, conflict handling | `DONE` | Verified in test-gates-github.test.mjs: MainPublisher executes fast-forward-only git push against bare origin repos, rejecting stale bases and concurrent non-FF races cleanly without --force or history rewrites. |
| [G-07](../docs/merlin/tasks/G-07.md) | Remote SHA verification/retry/status | `DONE` | Verified in test-gates-github.test.mjs: RemoteReceiptVerifier checks remote ls-remote + git merge-base --is-ancestor to return VerifiedAtHead, VerifiedThenAdvanced, safe retry at baseSha, or Conflict without duplicate commits. |

### P9 — CLI, Demo, MCP and Release

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [C-01](../docs/merlin/tasks/C-01.md) | CLI create/import multiple projects | `DONE` | Verified in cli-mcp-frontend.test.mjs: backend/cli/project-commands.ts and cli.ts implement projects list, projects create (slug validation + exclusive wx write + conflict rejection), and projects import (read-only C#/TS/OpenAPI/manifest analysis, ImportPlan preview, --apply exclusive write). |
| [C-02](../docs/merlin/tasks/C-02.md) | CLI generate/diff/apply | `IN_PROGRESS` | generation-commands.ts + cli.ts implement standalone generate, read-only diff --changeset, conflict-checked atomic apply with zero partial writes, custom-owned preservation, and isolated CRM/HRM outputs; BE-02 .NET runtime remains open without .NET SDK. |
| [C-03](../docs/merlin/tasks/C-03.md) | CLI build and test | `IN_PROGRESS` | cli.ts build/test execute conformance, strict generated frontend tsc + Vite builds via space-safe ProcessRunner, and fail-closed TestProfileRunner suites; .NET Release compilation remains open without .NET SDK. |
| [C-04](../docs/merlin/tasks/C-04.md) | Aspire demo, seed and artifacts | `IN_PROGRESS` | packager.ts emits project-isolated .NET Aspire AppHost (Crm.AppHost/Inventory.AppHost) and per-project Compose stacks/volumes/ports; demo-commands.ts + cli.ts demo implement ComposeDemo/VerifyDemoAsync, DemoProfile/DemoReceipt, and preserve vs reset isolation (verified in demo-apphost.test.mjs); live Docker/Aspire container runtime verification remains open without .NET/Docker. |
| [C-05](../docs/merlin/tasks/C-05.md) | MacbookLocal MCP adapter | `DONE` | Verified in dataflow-mcp.test.mjs & cli-mcp-frontend.test.mjs: MCP 2024-11-05 JSON-RPC 2.0 server in backend/mcp/mcp-service.ts provides 15 tools (including describe_project, create_job with idempotencyKey replay/conflict, and get_job), workspace isolation, RBAC enforcement, HTTP POST /api/mcp, stdio CLI (npm run mcp), and Studio MCP Console. |
| [C-06](../docs/merlin/tasks/C-06.md) | Acceptance tests across CRM, Inventory, HRM and release | `BLOCKED` | JS compiler suites pass across CRM/HRM/Inventory, but full Release acceptance from exported standalone apps is blocked on .NET SDK, BE-02, and T-02..T-04. |

### EX — Execution Graph Extensions

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| [EX-01](../docs/merlin/tasks/EX-01.md) | Reusable feature/method registry | `DONE` | Verified in worker-orchestrator-registry.test.mjs: backend/compiler/feature-registry.ts implements immutable FeatureMethodRegistry.Build/Resolve with stable ID@version indexing, Guid/uuid vs string pre-emit signature validation, scope/lifetime checks, and DI registry emission in csharp-emitter.ts. |
| [EX-03](../docs/merlin/tasks/EX-03.md) | Async/await/parallel C# mapping | `DONE` | Verified in worker-orchestrator-registry.test.mjs: backend/compiler/async-pipeline.ts partitions bounded concurrent reads before sequential DbContext saves and csharp-emitter.ts emits SemaphoreSlim + ConcurrentDictionary nodeId-keyed Task.WhenAll handlers with cancellation checks. |
| [EX-04](../docs/merlin/tasks/EX-04.md) | Durable background jobs and scheduling | `IN_PROGRESS` | csharp-emitter.ts emits DomainOutboxJob entity, ScheduledJobDispatcher.EnqueueAsync (SHA-256 idempotency key), and DomainJobWorkerService : BackgroundService wired to background flow nodes; .NET runtime execution remains open without .NET SDK. |
| [EX-05](../docs/merlin/tasks/EX-05.md) | Typed external API client/resilience policies | `IN_PROGRESS` | csharp-emitter.ts emits ITypedExternalApiClient + ResilientExternalApiClient with AddStandardResilienceHandler(), idempotency enforcement, IConfiguration secret lookup, CancellationToken, and external-api node wiring; .NET runtime execution remains open. |
| [EX-06](../docs/merlin/tasks/EX-06.md) | Custom handler/validator registry | `DONE` | Verified in worker-orchestrator-registry.test.mjs: backend/compiler/extension-registry.ts enforces single-owner exclusive slots & pre-side-effect validator short-circuiting, csharp-emitter.ts emits RegisterExclusive + Add{Feature}Handler helpers, and GenerationOrchestrator preserves custom-owned files. |
| [EX-07](../docs/merlin/tasks/EX-07.md) | Outbox/idempotency/execution trace tests | `TODO` | tests-emitter.ts emits ScheduledJobDispatcher outbox test code; transactional outbox rollback and idempotent delivery verification remain unverified without .NET/Testcontainers. |

### DF — Typed Flow Dataflow & Query/CRUD Codegen

| ID | Task | Status | Gap / Notes |
|---|---|---|---|
| DF-01 | Typed Node Input/Output Schema Contracts & Binding Validation | `DONE` | FlowPortField contracts added in contracts.ts/session-api.ts, all 17 OPERATOR_REGISTRY operators declare defaultInputSchema/defaultOutputSchema, and validator.ts validates FLOW_INVALID_IO_FIELD, FLOW_IO_MISSING_TARGET, FLOW_SIGNATURE_MISMATCH, and FLOW_UNBOUND_VARIABLE (41/41 tests pass). |
| DF-02 | React Flow Dataflow Canvas (useNodeConnections / useNodesData) & Node I/O Inspector | `DONE` | FlowBuilderView.tsx uses useNodeConnections + useNodesData to render compact IN/OUT port badges on nodes, adds Dataflow I/O Contract editor (inputSchema/outputSchema + clickable upstream chips), Start routeParams/queryParams editor, and Query mode/filter/sort/paging inspector. |
| DF-03 | Parameterized Query (List Filter/Sort/Pagination & Detail Lookup) Flow Simulation | `DONE` | operator-registry.ts drafts typed GET List/Detail flows from Vietnamese/English prompts; graph-simulator.ts resolves missing input.id cleanly and simulates query[list\|detail\|count] against project fixtures with 200 PagedResult and 404 detail outcomes. |
| DF-04 | Production ASP.NET Core [FromRoute]/[FromQuery] & EF Core Query/Detail Emitter | `IN_PROGRESS` | Emitter implementation completed & verified in dataflow-mcp.test.mjs (ExtractFlowInputAsync, EF Core HasOne/WithMany, AsNoTracking/Skip/Take/FirstOrDefaultAsync, real Feature endpoints). Remains IN_PROGRESS because .NET SDK is unavailable in container to execute dotnet build -c Release. |
| DF-05 | OpenAPI Param/Response Schemas, TS Client Route Interpolation & Live CRUD/Detail Pages | `IN_PROGRESS` | Implemented OpenAPI schemas/parameters/409 responses, ApiClient buildUrl + URLSearchParams, interactive ListPage/DetailPage/CreateForm/EditForm (409 draft preservation) wired in App.tsx, and verified standalone frontend tsc --noEmit + vite build (cli-mcp-frontend.test.mjs). Remains IN_PROGRESS until upstream DF-04 (.NET build) and FE-02/FE-03 reach DONE. |

## Update and inspect

```bash
python3 tasks/scripts/taskctl.py summary
python3 tasks/scripts/taskctl.py list --phase DF
python3 tasks/scripts/taskctl.py show BE-02
python3 tasks/scripts/taskctl.py set DF-01 IN_PROGRESS
```

Use `DONE` only after dependencies and acceptance evidence are verified and committed. `taskctl.py` enforces declared dependencies when transitioning to `DONE`.
