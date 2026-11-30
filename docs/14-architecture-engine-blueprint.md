# BusinessForge — Architecture Engine & Compiler Blueprint

- Status: implementation blueprint; all proposed code remains TODO until task evidence is committed.
- Reviewed baseline: main at 6be7d603b2320122ad583d982b2b117eba317b1d.
- Main tasks: B-03–B-08, AR-01–AR-05, D-01–D-05 and BE-01–BE-07.
- Decision: preserve the current Control API, ModelGen proof, Studio, job lifecycle and worker. Add the missing business compiler and generation pipeline behind explicit seams.

## 1. Product goal

BusinessForge is an application factory, not only a CRUD scaffolder. Input is a versioned business definition plus an explicit architecture profile. Output is an independently buildable and testable application repository.

Required pipeline:

1. Validate manifest structure and semantic references.
2. Compile manifest into typed, canonical Business IR.
3. Resolve and validate an explicit architecture profile.
4. Compile IR + profile + pinned toolchain into a deterministic GenerationPlan.
5. Execute the plan through OSS generators and narrow BusinessForge adapters.
6. Compile generated source with the real language toolchains.
7. Run architecture conformance and business acceptance tests.
8. Store source, reports and diagnostics as immutable job artifacts.
9. Publish only after quality gates; GitHub publication remains G-01–G-07.

Model generation is not application generation. A successful build is not proof of architectural conformance. These are separate stages and reports.

## 2. Verified current state — distinguish shipped code from plans

| Area | Current implementation | Missing capability |
|---|---|---|
| Business manifest | v1 JSON Schema, NJsonSchema validation and custom semantic checks | Typed IR, stable revision graph and typed diff |
| ModelGen | Program.cs reads JsonDocument and emits C#/TS with StringBuilder | Modular emitter pipeline and business-to-application compiler |
| Build | ValidateBusiness, GenerateModels, BuildBackend, BuildFrontend, FullBuild | CompileBusinessIR, GenerateBackend, OpenAPI/client/test and architecture gates |
| App scaffold | new-generated-app.sh invokes pinned CleanArchitecture template | Manifest-to-project mapping and safe dependency normalization |
| Control API | Auth, workspace/project registry, PostgreSQL job registry, artifact store and generation endpoints | Full application-generation execution |
| Worker | GenerationWorker supports claims, leases, retry/fencing and IGenerationExecutor | PinnedManifestGenerationExecutor currently stores manifest.json only; it does not generate an application |
| Generated app | CRM/HRM/Inventory manifests and C#/TS model proof | EF persistence, API, frontend, workflows, tests and deployable application |

The worker seam already exists: IGenerationExecutor. Implement a real executor behind it; do not replace lease, retry, artifact-integrity or workspace-isolation mechanisms.

GenerationJob currently pins ManifestSnapshot and ManifestSha256, but not an architecture profile. AR-01 must add an additive, backward-compatible profile snapshot before AR-05 executes real generation.

## 3. Architecture vocabulary — independent dimensions

Do not model every named pattern as a mutually exclusive application template.

| Dimension | Values | Meaning |
|---|---|---|
| Deployment topology | ModularMonolith, Microservices | Deployment/process boundaries |
| Application dependency style | CleanArchitecture, Hexagonal, Layered | Dependency direction and project structure |
| Domain modeling | DDDTactical, TransactionScript | Modeling of business rules and state |
| Code organization | VerticalSlice, Layered | Organization of use cases and source |
| API/presentation | MinimalApi, MVC, ReactSPA, MVVM | Server and client presentation |
| Persistence | EFCore + provider | Storage adapter and schema tooling |
| Integration | REST, gRPC, Messaging | Communication between modules/processes |
| Use-case pattern | CommandQuery, CRUD, Workflow | Operation modeling; CQRS can coexist with DDD and either deployment topology |

Clean Architecture is not a deployment topology. Microservices is not a CRUD layer. DDD is not a project template. CQRS does not require a message broker or microservices. MVC and MVVM are presentation patterns, not replacements for backend architecture.

Microservices must split by bounded context/business capability, never one service per entity by default. The profile schema keeps dimensions independent and validates only combinations with implemented generator support.

## 4. Target architecture

