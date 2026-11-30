# BusinessForge coding rules — dependency-first

These rules govern any code change in this repository, whether implemented by a human or a coding agent.

## Mandatory hierarchy

1. **Use a maintained, compatible, permissively licensed NuGet/npm package or official framework feature** when it already solves the problem.
2. **Use an official code generator/scaffolder** when it can create the target from a versioned schema/model.
3. **Use a pinned, deterministic template** (Scriban, Roslyn generator, or supported framework templates) to adapt BusinessForge Business IR to the target.
4. **Write custom implementation only for BusinessForge-specific semantics** or when a reviewed alternative is unsuitable. Record the reason, trade-offs, and rejected packages.

Do not create custom validators, DTO mappers, CRUD infrastructure, API clients, state-machine engines, scheduling engines, or data-access frameworks when approved packages already cover them.

## Canonical contract and generation order

- Treat versioned Business Definition / Business IR as the canonical specification for generated features, rules, stable IDs, and acceptance scenarios.
- Convert IR to the required target contracts (JSON Schema, EF Core metadata, OpenAPI, Refine resources).
- Generate C#/TypeScript models (NJsonSchema); application scaffolding (ASP.NET Core and vetted templates); DB migrations (EF Core); typed clients (NSwag); CRUD screens (Refine); validators (FluentValidation templates); state-machine adapters (Stateless); tests (NUnit/xUnit/Testcontainers/Playwright).
- Use existing framework functionality directly when no generated code is needed.
- No duplicate hand-maintained C# DTO, TypeScript DTO, HTTP client or database schema when it can derive from a canonical contract.
- MSBuild *orchestrates* generation/build/test. It is not a business compiler. Existing implemented targets are `ValidateBusiness`, `GenerateModels`, `BuildBackend`, `BuildFrontend`, and `FullBuild`. Other targets described in docs are proposed until added, tested and verified.

## Changes to generated output

- Never manually edit files marked generated or overwrite custom-owned source.
- Generated outputs must be reproducible, incremental, deterministic and isolated by project.
- Preserve custom extension points and stable business-feature IDs.
- Keep schema/contract changes and generated code synchronized in one change; fail CI if regenerated output differs unexpectedly.
- Business tests must derive from business rules and acceptance examples, **not solely from generated implementation**.
- A migration is generated and reviewed separately. Never automatically apply destructive migrations in build, test, or publish.

## Dependency and release discipline

- Before writing feature code, document `task → existing package/scaffolder → generated artifacts → remaining custom logic → tests`.
- Follow `docs/12-oss-first-architecture.md` for permitted licenses and template-license exceptions. Audit transitive dependencies and record pinned versions.
- Prefer exact package versions and lockfiles; add dependencies only to projects that use them. Do not copy or compile sources in `.references/` into BusinessForge as dependencies; that directory is for reference clones only.
- Separate build-time tools from runtime dependencies; deploy published Release artifacts rather than repository clones or build caches.
- Test (unit/integration/E2E as appropriate), run `bash scripts/verify.sh`, then commit with task ID to `main` fast-forward only. Never claim an unimplemented generator is available.

## Reference

See `docs/13-dependency-first-code-generation.md` for the capability matrix, source of truth, implementation priorities, and required acceptance gates.
