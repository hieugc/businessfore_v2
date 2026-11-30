# BusinessForge Application Factory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the 60 unfinished BusinessForge tasks and turn the current bootstrap into a deterministic, testable application factory.

**Architecture:** Finish the Business IR first, then build the database/backend emitters, versioned Architecture Engine, frontend and Studio consumers, visualization/test engine, GitHub publication, and CLI/MCP execution graph. The first fully supported profile is Modular Monolith + Clean Architecture + DDD tactical where justified + Vertical Slice + Minimal API + EF Core/PostgreSQL + React SPA.

**Tech Stack:** .NET 10, ASP.NET Core, EF Core/Npgsql, PostgreSQL, NJsonSchema, Scriban/Roslyn, NSwag, FluentValidation, Stateless, MSBuild, React 19, Vite, TypeScript, Refine, React Flow, xUnit/NUnit, Testcontainers, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-21-businessforge-application-factory-design.md`

## Global Constraints

- Work only on `main`; no feature branches, worktrees, pull requests, merge commits or force pushes.
- Fetch and verify the current `main` SHA before every write; update the ref fast-forward only.
- .NET SDK: `global.json` version 10.0.100 with latestPatch roll-forward; Node.js 22; frontend uses `npm ci`.
- Prefer maintained compatible OSS and official generators before custom code; record exact package version, license, scope and rationale.
- Preserve the v1 manifest contract through an adapter; breaking schema changes require an explicit new version and migration fixtures.
- Treat `tasks/tasks.json` as the status source of truth; never mark DONE without committed source, focused tests, full Release verification and recorded evidence.
- Keep generated output isolated, deterministic and ownership-aware; never overwrite custom-owned files.
- Derive workspace scope from the authenticated principal; keep artifacts workspace/job scoped and hash-verified.
- Compile methods are pure; side effects occur only inside isolated job staging.
- Generate migrations for review; never apply destructive/production migrations automatically.
- GitHub publication is a separate gated action and fast-forward only.
- Do not rebuild completed F-01–F-07/B-01/B-02 work without regression evidence.

## Review Focus

1. **Legacy v1 input:** manifests without new optional contracts must continue to validate and generate the existing C#/TypeScript model shape.
2. **Canonical determinism:** JSON key order and unordered collections must not change digests; business-significant workflow order must remain intact.
3. **Workspace/path isolation:** a manifest, artifact or output path from another workspace or containing traversal/symlink escapes must never be read or written.
4. **Generator ownership:** duplicate output paths and custom-owned file collisions must fail safely without partial publication.
5. **Unsupported architecture:** unknown profiles, unsupported capability combinations and invalid project references must fail closed with stable diagnostics.

---

## Preflight and baseline repair

### Task 0: Restore task-registry CI consistency (operational prerequisite; not one of the 83 product tasks)

**Files:**
- Modify: `tests/test_bootstrap.py`
- Modify: `README.md`
- Create: `docs/superpowers/README.md`
- Create: `docs/superpowers/specs/2026-11-21-businessforge-application-factory-design.md`
- Create: `docs/superpowers/plans/2026-11-21-businessforge-application-factory.md`

**Interfaces:**
- Consumes: current `tasks/tasks.json` phase counts and current 83-task registry.
- Produces: a dynamic consistency test, current execution entrypoint, design and master plan.

- [x] Replace the stale hard-coded 69 product-task assertion with assertions that the phase totals equal `len(data['tasks'])`, the observed task counts equal the phase registry, and BOOT remains 9.
- [x] Run `python3 -m unittest discover -s tests -p 'test_*.py' -v`; GitHub Actions run 44804709753: 29/29 passed.
- [x] Run `bash scripts/verify.sh`; run 44804709753 passed: dependency audit, .NET Release tests 99/99, FullBuild, Studio production build, schema 9/9, relationships 15/15 and API smoke. FullBuild currently uses the project default Debug configuration; Task 0.1 corrects this.
- [x] Commit as `[BF-OPS-000001] restore registry verification and add Superpowers plan` — `eb3298298d6526db77adcb8c5d3f4ced5e1ee4fa`.
- [x] Verify GitHub Actions run 44804709753 against the exact commit SHA; conclusion: success.

### Task 0.1: Enforce Release configuration in the full build (operational prerequisite; not one of the 83 product tasks)

**Files:**
- Modify: `BusinessForge.Build.proj`
- Modify: `scripts/verify.sh`
- Test: `tests/test_bootstrap.py`

- [x] Add `BuildConfigurationTests.test_full_build_and_api_smoke_use_release`; assert the MSBuild default is Release, `scripts/verify.sh` passes `-p:Configuration=Release`, and API smoke starts the already-built Release output.
- [x] Run the focused Python suite and observe the expected failure because `tests/api_smoke.py` still launched Debug (Actions run 44806200434).
- [x] Change the MSBuild default to Release, pass `-p:Configuration=Release` from `scripts/verify.sh`, and start API smoke with `--configuration Release`.
- [x] Run `bash scripts/verify.sh`; Actions run 44806505434 passed: 30 Python, 99 .NET Release, FullBuild, Studio, schema 9/9, relationship 15/15 and API smoke.
- [x] Commit `c90b4711c069fb00c888254476002328d8d33d8f`; verify Actions run 44806505434 success.

## M1 — Universal Business IR

### Task 1: B-03 — Status representations

**Blueprint:** `docs/merlin/tasks/B-03.md`

**Interfaces:** consumes B-02 entity/type symbols; produces `StatusContract` with stable ID, kind, backing type, wire values and optional lookup entity. Preserve current enum/constants/recordStruct support and add class/value-object and lookup representations only through validated schema contracts.

- [x] Add `tests/status_contract_smoke.py` for five representations, label-only rename compatibility, duplicate wire-value rejection, lookup-key validation, C# compilation and TypeScript compilation.
- [x] Register the status smoke in `scripts/verify.sh` and the bootstrap test suite.
- [x] Implement `StatusRepresentationEmitter.Bind(typeDef, symbols)` and target-specific C#/TypeScript `Emit`; integrate lookup storage-type mapping into relationship validation.
- [ ] Observe the expected RED and then GREEN on the self-hosted runner. The test-first commit is present, but the runner has not picked up the queued Actions runs yet; no test result is claimed.
- [x] Push implementation commits `ffa4faf`, `5211726`, `c6b9d9d` and `81d4bf4` to `main`; task remains IN_PROGRESS until full Release verification passes.

### Task 2: B-04 — CRUD and feature input/output contracts

**Blueprint:** `docs/merlin/tasks/B-04.md`

**Interfaces:** consumes entity/status symbols; produces `FeatureContract`, typed `Param`, error references and stable API operation IDs.

- [x] Add CRM AssignLead tests: required leadId + ownerId UUID input, Lead DTO output, missing/unknown typeRef fails before output, GET ListLeads and POST AssignLead have distinct operation IDs.
- [x] Verify RED; implement pure `FeatureContractBinder.Bind(feature, entities, symbols)` and `ProjectApi(feature, id, name)`; integrate with semantic validation before generation.
- [x] Verify schema/feature contract smoke and full Release CI: Actions run 44867721617 passed (31 Python, 99 .NET, Release FullBuild, Studio, schema 15/15, status 4/4, relationships 15/15, API smoke).
- [x] Commit feature contracts and record evidence in `tasks/tasks.json`; completion commit `4d8c43f`.

### Task 3: B-05 — Workflow, transitions and errors

**Blueprint:** `docs/merlin/tasks/B-05.md`

**Interfaces:** consumes B-04 feature and B-03 status contracts; produces typed `WorkflowContract`, deterministic transition preview and stable terminal error codes.

- [x] Add tests for New → Qualified via Qualify, terminal-state preview error code, unknown state/trigger rejection, schema shape and allowed cycles.
- [x] Implement `WorkflowBinder.Bind` and `AllowedTransitions`; integrate semantic validation before generation.
- [x] Add additive workflow manifest schema, CRM LeadLifecycle fixture and CLI `--workflow-preview`.
- [x] Register workflow smoke in `scripts/verify.sh` and guard registration in bootstrap tests.
- [x] Diagnose CI harness mismatch: Release FullBuild followed by default Debug `dotnet run --no-build`; update focused smoke to explicitly run Release.
- [x] Verify integrated Release run `44873551666` on SHA `cea5f64e1c15f229717b6fe6977d995630330f74`; workflow smoke passed 6 tests.
- [x] Mark B-05 DONE in registry and blueprint.

### Task 4: B-06 — Roles, permissions and scopes

**Blueprint:** `docs/merlin/tasks/B-06.md`

**Interfaces:** consumes B-04 feature/action IDs and entity fields; produces `RoleDefinition`, effective permission matrices and stable `PermissionPolicy`. Generated app authorization is separate from Control API workspace roles in F-04.

- [x] Add test-first acceptance suite for Viewer list-only, Editor inherited list + workspace Update, owner-scope field validation, inheritance cycles, deny-by-default lookup and order-independent output.
- [x] Add additive `roles`/`grants` manifest schema and CRM Viewer/Editor fixture.
- [x] Implement `PermissionBinder.Bind(manifest, entities, features)` and `GetRequiredPolicy(matrix, featureId, action)`.
- [x] Integrate permission binding into semantic validation and expose CLI matrix/policy previews.
- [x] Verify permission smoke 8/8 and integrated Release run `44873551666` on SHA `cea5f64e1c15f229717b6fe6977d995630330f74`.
- [x] Correct preview role to project-qualified `crm.Editor`; mark B-06 DONE.

### Task 5: B-07 — Field, database and business validators

**Blueprint:** `docs/merlin/tasks/B-07.md`

**Interfaces:** consumes B-02 fields and B-04 features; produces typed `RuleContract` metadata for FluentValidation, DB unique constraints and DI custom validators.

- [x] Add six test-first acceptance cases for Amount minimum/error code, unique Email mapping, async fixture requirement, unknown field and deterministic ordering.
- [x] Add additive rules schema and CRM Amount/Email/rule fixtures.
- [x] Implement `RuleBinder.Bind(manifest, entities, features)`, required/unique derivation, numeric operands and async fixture enforcement.
- [x] Implement `RuleBinder.Emit(contract, template)` fragments for FluentValidation, EF unique indexes and DI custom sync/async rules.
- [x] Integrate manifest semantic validation and `--rules-preview true`.
- [x] Verify focused RED/GREEN and full Release run `44873551666` on SHA `cea5f64e1c15f229717b6fe6977d995630330f74`; validation smoke passed 6/6.
- [x] Mark the B-07 contract compiler DONE. Runtime validator classes remain BE-04; EF model/index and migration integration remain D-01/D-02/D-03.

### Task 6: B-08 — Canonical Business IR, revisioning and typed diff

**Blueprint:** `docs/merlin/tasks/B-08.md`

**Interfaces:** consumes all B-03–B-07 contracts; produces immutable `BusinessIr`, `Revision`, `TypedChange[]`, canonical UTF-8 bytes and lowercase SHA-256 digest.

- [x] Confirm prerequisites B-03–B-07 are DONE and passed integrated Release run `44873551666`.
- [ ] Add tests for JSON property-order invariance, stable-ID rename vs delete/add, type/nullability breaking changes and two writers using the same base revision.
- [ ] Verify RED; implement `BusinessIrCompiler.Compile(manifests, previousRevision?)` and `RevisionDiffer.Compare(oldIr, newIr)`.
- [ ] Keep compilation pure; use stable IDs for identity and preserve business-significant list order.
- [ ] Verify canonical snapshots for CRM, HRM and Inventory plus all previous contracts.
- [ ] Commit `[BF-B-08] add canonical business IR and revision diff`; record evidence.

## M2 — Database and backend emitters

### Task 7: D-01 — IR to EF Core entity model

**Blueprint:** `docs/merlin/tasks/D-01.md`

- [ ] Add tests mapping Business IR entities/fields/relationships to EF Core metadata without database IO.
- [ ] Implement the narrow EF Core model adapter and explicit configuration ownership.
- [ ] Verify generated model metadata for CRM, HRM and Inventory.
- [ ] Commit `[BF-D-01] map business IR to EF Core model`.

### Task 8: D-02 — Primary keys, foreign keys, indexes and constraints

**Blueprint:** `docs/merlin/tasks/D-02.md`

- [ ] Add tests for PK/FK type matching, unique/index metadata, delete behavior and required/nullability rules.
- [ ] Emit EF Core configuration and constraints; do not hand-build a persistence engine.
- [ ] Verify model metadata and migration snapshot tests.
- [ ] Commit `[BF-D-02] generate database keys and constraints`.

### Task 9: D-03 — Schema diff and migrations

**Blueprint:** `docs/merlin/tasks/D-03.md`

- [ ] Add tests for additive, rename, nullable-to-required, destructive and incompatible schema changes.
- [ ] Use EF Core/dotnet-ef for migration generation; BusinessForge computes the safety classification and review metadata.
- [ ] Verify generated migration scripts without applying them to a production database.
- [ ] Commit `[BF-D-03] generate reviewed schema migrations`.

### Task 10: D-04 — Seed data and demo fixtures

**Blueprint:** `docs/merlin/tasks/D-04.md`

- [ ] Add deterministic CRM/HRM/Inventory seed fixtures with explicit business IDs.
- [ ] Generate idempotent seed artifacts and test repeated execution.
- [ ] Verify no real credentials or environment-specific values enter fixtures.
- [ ] Commit `[BF-D-04] generate deterministic seed fixtures`.

### Task 11: D-05 — Migration safety and dry-run approval

**Blueprint:** `docs/merlin/tasks/D-05.md`

- [ ] Add tests proving destructive changes produce a blocked/approval-required report.
- [ ] Implement dry-run report, risk classification, expected schema digest and explicit apply gate.
- [ ] Verify normal generation/build never applies migrations.
- [ ] Commit `[BF-D-05] add migration dry run approval gate`.

### Task 12: BE-01 — Clean Architecture project scaffolding

**Blueprint:** `docs/merlin/tasks/BE-01.md`

- [ ] Probe the pinned CleanArchitecture template 10.8.0 and record all generated package references and licenses.
- [ ] Add a failing dependency-policy test for prohibited/unapproved AutoMapper and MediatR paths; resolve them through approved Mapster/direct DI or a documented approved alternative.
- [ ] Generate Domain, Application, Infrastructure, Web and test projects using the pinned template; normalize references and preserve ownership.
- [ ] Verify Release restore/build and dependency audit.
- [ ] Commit `[BF-BE-01] scaffold licensed clean architecture application`.

### Task 13: BE-02 — CRUD commands, queries, DTOs and endpoints

**Blueprint:** `docs/merlin/tasks/BE-02.md`

- [ ] Add independent behavior tests for list/detail/create/update/delete and stable operation IDs.
- [ ] Generate typed request/response DTOs, vertical-slice handlers and Minimal API endpoints from IR; use EF Core and DI.
- [ ] Verify API contract and generated application Release build.
- [ ] Commit `[BF-BE-02] generate CRUD endpoints and handlers`.

### Task 14: BE-03 — Custom business action and handler extension

**Blueprint:** `docs/merlin/tasks/BE-03.md`

- [ ] Add a CRM AssignLead test covering authorization, validation, handler execution and result mapping.
- [ ] Generate a typed handler interface and DI registration; keep custom business orchestration in a custom-owned extension point.
- [ ] Verify generated default and custom handler behavior.
- [ ] Commit `[BF-BE-03] generate custom business handler extensions`.

### Task 15: BE-04 — Business validation and domain invariants

**Blueprint:** `docs/merlin/tasks/BE-04.md`

- [ ] Add tests for each independent rule example, including invalid and valid values.
- [ ] Generate FluentValidation adapters and explicit domain invariant methods; preserve stable error codes.
- [ ] Verify server-side validation and database constraints agree.
- [ ] Commit `[BF-BE-04] generate business validators and invariants`.

### Task 16: BE-05 — Workflow to typed C# state transitions

**Blueprint:** `docs/merlin/tasks/BE-05.md`

- [ ] Add tests for valid transitions, guards, terminal states and invalid triggers.
- [ ] Use Stateless through a BusinessForge workflow adapter; generate typed state/trigger mapping and exportable transition metadata.
- [ ] Verify workflow simulation and generated application behavior.
- [ ] Commit `[BF-BE-05] generate typed workflow state machines`.

### Task 17: BE-06 — Authorization and resource-scope policies

**Blueprint:** `docs/merlin/tasks/BE-06.md`

- [ ] Add tests for role/action/scope policy mapping and cross-tenant denial.
- [ ] Generate ASP.NET Core authorization policies and resource handlers from B-06 contracts.
- [ ] Verify workspace isolation and generated application authorization independently.
- [ ] Commit `[BF-BE-06] generate resource authorization policies`.

### Task 18: BE-07 — Incremental generation and custom code ownership

**Blueprint:** `docs/merlin/tasks/BE-07.md`

- [ ] Add tests for unchanged inputs, changed generated files, custom-owned files, removed business IDs and duplicate output collisions.
- [ ] Implement a single ownership manifest and deterministic diff/staging writer; do not create a second writer in AR-03.
- [ ] Verify second generation with unchanged inputs produces an empty diff.
- [ ] Commit `[BF-BE-07] add safe incremental generation ownership`.

## M3 — Architecture Engine and compiler

### Task 19: AR-01 — Versioned Architecture Profile and capability catalog

**Blueprint:** `docs/merlin/tasks/AR-01.md`

- [ ] Add profile schema/catalog tests for the exact default profile and unsupported combinations.
- [ ] Implement `ArchitectureProfileCatalog`, `ArchitectureProfileValidator`, `ArchitectureProfileResolver` and idempotent `ProjectSettingsMigrator`.
- [ ] Add additive GenerationJob profile snapshot/digest fields and include profile/toolchain digests in idempotency fingerprint.
- [ ] Verify PostgreSQL migration and enqueue snapshot tests.
- [ ] Commit `[BF-AR-01] add versioned architecture profiles`.

### Task 20: AR-02 — Deterministic GenerationPlan compiler

**Blueprint:** `docs/merlin/tasks/AR-02.md`

- [ ] Add pure unit tests for project graph, reference rules, stable namespaces, duplicate outputs and cycles.
- [ ] Implement `GenerationPlanCompiler`, `ArchitectureLayoutResolver`, `ProjectGraphBuilder`, `NamespaceResolver` and `GeneratorStepPlanner`.
- [ ] Verify CRM, HRM and Inventory compile without project-name conditionals; same inputs produce byte-identical plan bytes/digest.
- [ ] Commit `[BF-AR-02] compile deterministic generation plans`.

### Task 21: AR-03 — OSS-first adapter registry and orchestration

**Blueprint:** `docs/merlin/tasks/AR-03.md`

- [ ] Add tests for adapter version resolution, missing adapters, DAG ordering, cancellation and declared output validation.
- [ ] Implement `IGenerationAdapter`, `GeneratorAdapterRegistry`, `GenerationOrchestrator` and safe `ProcessRunner`; reuse BE-07 ownership/staging.
- [ ] Verify no shell-string interpolation of untrusted values and no undeclared writes.
- [ ] Commit `[BF-AR-03] add generation adapter orchestration`.

### Task 22: AR-04 — Architecture conformance and generated-project validation

**Blueprint:** `docs/merlin/tasks/AR-04.md`

- [ ] Add tests for forbidden project references, invalid namespaces, cross-context references and unapproved packages.
- [ ] Implement Release `BuildCompiler`, MSBuild project graph reader and Roslyn-based conformance rules.
- [ ] Keep build and architecture conformance as separate machine-readable reports.
- [ ] Verify first-profile generated project and stable diagnostic codes.
- [ ] Commit `[BF-AR-04] validate generated architecture conformance`.

### Task 23: AR-05 — Connect application generation to GenerationWorker

**Blueprint:** `docs/merlin/tasks/AR-05.md`

- [ ] Add integration tests proving worker consumes pinned manifest/profile/toolchain snapshots.
- [ ] Implement `BusinessApplicationGenerationExecutor.GenerateAsync(job, ct)` behind existing `IGenerationExecutor`.
- [ ] Reuse existing leases, retry, cancellation, attempt fencing, artifact store, workspace scope and hash verification.
- [ ] Verify independent CRM/HRM/Inventory generation, Release build, conformance, artifact retrieval and tamper rejection.
- [ ] Commit `[BF-AR-05] execute real application generation jobs`.

## M4 — Frontend generator and Business Studio

### Task 24: FE-01 — React template, routing and layouts

**Blueprint:** `docs/merlin/tasks/FE-01.md`

- [ ] Add generated-app route/layout tests and responsive smoke coverage.
- [ ] Reuse React/Vite; add only the pinned routing/resource dependencies required by the profile.
- [ ] Verify mobile and desktop production builds.
- [ ] Commit `[BF-FE-01] add generated React application shell`.

### Task 25: FE-02 — OpenAPI TypeScript client generation

**Blueprint:** `docs/merlin/tasks/FE-02.md`

- [ ] Add contract fixtures for nullable values, enums, operation IDs and error responses.
- [ ] Use NSwag to generate typed clients from the generated API contract.
- [ ] Verify deterministic output and TypeScript compilation.
- [ ] Commit `[BF-FE-02] generate OpenAPI TypeScript clients`.

### Task 26: FE-03 — CRUD list/create/edit/detail templates

**Blueprint:** `docs/merlin/tasks/FE-03.md`

- [ ] Add behavior tests for list filtering, pagination, detail, create/edit forms and validation errors.
- [ ] Reuse Refine MIT resource primitives and generated clients; avoid custom CRUD state engines.
- [ ] Verify responsive layout, keyboard flow and generated app build.
- [ ] Commit `[BF-FE-03] generate CRUD resource screens`.

### Task 27: FE-04 — Role-based navigation and workflow actions

**Blueprint:** `docs/merlin/tasks/FE-04.md`

- [ ] Add tests that hide/disable actions by generated policy and refresh authorization after scope change.
- [ ] Generate navigation and workflow action descriptors from B-05/B-06.
- [ ] Verify server authorization remains authoritative.
- [ ] Commit `[BF-FE-04] generate role aware navigation`.

### Task 28: FE-05 — Custom UI extensions and regenerate protection

**Blueprint:** `docs/merlin/tasks/FE-05.md`

- [ ] Add tests for custom-owned component preservation and generated component updates.
- [ ] Reuse BE-07 ownership manifest and extension points.
- [ ] Verify regeneration creates a diff only for generated-owned files.
- [ ] Commit `[BF-FE-05] protect custom frontend extensions`.

### Task 29: ST-01 — Multi-project dashboard and repository binding

**Blueprint:** `docs/merlin/tasks/ST-01.md`

- [ ] Add authenticated project dashboard tests, workspace-switch race tests and 409 duplicate-slug behavior.
- [ ] Implement session-aware project catalog and repository binding UI; abort stale requests and clear scoped cache.
- [ ] Use existing style tokens: Inter/system fallback, #f5f7fb canvas, #ffffff surface, #162239 text, #dfe5ee border, #3157a7 accent.
- [ ] Verify `npm --prefix studio run build` and API integration tests.
- [ ] Commit `[BF-ST-01] add authenticated multi-project dashboard`.

### Task 30: ST-02 — Graphical entity/field/relation editor

**Blueprint:** `docs/merlin/tasks/ST-02.md`

- [ ] Add editor state and contract tests for entity/field/relation edits and validation errors.
- [ ] Implement graph/editor UI against the canonical manifest draft; save with expected revision.
- [ ] Verify no direct generated-file editing and no stale workspace state.
- [ ] Commit `[BF-ST-02] add business model editor`.

### Task 31: ST-03 — Feature and Business Rule editor

**Blueprint:** `docs/merlin/tasks/ST-03.md`

- [ ] Add tests for typed inputs/outputs, workflow steps and independent rule examples.
- [ ] Implement feature/rule editor on B-04/B-05/B-07 contracts.
- [ ] Verify save/reload and validation diagnostics.
- [ ] Commit `[BF-ST-03] add feature and business rule editor`.

### Task 32: ST-04 — API and validation designer

**Blueprint:** `docs/merlin/tasks/ST-04.md`

- [ ] Add tests for route/verb/operation ID uniqueness and rule-to-validator mapping.
- [ ] Implement API/validation designer using the canonical contracts.
- [ ] Verify API preview matches NSwag/OpenAPI output.
- [ ] Commit `[BF-ST-04] add API and validation designer`.

### Task 33: ST-05 — Permission and revision-diff reviewer

**Blueprint:** `docs/merlin/tasks/ST-05.md`

- [ ] Add tests for permission matrix and stable-ID diff rendering.
- [ ] Implement revision compare and approval view; conflicts retain the user's draft.
- [ ] Verify keyboard accessibility and workspace isolation.
- [ ] Commit `[BF-ST-05] add permissions and revision diff review`.

### Task 34: ST-06 — Code explorer and build/test result views

**Blueprint:** `docs/merlin/tasks/ST-06.md`

- [ ] Add tests for source references, build reports, test results and artifact links.
- [ ] Implement read-only code/log explorer and job status view.
- [ ] Verify artifacts are fetched only through authenticated scoped endpoints.
- [ ] Commit `[BF-ST-06] add code and build result explorer`.

## M5 — Visualization and test engine

### Task 35: V-01 — MSBuild/Roslyn C# symbol index

**Blueprint:** `docs/merlin/tasks/V-01.md`

- [ ] Add tests for symbol identity, source spans and incremental index updates.
- [ ] Use MSBuild evaluation and Roslyn symbols; store stable source references.
- [ ] Verify line/column base conversion and project isolation.
- [ ] Commit `[BF-V-01] index generated CSharp symbols`.

### Task 36: V-02 — React/TypeScript source mapping

**Blueprint:** `docs/merlin/tasks/V-02.md`

- [ ] Add tests for generated TypeScript symbols and source-map links.
- [ ] Reuse TypeScript compiler/source maps where possible.
- [ ] Verify source references map to the correct generated project.
- [ ] Commit `[BF-V-02] index generated TypeScript sources`.

### Task 37: V-03 — Unified business-to-code graph

**Blueprint:** `docs/merlin/tasks/V-03.md`

- [ ] Add tests linking stable business IDs to generated symbols, endpoints, DB objects and UI resources.
- [ ] Implement graph nodes/edges and impact traversal.
- [ ] Verify missing source mappings are explicit diagnostics, not guessed links.
- [ ] Commit `[BF-V-03] build business to code graph`.

### Task 38: V-04 — React Flow, ERD and Mermaid sequence views

**Blueprint:** `docs/merlin/tasks/V-04.md`

- [ ] Add deterministic graph/ERD/sequence fixtures.
- [ ] Use React Flow for interactive nodes, Mermaid for sequence views and existing metadata for ERD.
- [ ] Verify responsive layout, keyboard navigation and graph consistency.
- [ ] Commit `[BF-V-04] visualize business and execution graphs`.

### Task 39: V-05 — Click-to-source and impact analysis

**Blueprint:** `docs/merlin/tasks/V-05.md`

- [ ] Add tests for source navigation and impacted artifact calculation after business changes.
- [ ] Implement click-to-source and stable-ID impact traversal.
- [ ] Verify stale/deleted source references resolve to diagnostics.
- [ ] Commit `[BF-V-05] add source navigation and impact analysis`.

### Task 40: T-01 — Rule test-case designer and simulation

**Blueprint:** `docs/merlin/tasks/T-01.md`

- [ ] Add tests for rule examples, generated cases and deterministic simulation.
- [ ] Implement rule test designer against B-07 examples; no network call without an explicit fixture.
- [ ] Verify each business rule has independent expected results.
- [ ] Commit `[BF-T-01] add rule test designer`.

### Task 41: T-02 — Generate NUnit domain/unit tests

**Blueprint:** `docs/merlin/tasks/T-02.md`

- [ ] Add tests proving generated tests derive from business examples, not only generated implementation.
- [ ] Generate NUnit/xUnit test projects using pinned templates and stable test IDs.
- [ ] Verify Release test execution.
- [ ] Commit `[BF-T-02] generate business domain tests`.

### Task 42: T-03 — Testcontainers PostgreSQL integration

**Blueprint:** `docs/merlin/tasks/T-03.md`

- [ ] Add integration tests for migrations, constraints, transactions and concurrency.
- [ ] Reuse Testcontainers PostgreSQL; isolate containers and cleanup.
- [ ] Verify migration tests do not target a developer or production database.
- [ ] Commit `[BF-T-03] add generated postgres integration tests`.

### Task 43: T-04 — Playwright end-to-end tests

**Blueprint:** `docs/merlin/tasks/T-04.md`

- [ ] Add end-to-end tests for login, workspace scope, CRUD and workflow actions.
- [ ] Reuse Playwright and generated test selectors/contracts.
- [ ] Verify deterministic test data and teardown.
- [ ] Commit `[BF-T-04] add generated application e2e tests`.

### Task 44: T-05 — Test profile switching and quality gates

**Blueprint:** `docs/merlin/tasks/T-05.md`

- [ ] Add tests for supported profile switch, unsupported profile rejection and gate reports.
- [ ] Implement profile-aware test selection and quality-gate aggregation.
- [ ] Verify a profile cannot pass on tests belonging to another profile.
- [ ] Commit `[BF-T-05] add profile quality gates`.

### Task 45: T-06 — Regression, concurrency and regeneration tests

**Blueprint:** `docs/merlin/tasks/T-06.md`

- [ ] Add multi-run determinism, concurrent revision, worker retry and ownership regression tests.
- [ ] Reuse existing job lifecycle and BE-07 output ownership.
- [ ] Verify repeat generation produces no diff and concurrent writes produce explicit conflict.
- [ ] Commit `[BF-T-06] add generation regression coverage`.

## M6 — GitHub integration

### Task 46: G-01 — GitHub App connections and scoped tokens

**Blueprint:** `docs/merlin/tasks/G-01.md`

- [ ] Add tests for credential reference storage, permission scope and token expiry.
- [ ] Implement GitHub App connection metadata; never store plaintext installation secrets in project settings.
- [ ] Verify least-privilege and redacted diagnostics.
- [ ] Commit `[BF-G-01] add scoped github app connections`.

### Task 47: G-02 — Project-to-repository mapping

**Blueprint:** `docs/merlin/tasks/G-02.md`

- [ ] Add tests for owner/repository/branch mapping and workspace ownership.
- [ ] Implement repository binding with expected version and main-branch policy.
- [ ] Verify one workspace cannot bind or inspect another workspace's repository credentials.
- [ ] Commit `[BF-G-02] map projects to repositories`.

### Task 48: G-03 — Fetch main and generation-job lock

**Blueprint:** `docs/merlin/tasks/G-03.md`

- [ ] Add tests for remote SHA snapshot, lock acquisition/expiry and duplicate generation requests.
- [ ] Implement main snapshot fetch and workspace/project-scoped generation lock.
- [ ] Verify lock release on cancellation/failure.
- [ ] Commit `[BF-G-03] snapshot main and lock generation`.

### Task 49: G-04 — Isolated snapshot generation from main

**Blueprint:** `docs/merlin/tasks/G-04.md`

- [ ] Add tests for isolated checkout, clean staging and no mutation of the user's working copy.
- [ ] Implement per-job source snapshot and deterministic apply diff.
- [ ] Verify path and workspace isolation.
- [ ] Commit `[BF-G-04] generate from isolated main snapshot`.

### Task 50: G-05 — Generation ID, commit and audit metadata

**Blueprint:** `docs/merlin/tasks/G-05.md`

- [ ] Add tests for generation ID, commit metadata, artifact digest and audit linkage.
- [ ] Persist immutable generation receipt.
- [ ] Verify retries do not create duplicate generation records.
- [ ] Commit `[BF-G-05] record generation and audit metadata`.

### Task 51: G-06 — Fast-forward main push and conflict handling

**Blueprint:** `docs/merlin/tasks/G-06.md`

- [ ] Add tests for fast-forward success, remote-ahead conflict, non-fast-forward rejection and user-visible diff.
- [ ] Implement a separately authorized fast-forward-only publisher; no force push or implicit push.
- [ ] Verify the remote SHA before and after publication.
- [ ] Commit `[BF-G-06] publish verified fast forward to main`.

### Task 52: G-07 — Remote SHA verification, retry and status

**Blueprint:** `docs/merlin/tasks/G-07.md`

- [ ] Add tests for stale SHA, retry after ambiguous network result and status reconciliation.
- [ ] Implement remote receipt verification and idempotent status recovery.
- [ ] Verify no blind retry can overwrite a newer main.
- [ ] Commit `[BF-G-07] verify remote publication receipts`.

## M7 — CLI, demo, MCP and execution graph

### Task 53: C-01 — CLI create/import multiple projects

**Blueprint:** `docs/merlin/tasks/C-01.md`

- [ ] Add CLI contract tests for create/import/list and invalid input.
- [ ] Reuse the Control API contracts and typed manifest commands.
- [ ] Verify CRM/HRM/Inventory and a new project are handled without hardcoded names.
- [ ] Commit `[BF-C-01] add project create and import cli`.

### Task 54: C-02 — CLI generate/diff/apply

**Blueprint:** `docs/merlin/tasks/C-02.md`

- [ ] Add tests for deterministic plan, preview diff, expected revision and explicit apply.
- [ ] Implement CLI commands over the same compiler/job APIs; do not duplicate generator logic.
- [ ] Verify generation does not publish or apply migrations implicitly.
- [ ] Commit `[BF-C-02] add generation diff and apply cli`.

### Task 55: C-03 — CLI build and test

**Blueprint:** `docs/merlin/tasks/C-03.md`

- [ ] Add tests for Release build/test invocation, cancellation and machine-readable output.
- [ ] Implement commands using pinned toolchain commands and process runner.
- [ ] Verify exit codes and diagnostics are preserved.
- [ ] Commit `[BF-C-03] add build and test cli`.

### Task 56: C-04 — Aspire demo, seed and artifacts

**Blueprint:** `docs/merlin/tasks/C-04.md`

- [ ] Add demo acceptance tests for API, frontend, PostgreSQL and seed fixtures.
- [ ] Reuse .NET Aspire only if it is compatible and approved by dependency audit.
- [ ] Verify local startup/teardown and artifact retrieval.
- [ ] Commit `[BF-C-04] add runnable application factory demo`.

### Task 57: C-05 — MacbookLocal MCP adapter

**Blueprint:** `docs/merlin/tasks/C-05.md`

- [ ] Add MCP contract tests for scoped project discovery, generation status and artifact access.
- [ ] Implement a narrow adapter over existing CLI/API contracts; no duplicate business logic.
- [ ] Verify explicit tool schemas, authorization and redacted errors.
- [ ] Commit `[BF-C-05] add macbook local mcp adapter`.

### Task 58: C-06 — Acceptance tests and release across CRM, Inventory and HRM

**Blueprint:** `docs/merlin/tasks/C-06.md`

- [ ] Add independent end-to-end acceptance fixtures for all three sample domains.
- [ ] Run the complete application-factory workflow for each domain.
- [ ] Verify generated projects build, tests pass, conformance is clean and repeat generation is empty.
- [ ] Commit `[BF-C-06] verify crm inventory hrm factory release`.

### Task 59: EX-01 — Reusable feature/method registry

**Blueprint:** `docs/merlin/tasks/EX-01.md`

- [ ] Add tests for stable feature/method identity, duplicate registration and version compatibility.
- [ ] Implement a registry over typed business feature contracts.
- [ ] Verify lookup is deterministic and workspace-safe.
- [ ] Commit `[BF-EX-01] add reusable feature method registry`.

### Task 60: EX-02 — Execution graph DSL and dependency validation

**Blueprint:** `docs/merlin/tasks/EX-02.md`

- [ ] Add tests for DAG validation, missing references, cycles and stable topological ordering.
- [ ] Implement typed execution graph contracts; reuse existing orchestration primitives where possible.
- [ ] Verify deterministic graph serialization.
- [ ] Commit `[BF-EX-02] add typed execution graph dsl`.

### Task 61: EX-03 — Async/await/parallel C# mapping

**Blueprint:** `docs/merlin/tasks/EX-03.md`

- [ ] Add tests for sequential/parallel dependency behavior and cancellation propagation.
- [ ] Map graph execution to native C# async/await and bounded Task scheduling.
- [ ] Verify no unbounded parallel fan-out.
- [ ] Commit `[BF-EX-03] map execution graph to async code`.

### Task 62: EX-04 — Durable background jobs and scheduling

**Blueprint:** `docs/merlin/tasks/EX-04.md`

- [ ] Add tests for durable enqueue, retries, cancellation and recurring schedule semantics.
- [ ] Reuse existing BackgroundService/job registry; add Quartz.NET only for recurring schedules.
- [ ] Verify idempotency and safe shutdown.
- [ ] Commit `[BF-EX-04] add durable workflow scheduling`.

### Task 63: EX-05 — Typed external API client and resilience policies

**Blueprint:** `docs/merlin/tasks/EX-05.md`

- [ ] Add tests for typed request/response, timeout, retry eligibility and idempotency.
- [ ] Use NSwag or official OpenAPI generation plus standard HttpClient resilience.
- [ ] Verify secrets remain references and never enter generated source.
- [ ] Commit `[BF-EX-05] add typed external api adapters`.

### Task 64: EX-06 — Custom handler/validator registry

**Blueprint:** `docs/merlin/tasks/EX-06.md`

- [ ] Add tests for DI registration, version conflicts and missing handlers.
- [ ] Implement typed extension registries reusing BE-03/BE-04 contracts.
- [ ] Verify custom handlers cannot bypass authorization or ownership.
- [ ] Commit `[BF-EX-06] add custom handler validator registry`.

### Task 65: EX-07 — Outbox, idempotency and execution trace tests

**Blueprint:** `docs/merlin/tasks/EX-07.md`

- [ ] Add tests for transactional outbox, duplicate delivery, replay and trace correlation.
- [ ] Reuse approved persistence and telemetry packages; add only the minimal outbox adapter.
- [ ] Verify failure recovery and end-to-end trace IDs.
- [ ] Commit `[BF-EX-07] add outbox idempotency and trace tests`.

### Task 66: BOOT-03 — Link an existing external project

**Blueprint:** `docs/merlin/tasks/BOOT-03.md`

- [ ] Add tests for clone/link/symlink behavior, duplicate project binding, path traversal and missing repository.
- [ ] Implement project linking without adding connected repository contents to the BusinessForge source tree.
- [ ] Verify generated app and platform repo boundaries.
- [ ] Commit `[BF-BOOT-03] link external project safely`.

## Verification and completion contract

For every product task:

1. Read the exact task blueprint and source entrypoints before editing.
2. Add/adjust the behavior test first and observe the expected failure.
3. Implement the smallest compatible change; use systematic debugging for unexpected failures.
4. Run focused tests, then the full `bash scripts/verify.sh` Release pipeline.
5. Inspect the diff and run a separate review pass before declaring the task done.
6. Update only that task's status and evidence in `tasks/tasks.json`; update `tasks/ROADMAP.md` and the active progress summary when their counts change.
7. Commit with the task ID; push to `main` only if the remote SHA is still the expected parent and the update is fast-forward.
8. Record commit SHA, test command/result, artifact/report digest and current remote SHA.

**Do not mark DONE** when a test could not run, when CI is still red, when only documentation exists, or when a dependency remains unsupported. If a task cannot be completed in this execution environment, keep it TODO/BLOCKED and record the precise external prerequisite instead of inventing evidence.

## Current execution snapshot

- Baseline commit before this plan: `61ede3bec520b09486c8e25feaf8fe1fa3336b5e`.
- Registry: 83 tasks; 17 DONE; 66 TODO; 0 IN_PROGRESS; 0 BLOCKED.
- CI baseline failure: `tests/test_bootstrap.py::TaskRegistryTests::test_has_all_roadmap_tasks` asserts 69 non-BOOT tasks, but the registry contains 74. Runner setup and dependency bootstrap succeeded; the full Release suite was not reached.
- First action: repair this stale assertion dynamically, push one verified commit, then proceed to B-03.
