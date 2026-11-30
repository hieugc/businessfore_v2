# BusinessForge Application Factory — Design

**Date:** 2026-11-21  
**Repository:** https://github.com/hieugc/businessforge  
**Decision status:** Execution baseline selected by the project owner; implementation may proceed without another approval round.

## 1. Intent

Turn BusinessForge from a bootstrap/control-plane proof into a deterministic, model-driven application factory. A project owner defines business entities, relationships, features, workflows, permissions and rules once; BusinessForge compiles that definition into an independently buildable application, verifies it, stores immutable artifacts and optionally publishes through a separately gated GitHub workflow.

The system must optimize for repeatability, explicit contracts and reuse of maintained OSS generators—not for generating the largest number of architecture labels.

## 2. Goals

1. Preserve the existing .NET 10 + React/Vite control plane, workspace authorization, PostgreSQL job registry, artifact integrity and worker lifecycle.
2. Complete the v1 manifest's business semantics and compile them into a typed canonical Business IR with stable IDs, immutable revisions and deterministic diffs.
3. Represent architecture as a versioned, validated profile whose dimensions are independent.
4. Compile Business IR + exact profile + pinned toolchain into an immutable GenerationPlan with project references, adapter DAG and output ownership.
5. Generate database, backend, OpenAPI, frontend and tests through approved tools and narrow BusinessForge adapters.
6. Build generated applications in Release, validate architecture conformance, preserve custom-owned files and store workspace-scoped artifacts.
7. Make CRM, HRM and Inventory work as fixtures without project-name-specific compiler branches.
8. Keep task status and evidence in the repository so work can continue without Merlin or repeated repository-wide rediscovery.

## 3. Non-goals and anti-goals

- Do not advertise an architecture profile until its scaffold, emitters, build and conformance tests exist.
- Do not treat MVC, MVVM, DDD, CQRS, Clean Architecture and Microservices as mutually exclusive values in one enum. They describe different dimensions.
- Do not split Microservices one service per entity/table. Future services split by bounded context and data ownership.
- Do not build a custom ORM, validator engine, mapper, state-machine engine, scheduler, OpenAPI generator or React CRUD framework when an approved OSS tool already solves the problem.
- Do not let an LLM prompt directly write arbitrary files outside the deterministic plan and output-ownership boundary.
- Do not overwrite custom-owned source, apply production migrations during generation, or publish/push as an implicit side effect of Generate or Build.
- Do not rewrite F-04/F-05/F-06/F-07, the existing job leases/fencing, artifact store, authorization or workspace isolation without regression evidence.

## 4. Approaches considered

| Approach | Benefits | Trade-offs |
|---|---|---|
| A. Implement every architecture family up front | Broad initial marketing coverage | Large combinatorial surface; most profiles would be incomplete and difficult to verify |
| B. Ship one complete, versioned architecture profile first | Deterministic scope; every stage can be built and tested; future profiles reuse the same IR/plan/adapter contracts | More architecture profiles become available incrementally |
| C. Generate arbitrary architecture from prompt instructions | Flexible and quick to prototype | Non-deterministic structure, weak compatibility guarantees, poor repeatability and difficult conformance |

**Selected: B — First Complete Architecture Profile.** The existing architecture blueprint already defines this sequence. It provides a verifiable application-factory slice before broadening architecture support.

## 5. Architecture dimensions

A profile is versioned configuration, not prompt text. Keep these dimensions independent:

| Dimension | First supported value | Future values (not yet supported) |
|---|---|---|
| Deployment topology | ModularMonolith | Microservices |
| Application dependency style | CleanArchitecture | Hexagonal, Layered |
| Domain modeling | DDDTactical | TransactionScript |
| Code organization | VerticalSlice | Layered |
| API/presentation | MinimalApi | MVC |
| Frontend presentation | ReactSPA | MVVM |
| Persistence | EFCorePostgreSQL | Other approved providers |
| Integration | REST | gRPC, Messaging |
| Use-case pattern | Typed commands/queries + explicit CRUD | Workflow and other registered capabilities |

**Default profile:** `modular-monolith-clean-ddd-vslice@1.0.0`.

- Domain: BCL and domain-only packages; no EF Core or infrastructure references.
- Application: Domain and approved application abstractions.
- Infrastructure: Application + Domain + EF Core/provider + external adapters.
- Web: Application and Infrastructure only at the composition root.
- Frontend: React SPA with generated OpenAPI client and feature/resource modules.
- Tests: declared system under test plus approved test libraries.

DDD tactical modeling is generated only when business invariants or identity boundaries justify it. Do not wrap every table in an artificial aggregate.

## 6. Target system boundaries

1. **Control plane:** authentication, workspace, project registry, settings, metadata, generation jobs, authorization and audit.
2. **Compiler/build plane:** validated manifests, Business IR, profile resolution, GenerationPlan, toolchain catalog, adapters, compiler and conformance.
3. **Generated application plane:** independent Domain/Application/Infrastructure/Web projects, frontend, persistence and tests. It must not depend on BusinessForge platform assemblies by default.
4. **Publication plane:** isolated source snapshot, diff, quality gates, remote SHA check and explicit fast-forward main publication.

The existing Control API remains the owner of identity, tenant scope, job lifecycle and artifact delivery. The generation plane plugs into the existing `IGenerationExecutor` seam; it must not replace lease renewal, retry, cancellation, attempt fencing or artifact verification.

## 7. End-to-end data flow

