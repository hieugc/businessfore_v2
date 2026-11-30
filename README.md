# BusinessForge Studio — Dynamic Application Factory

BusinessForge Studio compiles canonical **Business Definitions** (`business/projects/*.json`), **Visual BusinessFlows**, **Rules**, **State Machines**, **RBAC Policies**, **Architecture Profiles**, and **Source Layouts** into standalone **.NET 9 + EF Core + Elsa Workflows + React 19/Vite + PostgreSQL** applications with **.NET Aspire AppHost** and isolated **Docker Compose** stacks.

## Run Locally (Node.js 22+)

```bash
npm install
npm test             # Run full automated compiler, Control API, flow, RBAC, and MCP test suite
npm run lint         # TypeScript check across backend compiler, Control API, CLI, and React Studio
npm run dev          # Start BusinessForge Studio & Control API at http://127.0.0.1:3000
```

> Default dev login: `admin` / `ChangeMe123!` (configurable via `BOOTSTRAP_ADMIN_USERNAME`, `BOOTSTRAP_ADMIN_PASSWORD`, `JWT_SECRET`, `BUSINESSFORGE_DB_PATH`).

## CLI (`npm run bf`)

```bash
npm run bf -- list
npm run bf -- validate crm
npm run bf -- generate crm --out ./out/crm
npm run bf -- build crm --out ./out/crm
npm run bf -- demo crm --out ./out/crm-demo --db-mode preserve --verify
npm run bf -- test --profile unit
npm run mcp          # Start MCP JSON-RPC 2.0 stdio server
```

## Run Exported Standalone Application (.NET 9 + Docker / Aspire)

```bash
cd ./out/crm
# Option A: Isolated Docker Compose (project-scoped ports & volume)
docker compose -p businessforge-crm up --build

# Option B: .NET Aspire AppHost (Postgres + Web API + Vite UI)
dotnet run --project backend/src/Crm.AppHost/Crm.AppHost.csproj
```

---

## Legacy Bootstrap Notes & Engineering Workflow

[Active roadmap](tasks/ROADMAP.md) · [Architecture Engine blueprint](docs/14-architecture-engine-blueprint.md)

```bash
python3 scripts/modelctl.py init-project sales
python3 scripts/modelctl.py add-entity sales Customer
python3 scripts/modelctl.py add-field sales Customer Name string --required
python3 scripts/modelctl.py add-enum sales CustomerStatus New Active Inactive
python3 scripts/modelctl.py add-field sales Customer Status CustomerStatus --required
dotnet msbuild BusinessForge.Build.proj -t:GenerateModels
# C#: src/BusinessForge.GeneratedModels/Generated/Sales.g.cs
# TS: studio/src/generated/sales.generated.ts
```

`Generated` files are generated-only. Do not manually edit them. Manifest JSON is the source of truth.
ModelGen validates manifests, compiles typed Business IR, emits C#/TypeScript models, and previews EF/architecture/inspection contracts. The default worker still stores the pinned manifest; an opt-in starter executor can build and export partial application source.

## Application starter and inspection previews (work in progress)

The November 28 implementation adds a real **starter-source** generation path, not yet a production-ready application factory. Build the ModelGen tool in Release first:

```bash
dotnet build tools/BusinessForge.ModelGen/BusinessForge.ModelGen.csproj --configuration Release
dotnet run --no-build --configuration Release --project tools/BusinessForge.ModelGen -- \
  --input business/projects --schema business/schema/project-manifest-v1.schema.json \
  --validate-only true --ef-preview true
dotnet run --no-build --configuration Release --project tools/BusinessForge.ModelGen -- \
  --input business/projects --schema business/schema/project-manifest-v1.schema.json \
  --validate-only true --plan-preview business/architecture/profiles/modular-monolith-clean-ddd-vslice-1.0.0.json
python3 scripts/generate_application.py business/projects/crm.json --output generated-apps/crm-starter --verify
```

The starter uses official .NET SDK templates, project references declared by the plan, generated domain models, EF Core source, pinned React/Vite dependencies and a resource catalog. Existing directories are never overwritten. It now emits explicitly declared, granted GET collection/detail queries, a React read-only list, typed custom action contracts, supported scalar validation methods and pure unguarded workflow transitions. Custom actions are not exposed as routes until a handler is registered; unresolved async rules/guards are reported and keep `releaseReady=false`. The first runtime requires a dedicated database per workspace and an HTTPS identity provider issuing an audience-specific token with role, sub and workspace_id claims. Set ConnectionStrings__Application, Auth__Authority, Auth__Audience and Auth__WorkspaceId. For local dev, run Web on http://127.0.0.1:5071 and use the generated Vite proxy. Unsupported mutations/actions are not exposed. Refine CRUD, business handlers and integrated verification remain incomplete.