```mermaid
flowchart TD
    M["Business manifest"] --> V["Schema + semantic validation"]
    P["Versioned architecture profile"] --> PV["Profile / capability validation"]
    V --> IR["Typed canonical Business IR"]
    IR --> PLAN["GenerationPlan compiler"]
    PV --> PLAN
    T["Pinned toolchain catalog"] --> PLAN
    PLAN --> ORCH["Generation orchestrator"]
    ORCH --> SCAFF["dotnet template / scaffold adapters"]
    ORCH --> MODEL["NJsonSchema adapters"]
    ORCH --> SRC["Scriban source templates"]
    ORCH --> DB["EF Core / dotnet-ef adapters"]
    ORCH --> API["OpenAPI / NSwag adapters"]
    ORCH --> UI["React / Refine adapters"]
    SCAFF --> OUT["Staging application workspace"]
    MODEL --> OUT
    SRC --> OUT
    DB --> OUT
    API --> OUT
    UI --> OUT
    OUT --> BUILD["Release build + tests"]
    BUILD --> CONFORM["Architecture conformance"]
    CONFORM --> ART["Immutable artifacts + reports"]
    ART --> PUBLISH["GitHub main publisher (G-01–G-07)"]
```

### Platform repository versus generated application

BusinessForge itself remains a modular .NET/React platform:

- Control plane: workspace, project registry, authentication, metadata, job and artifact APIs.
- Generation plane: pinned inputs, IR compiler, profile resolver, plan compiler, adapters, compiler and validation.
- Application plane: independently generated project with its own database, frontend, API and workers.
- Publication plane: isolated checkout, diff, quality gate and fast-forward main update.

Generated applications must build independently. They must not reference BusinessForge platform assemblies unless a separately approved reusable runtime contract is required.

## 5. First supported architecture profile

Implement one complete profile before advertising many partially working profiles.

Profile ID: **modular-monolith-clean-ddd-vslice**  
Version: **1.0.0**

| Dimension | Value |
|---|---|
| Deployment | ModularMonolith |
| Application architecture | CleanArchitecture |
| Domain model | DDDTactical |
| Code organization | VerticalSlice |
| API | ASP.NET Core MinimalApi |
| Frontend | ReactSPA |
| Persistence | EFCore + PostgreSQL/Npgsql |
| Integration | REST |
| Use cases | Typed commands/queries and explicit CRUD contracts |

DDD tactical means aggregates/value objects are generated only where business invariants or identity rules justify them. Do not wrap every table in an artificial aggregate.

### Generated project layout

```text
generated-app/
  src/
    App.Domain/
      Common/
      Modules/{Module}/Aggregates/
      Modules/{Module}/Entities/
      Modules/{Module}/ValueObjects/
      Modules/{Module}/Events/
    App.Application/
      Common/
      Features/{Feature}/Commands/
      Features/{Feature}/Queries/
      Features/{Feature}/Contracts/
      Features/{Feature}/Validators/
    App.Infrastructure/
      Persistence/Configurations/
      Persistence/Migrations/
      Integrations/
      DependencyInjection.cs
    App.Web/
      Endpoints/
      OpenApi/
      DependencyInjection.cs
  frontend/src/
    app/
    features/{resource}/
    generated/
  tests/
    App.Domain.Tests/
    App.Application.Tests/
    App.Infrastructure.IntegrationTests/
    App.Web.Tests/
```

### Project reference rules

| Project | May reference | Must not reference |
|---|---|---|
| Domain | BCL and approved domain-only packages | Application, Infrastructure, Web, EF Core |
| Application | Domain and approved application abstractions | Infrastructure, Web, concrete database providers |
| Infrastructure | Application, Domain, EF Core/provider and external adapters | Web |
| Web | Application and Infrastructure only at composition root | Persistence implementation inside endpoint handlers |
| Tests | Declared system under test and approved test libraries | Undeclared generated projects |

The first profile is a modular monolith. A future Microservices profile creates one deployable slice per bounded context with independent persistence and contracts; it must not duplicate the whole monolith into N services.

## 6. Architecture profile contract

The profile is versioned configuration, not a prompt-only instruction.

Required fields:
- schemaVersion, id, version
- deploymentTopology, applicationArchitecture, domainModel, codeOrganization
- apiPresentation, frontendPresentation, persistenceProvider, integrationStyles
- enabledCapabilities and toolchain constraints

Project settings store the selected profile ID and exact version. At enqueue, BusinessForge resolves the profile and pins canonical JSON + SHA-256 beside the manifest snapshot. A worker never reloads a mutable latest profile after job creation.

Existing settings without a profile require an explicit migration to the default supported profile. Unknown profile IDs/versions and unsupported combinations fail validation; there is no silent fallback.

## 7. GenerationPlan contract

The plan is immutable, deterministic and has no filesystem side effects.