```text
Business manifest v1 + previous revision (optional)
        |
        v
NJsonSchema structural validation + semantic validation
        |
        v
Typed canonical Business IR + stable IDs + digest
        |
        +----> Versioned ArchitectureProfile + capability validation
        |                 |
        +-----------------+
                  |
                  v
       Pure deterministic GenerationPlan compiler
                  |
                  v
       Adapter registry + dependency DAG
                  |
                  v
       Per-job staging workspace (declared outputs only)
                  |
          +-------+--------+
          |                |
          v                v
   Scaffold/emitters   DB/OpenAPI/UI/test generators
          |                |
          +-------+--------+
                  |
                  v
       Release build + generated tests
                  |
                  v
       Architecture conformance + ownership checks
                  |
                  v
       Immutable artifact/report + SHA-256
                  |
                  v
       Explicitly gated GitHub publication
```

Compile methods are pure: no file writes, database connections, process invocation or network access. Side effects belong to adapters/orchestrator under a per-job staging root. Every path is normalized relative to that root. Duplicate output paths, missing adapters, unsupported capabilities and ownership conflicts fail before publication.

## 8. Reuse-first toolchain

| Need | Reuse | BusinessForge-owned logic |
|---|---|---|
| Manifest schema and model contracts | NJsonSchema | v1 adapter and semantic cross-reference rules |
| Starter solution | pinned official .NET template | profile-to-template mapping and dependency normalization |
| Source generation | Scriban and/or Roslyn | business-specific mapping, stable IDs and ownership metadata |
| EF metadata and migrations | EF Core, Npgsql, dotnet-ef | IR mapping, safe diff, review/approval gates |
| API contracts and typed clients | ASP.NET Core OpenAPI, NSwag | operation identity and contract validation |
| Validation | FluentValidation | rule metadata and business acceptance cases |
| State machines | Stateless | workflow-to-state-machine adapter |
| UI CRUD resources | React/Vite and Refine (MIT) | resource metadata, generated clients and workflow UX |
| Graphs and source views | React Flow, Mermaid, MSBuild/Roslyn | business-to-code mapping and impact model |
| Tests | xUnit/NUnit, Testcontainers, Playwright | tests derived from independent business examples |
| Build | MSBuild, dotnet build/test, npm build/test | deterministic orchestration and reports |

Exact package versions must be checked for compatibility and licenses, pinned in the consuming project and recorded in the dependency policy. Do not suppress upstream advisories to make the template appear green. The CleanArchitecture 10.8.0 AutoMapper/MediatR advisory/licensing concern remains a BE-01 release gate.

## 9. Business IR and revision contracts

The canonical IR contains project identity, entities, fields, relationships, custom/status types, features, input/output contracts, workflows, permissions, validation rules and source references. Every durable business element receives a stable ID. Display names and array positions are not identity.

- Canonical JSON uses UTF-8 and deterministic property/collection ordering.
- Preserve business-significant ordering (workflow steps, declared execution stages); sort only unordered sets by stable ID.
- SHA-256 is lowercase hex over canonical bytes.
- A rename with the same stable ID is a rename; replacing the ID is delete + add.
- Revisions are immutable and parent-linked. Writes require the expected base revision; concurrent writes from the same base produce a conflict.
- Existing schema v1 manifests remain readable through an explicit adapter. Additive optional fields are allowed; semantic breaking changes require a new schema version and migration fixture.

## 10. Studio design system

Keep the current React/Vite foundation and its local system-font fallback. Avoid CDN font dependencies.

- Font: Inter when bundled locally; fallback `ui-sans-serif, system-ui, -apple-system, sans-serif`. Code/logs use `ui-monospace, SFMono-Regular, monospace`.
- Canvas/background: `#f5f7fb`; surface: `#ffffff`; primary text: `#162239`; border: `#dfe5ee`; secondary text: `#627188` / `#6c7b92`; accent: `#3157a7`; selected: `#eaf1ff`; error: `#b42318`.
- Existing card baseline: 12px radius, 20px padding, 16px grid gap; standard page max-width 1050px and 28px/22px padding. Editor/graph views may use a wide canvas with a separate inspector.
- Mobile: stack panels or switch inspector sections to tabs; no clipped horizontal forms.
- Every state must be designed: loading, empty, error, forbidden, conflict (preserve draft and show diff), retryable dependency failure.
- Use semantic forms, labels, table headers, keyboard navigation, visible focus and accessible names.
- Do not add a component library just for visual polish. Evaluate Refine for generated CRUD and React Flow for graph tasks; pin and audit only when implemented.

## 11. Quality and release gates

- G0: repository baseline and registry are consistent; current CI passes.
- G1: manifest schema and semantic contracts validate before any output is written.
- G2: IR and profile snapshots are immutable, canonical and digest-pinned.
- G3: GenerationPlan is pure, deterministic and has no invalid graph/path/ownership references.
- G4: adapters run only declared, pinned tools in isolated staging; generated output is reproducible.
- G5: generated backend/frontend compile in Release; business tests pass.
- G6: architecture conformance and workspace/artifact integrity pass.
- G7: GitHub publication is separate, auditable and fast-forward only.

## 12. Definition of done for the first factory slice

For CRM, HRM and Inventory independently:

1. Manifest validates and compiles to typed IR.
2. A supported profile resolves to an immutable pinned snapshot.
3. GenerationPlan is deterministic and byte-identical for unchanged inputs.
4. The generated app has independent projects, database mappings, API, frontend and tests.
5. Release build and generated test suite pass.
6. Architecture conformance report is clean.
7. Artifacts are retrievable only by the owning workspace and their hashes are verified.
8. Re-running with unchanged inputs produces an empty source diff.
9. No production migration is applied and no repository push occurs without the explicit publication stage.
