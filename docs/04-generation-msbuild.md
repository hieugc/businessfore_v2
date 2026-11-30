# Business-to-code generation and MSBuild orchestration

## Current bootstrap proof (already implemented)

```bash
python3 scripts/modelctl.py init-project sales
python3 scripts/modelctl.py add-entity sales Customer
python3 scripts/modelctl.py add-field sales Customer Email string --required
python3 scripts/modelctl.py add-enum sales CustomerStatus New Active Disabled
python3 scripts/modelctl.py add-field sales Customer Status CustomerStatus --required
dotnet msbuild BusinessForge.Build.proj -t:GenerateModels
```

Outputs:
- Backend C#: `src/BusinessForge.GeneratedModels/Generated/Sales.g.cs`
- Frontend TS: `studio/src/generated/sales.generated.ts`

The current `BusinessForge.ModelGen` is a small custom model proof. Keep it until the NJsonSchema adapter reaches feature parity; do not delete or silently replace it.

## Accepted reusable toolchain

| Pipeline stage | Reusable engine | BusinessForge adapter still required |
|---|---|---|
| Business schema validation | NJsonSchema | Business DSL → JSON Schema, semantic/cross-entity checks |
| C#/TypeScript models | NJsonSchema codegen | Naming, custom types, stable IDs and generation manifest |
| Source files | Scriban templates | Business IR → template model, generated/custom ownership |
| C# source inspection | Roslyn | Business feature ↔ symbol ↔ source-span graph |
| Database model/migrations | EF Core + Npgsql + dotnet-ef | IR → EF metadata, schema diff, migration risk and approval |
| API contract/client | ASP.NET Core OpenAPI + NSwag | Business API definition → endpoint/DTO/OpenAPI metadata |
| CRUD UI | Refine CORE | Entity/field/resource metadata → Refine resources/forms/actions |
| Workflow | Stateless | Business states/transitions/guards → typed state machine |
| Test execution | NUnit or xUnit, Testcontainers, Playwright, Vitest | Acceptance scenarios → test cases and coverage mapping |

## MSBuild targets and implementation status

MSBuild coordinates tools; it does not understand business semantics by itself.

| Target | Action |
|---|---|
| `ValidateBusiness` | **Implemented B-01** — NJsonSchema 11.6.1 + semantic checks; no generated output |
| `CompileBusinessIR` | Normalize business manifests into stable typed IR |
| `GenerateModels` | **Implemented (model proof)** — custom C#/TS generator preflights with NJsonSchema; replacing model emission is future work |
| `GenerateBackend` | EF metadata, Scriban templates, API/domain/application code |
| `GenerateOpenApi` | Build/emit OpenAPI contract from ASP.NET Core |
| `GenerateFrontendClient` | NSwag generates TypeScript clients |
| `GenerateFrontendResources` | Emit Refine resource and screen metadata |
| `GenerateTests` | Emit business test scenarios for NUnit/xUnit, Testcontainers and Playwright |
| `BuildAll` | dotnet build + npm build |
| `TestAll` | dotnet test + npm test + integration/E2E profiles |
| `VerifyAll` | Validate → Generate → Build → Test → diff/ownership checks |

The first implementation should add targets incrementally and keep current `FullBuild` behavior stable. A generated target must be deterministic and must not overwrite custom-owned files.

## Example command contract (planned)

```bash
dotnet msbuild BusinessForge.Build.proj -t:ValidateBusiness
dotnet msbuild BusinessForge.Build.proj -t:GenerateModels
# Planned targets below (not implemented):
dotnet msbuild BusinessForge.Build.proj -t:GenerateAll
dotnet msbuild BusinessForge.Build.proj -t:BuildAll
dotnet msbuild BusinessForge.Build.proj -t:TestAll
dotnet msbuild BusinessForge.Build.proj -t:VerifyAll
```

`ValidateBusiness` and `GenerateModels` are implemented; `GenerateAll`, `BuildAll`, `TestAll` and `VerifyAll` remain planned. Do not claim unimplemented targets work.

## Existing repositories

Use `scripts/link-project.sh OWNER/REPO slug` to bring an existing project into an ignored worktree. Import analysis should reuse EF Core metadata, OpenAPI, Roslyn symbols and TypeScript compiler information. Existing project source must never be silently regenerated wholesale.

## Reproducible toolchain and dependency pins

- .NET SDK: `global.json` pins 10.0.100 and permits latest patch within that feature band.
- GitHub Actions uses the same `global.json` through `actions/setup-dotnet`.
- Node.js: CI uses the Node 22 LTS line.
- Studio direct dependencies are exact versions in `studio/package.json`; `studio/package-lock.json` locks the full dependency graph.
- Bootstrap uses `npm ci`, not a floating `npm install`.
- Clean Architecture solution template: `Clean.Architecture.Solution.Template@10.8.0`.

Before generating application projects, BE-01 must inspect and normalize the template dependency license set. The template repository's MIT license does not automatically cover third-party packages. See [ADR-001](12-oss-first-architecture.md) and [the package/license matrix](11-resources.md).

Upgrade policy: change direct package versions deliberately, regenerate lockfiles, inspect transitive dependencies and licenses, run the full self-hosted CI workflow, and commit manifests and lockfiles together.