Other ModelGen operations: `--inspection-preview true` (declared graph and numeric acceptance-example checks), `--migration-review PREVIOUS_MANIFEST_DIRECTORY` (IR risk review only, no SQL or database changes). Studio now calls the login/me endpoints and keeps its session token in memory. Local main publication/receipt adapter: `scripts/main_publication.py --help`; it does not replace the future GitHub App, distributed job leases or server-side quality gate.

### Optional starter exports and migration review

The following commands are implemented but have not yet passed integrated Release verification on the self-hosted runner.

```bash
# Generate a review-only initial EF migration from a trusted generated starter.
# Requires operator-installed dotnet-ef 10.0.3.
python3 scripts/migration_preview.py generated-apps/crm-starter --output generated-apps/crm-migration-review

# Opt in to a starter-only generation executor for new worker deployments.
# Configure a trusted, read-only generator checkout and an absolute Python path.
export Generation__EnableStarterExecutor=true
export Generation__TrustedRepositoryRoot=/absolute/path/to/businessforge
export Generation__PythonExecutable=/absolute/path/to/python3
```

The executor verifies the pinned manifest and Release/conformance receipts, limits export size, and writes attempt-specific ZIP/report artifacts. Studio's Generation Job Explorer reads scoped job artifacts. The worker is **not** a complete application factory; job profile/toolchain persistence and business acceptance execution are pending. Initial SQL is review-only, never auto-applied. The local `scripts/snapshot_workspace.py --help` adapter creates a detached candidate commit in a fresh generated-apps directory, without pushing. GitHub App credentials, durable bindings, leases and audit integration are pending.

## Existing repository / New generated application

```bash
bash scripts/link-project.sh hieugc/crm-platform crm-existing
bash scripts/new-generated-app.sh crm
```

`link-project` clones or symlinks an existing repo into `connected-projects/` (excluded from BusinessForge Git).
`new-generated-app` uses the official CleanArchitecture template pinned to 10.8.0, but full manifest-to-app implementation is a future phase.

## GitHub `main` only, no PR or merge

```bash
gh auth login
bash scripts/github-init.sh OWNER/businessforge
bash scripts/git-push-main.sh BF-CORE-000001 'Bootstrap source, tasks and docs'
```

Push runs tests and full build; refuses divergent remote history, force pushes, rebase and merge.
If the repository exists with unrelated commits, do not push this independent history into it.
The source-of-truth for each linked project remains that project's own `origin/main`.

## Task tracker

```bash
bash scripts/task-status.sh summary
bash scripts/task-status.sh list --phase P1
bash scripts/task-status.sh set B-01 IN_PROGRESS
```

Task register: `tasks/tasks.json` (74 development tasks + 9 bootstrap steps); architecture decisions: `docs/12-oss-first-architecture.md`; implementation blueprint: `docs/14-architecture-engine-blueprint.md`; package/license matrix: `docs/11-resources.md`.

## OSS-first architecture

The selected default is CleanArchitecture (MIT) + permissively licensed .NET packages + React/Vite + Refine (MIT). The package/license comparison and ABP alternative are documented in `docs/12-oss-first-architecture.md`. No production code or dependency was removed as part of this architecture review. Candidate packages are added only when their task is implemented.

## Dependency-first development and code generation

New features must first evaluate maintained OSS packages and official code generators. Use the canonical Business Definition/IR for C#/TypeScript models, EF migrations, OpenAPI/NSwag clients, Refine resources and acceptance tests. Keep custom code only for business-specific adapters and rules. See [AGENTS.md](AGENTS.md), [docs/13-dependency-first-code-generation.md](docs/13-dependency-first-code-generation.md) and [docs/14-architecture-engine-blueprint.md](docs/14-architecture-engine-blueprint.md) for coding rules, reuse-first capabilities and the Architecture Engine plan.


## Application factory CLI

See [CLI reference](docs/08-cli-reference.md). The current entrypoint is scripts/businessforge_cli.py. It provides project manifest create/list/import, generate, diff, verified new-directory apply, and Release build/test commands. Import currently accepts a BusinessForge v1 manifest; it does not infer a manifest from arbitrary source code. The generated starter is not a production release while reports/runtime-capabilities.json reports releaseReady=false.