| Model | Required properties |
|---|---|
| GenerationPlan | planVersion, projectId, manifestDigest, profileId, profileVersion, profileDigest, toolchainDigest, projects[], steps[], outputs[], diagnostics[] |
| ProjectPlan | projectId, relativeRoot, templateId, templateVersion, namespaceRoot, projectKind |
| ProjectReferencePlan | fromProject, toProject, referenceKind |
| GeneratorStep | id, adapterId, adapterVersion, dependsOn[], inputRefs[], outputRefs[], deterministicKey |
| PlannedOutput | relativePath, owner, generatorId, stableBusinessId?, contentKind, required |
| CompilerTarget | targetId, workingDirectory, commandId, configuration, dependsOn[] |
| ArchitectureDiagnostic | code, severity, message, sourcePath?, businessId?, remediation |

Sort unordered collections by stable ID, preserve business-significant order, normalize paths and emit canonical JSON. Same manifest/profile/toolchain inputs must produce the same plan digest.

## 8. Modules, classes and function contracts

All paths and signatures below are proposed. Inspect source before creating files; reuse equivalent existing contracts rather than duplicating them.

### 8.1 Business IR

Keep the current ModelGen proof until typed IR parity is demonstrated.

- **BusinessIrCompiler.Compile(manifestSet, previousRevision?) → BusinessIrCompilationResult**
  - Input: validated manifest DTOs and optional previous IR.
  - Process: resolve type references, normalize IDs, validate semantics, build indexes and canonical serialization.
  - Output: typed IR, digest and diagnostics; no generated files.
- **RevisionDiffer.Compare(oldIr, newIr) → TypedChange[]**
  - Input: two immutable IR snapshots.
  - Process: compare stable IDs; distinguish rename from delete/add; classify breaking/non-breaking changes.
  - Output: deterministic typed diff and risk classification.

### 8.2 Profile module — AR-01

Proposed project: src/BusinessForge.Architecture.

- **ArchitectureProfileCatalog.Get(id, version) → ArchitectureProfile**: load immutable version; unknown ID/version is an error.
- **ArchitectureProfileValidator.Validate(profile, capabilities) → ArchitectureValidationResult**: validate dimensions and supported combinations; return stable diagnostic codes.
- **ArchitectureProfileResolver.Resolve(settings, explicitSelection?) → ResolvedArchitectureProfile**: use exact selected version; never float to latest.
- **ProjectSettingsMigrator.Migrate(settings, fromVersion, toVersion) → MigratedProjectSettings**: preserve existing values and add the documented default profile.
- **GenerationJobRegistry.CreateAsync(...)**: pin profile JSON/digest beside manifest; include all input digests in idempotency fingerprint.

### 8.3 Plan compiler — AR-02

Proposed project: src/BusinessForge.Architecture.

- **GenerationPlanCompiler.Compile(ir, profile, toolchain) → GenerationPlan**: resolve layout, namespace map, project references, output ownership and generator DAG; no IO.
- **ArchitectureLayoutResolver.Resolve(profile) → ProjectLayout**: select a registered layout adapter.
- **ProjectGraphBuilder.Build(layout, boundedContexts) → ProjectGraph**: create projects/references; reject cycles and illegal cross-context references.
- **NamespaceResolver.Resolve(projectId, moduleId, symbolId) → string**: deterministic namespace from stable IDs, not display labels.
- **GeneratorStepPlanner.Plan(ir, layout, toolchain) → GeneratorStep[]**: create DAG and stable topological order.

### 8.4 Generator orchestration — AR-03

Proposed projects: src/BusinessForge.Generation and tools/BusinessForge.Generator.

- **IGenerationAdapter.ExecuteAsync(stepContext, ct) → GenerationStepResult**: one small adapter seam for a library, CLI or template.
- **GeneratorAdapterRegistry.Resolve(adapterId, version) → IGenerationAdapter**: reject missing/unapproved versions.
- **GenerationOrchestrator.ExecuteAsync(plan, workspace, ct) → GenerationResult**: execute steps in staging, verify declared outputs and return diagnostics/artifacts.
- **ProcessRunner.RunAsync(commandId, argumentList, cwd, timeout, ct) → ProcessResult**: use ProcessStartInfo.ArgumentList; never concatenate untrusted input into shell commands.
- **GenerationWriter.Plan/ApplyAsync(...)**: reuse BE-07 ownership, diff, staging and atomic publication; do not create a second writer.

### 8.5 Compiler and conformance — AR-04

- **BuildCompiler.RunAsync(plan, workspace, ct) → BuildReport**: run pinned .NET/Node toolchain in Release; capture exit codes and diagnostics.
- **ArchitectureConformanceValidator.ValidateAsync(plan, workspace, ct) → ArchitectureReport**: read evaluated project references and C# symbols; check profile rules.
- **ProjectReferenceGraphReader.Read(solution) → ProjectGraph**: use MSBuild evaluation, not fragile raw XML parsing alone.
- **CSharpArchitectureRuleAnalyzer.Analyze(compilation, rules) → ArchitectureDiagnostic[]**: use Roslyn symbols/syntax and include file/line plus stable rule code.

