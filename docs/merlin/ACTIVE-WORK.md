# Current implementation status and next work

**Baseline checked:** main at 42052310e62dc63c1e2bc4a2a6474a499f5647aa before this documentation update. tasks/tasks.json is the source of truth for task status.

## Completed foundation — do not rebuild without regression evidence

### F-04 · Workspace auth and role permissions — DONE
Registry evidence records explicit public login DTOs, Admin-only registration, role validation, current membership checks during token validation, role changes synchronized to user and workspace membership, and cross-workspace isolation tests. See F-04.md and AUTH-CHECKLIST.md.

### F-05 · Metadata DB, generation job and artifact lifecycle — DONE
Current source includes workspace-scoped idempotency, exact manifest snapshot + SHA-256, PostgreSQL concurrent job claims, lease fields, artifact metadata, atomic workspace/job-scoped file storage, hash/size verification and authenticated job/artifact routes.

### F-06 · CI, logging and worker runtime — DONE
GenerationWorker is a BackgroundService with scoped claim loop, lease renewal, shutdown cancellation/recovery, retry cap, stale-worker fencing, terminal failure handling and ActivitySource tracing. Registry evidence records .NET Release 99/99, Python 22/22, FullBuild, Studio production build and schema/relationship/API smoke. See F-06.md for exact environment details.

### F-07 · OSS-first architecture and dependency/license policy — DONE
Dependency inventory and license audit are wired into verification. Registry evidence records 84 resolved NuGet and 69 npm licenses plus direct dependency decisions. CleanArchitecture template advisories remain a BE-01 release gate; do not suppress advisories or reintroduce unapproved AutoMapper/MediatR licensing paths.

### B-01 / B-02 · Manifest validation and entity/relationship model — DONE
ModelGen validates v1 JSON Schema with NJsonSchema, runs custom semantic validation and emits C#/TypeScript model files. B-02 covers primitive types, entity keys, fields, relationship cardinality, FK/navigation metadata and deterministic model output.

## Exact current gap

| Area | Verified source | Remaining work |
|---|---|---|
| Business compiler | tools/BusinessForge.ModelGen/Program.cs and BusinessManifestValidator.cs | Program still reads JsonDocument and emits with StringBuilder; no typed canonical Business IR |
| Build orchestration | BusinessForge.Build.proj | Current targets are ValidateBusiness, GenerateModels, BuildBackend, BuildFrontend and FullBuild; no complete compile/generate/test pipeline |
| App scaffold | scripts/new-generated-app.sh | Scaffolds CleanArchitecture; business-to-application mapping is not implemented |
| Worker executor | src/BusinessForge.ControlApi/Workers/GenerationWorker.cs | PinnedManifestGenerationExecutor writes manifest.json only; it does not generate backend/frontend code |
| Architecture selection | ProjectSettings in ProjectRegistry.cs | No versioned ArchitectureProfile or pinned profile snapshot on GenerationJob |
| Architecture validation | No conformance engine in current tree | No project-reference/layer/namespace rules enforced after build |

The worker lifecycle is real and reusable. Implement a new IGenerationExecutor behind the existing seam; do not rewrite leases, artifact integrity, authorization or retry/fencing.

## Next execution order

1. B-03: status representations.
2. B-04: CRUD and feature contracts.
3. B-05: workflows/transitions/errors.
4. B-06: roles, permissions and scopes.
5. B-07: field/database/business validators.
6. B-08: canonical typed Business IR, stable IDs, revisions and typed diff.
7. AR-01: versioned ArchitectureProfile, settings migration and immutable profile snapshot pinned to GenerationJob.
8. AR-02: pure deterministic GenerationPlan compiler.
9. D-01 / BE-01 / BE-02: first EF persistence and backend emitters.
10. AR-03: OSS-first generator adapters and orchestrator.
11. AR-04: Release compiler report and architecture conformance.
12. AR-05: connect real application generation to GenerationWorker; prove CRM, HRM and Inventory.

Full blueprint: ../14-architecture-engine-blueprint.md. Task details: README.md.

## Main-only execution rules

- Keep one branch: main. Do not create feature branches or pull requests.
- Fetch origin/main before work and refuse non-fast-forward updates.
- Use one task-sized commit with its task ID; push only after focused tests and Release verification.
- Do not mark DONE without committed source, tests, command output, artifact hashes and current remote SHA.
- Keep generated output, connected repositories, credentials and machine-specific state outside the BusinessForge source repository.
- Reuse approved OSS packages and generators; check exact versions and transitive licenses before adding dependencies.
- Never overwrite custom-owned files or apply production database migrations during generation.