### 8.6 Worker integration — AR-05

- **BusinessApplicationGenerationExecutor.GenerateAsync(job, ct) → GenerationArtifactInput[]**
  - Load only pinned manifest/profile/toolchain snapshots.
  - Compile IR, validate profile, compile plan, execute generators, build and validate output.
  - Store artifacts through the existing GenerationArtifactStore and return verified descriptors.
- Keep GenerationWorker lease renewal, attempt fencing, retry, cancellation and GenerationJobRegistry completion behavior.
- Replace the manifest-only executor only after generated-app acceptance passes.

## 9. Reuse-first toolchain

| Need | Reuse | BusinessForge-owned work |
|---|---|---|
| Starter structure | Pinned dotnet template / CleanArchitecture | Profile-to-template mapping and dependency normalization |
| JSON Schema → C#/TS | NJsonSchema.CodeGeneration | Business IR adapter and stable naming |
| Source files | Scriban | Business-specific mapping and ownership metadata |
| EF model/migrations | EF Core, Npgsql, dotnet-ef | IR mapping, risk analysis and approval |
| OpenAPI clients | ASP.NET Core OpenAPI + NSwag | Contract validation and profile mapping |
| Validation | FluentValidation | Rule metadata and invariant mapping |
| State machines | Stateless | Business workflow binding |
| Mapping | Mapster or explicit mapping | Business-specific configuration |
| C# analysis | Roslyn + MSBuild | Business ID/source graph and architecture rules |
| Frontend CRUD | Existing React/Vite + Refine | Resource metadata and workflow UI |
| Tests | NUnit/xUnit, Testcontainers, Playwright | Business acceptance scenarios |
| Build | dotnet build/test, npm build/test | Deterministic orchestration and reports |

No dependency is approved merely because it appears in a template. Pin versions and run scripts/audit_dependencies.py. CleanArchitecture template licensing/advisory findings remain a BE-01 release gate; do not suppress advisories.

## 10. MSBuild target sequence

Extend BusinessForge.Build.proj incrementally; keep current targets working until parity is proven.

```text
ValidateBusiness
  -> CompileBusinessIR
  -> ValidateArchitectureProfile
  -> CompileGenerationPlan
  -> ScaffoldApplication
  -> GenerateModels
  -> GeneratePersistence
  -> GenerateBackend
  -> GenerateOpenApi
  -> GenerateFrontendClient
  -> GenerateFrontendResources
  -> GenerateTests
  -> BuildBackendRelease
  -> BuildFrontend
  -> TestGeneratedApplication
  -> ValidateArchitecture
  -> PackageArtifacts
```

EF migration generation creates files/SQL for review. It must never apply a migration to a production database during ordinary generation/build.

## 11. Required engineering rules

1. Preserve the v1 manifest contract. Schema evolution is additive or explicitly versioned.
2. Business IR and GenerationPlan are pure compilation outputs; no disk, network, database or process side effects in compile methods.
3. All writes happen inside a per-job staging root; output paths are normalized relative paths.
4. Generated output is deterministic and has declared ownership. Reuse BE-07; never overwrite custom-owned files.
5. Build/test runs are separate from source generation and produce machine-readable reports.
6. Missing adapter, unsupported profile, license violation or architecture violation fails before publication.
7. Microservices split by bounded context and data ownership, not table or CRUD endpoint.
8. The first profile passes CRM, HRM and Inventory without project-name hardcoding.
9. Do not change Control API lease semantics, workspace isolation or artifact integrity as a shortcut.
10. GitHub publication remains a separate gated stage and follows main-only, fast-forward policy.

## 12. Implementation order and acceptance

1. B-03–B-07: finish status, feature, workflow, permission and validation contracts.
2. B-08: canonical typed IR, revisioning and stable-ID diff.
3. AR-01: versioned profiles and pinned job snapshots.
4. AR-02: pure deterministic GenerationPlan compiler.
5. D-01 and BE-01/BE-02: first persistence and backend emitters.
6. AR-03: generator adapters and deterministic orchestration.
7. AR-04: architecture conformance and compiler reports.
8. AR-05: replace manifest-only worker execution with real application generation.
9. Continue frontend, Studio, graph, test engine and GitHub publication.

**Definition of done for the first factory slice:** CRM manifest + selected profile → immutable plan → generated Clean Architecture modular monolith → Release build succeeds → tests pass → conformance report is clean → artifacts are retrievable only by the owning workspace → second generation with unchanged inputs produces an empty source diff.
