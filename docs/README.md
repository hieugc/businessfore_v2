# BusinessForge — executable bootstrap kit

A starter control plane and shared model-generation proof for a multi-project, business-driven .NET + React platform.
This is **not** the complete universal business-to-application compiler.

## Requirements (macOS)

- .NET SDK 10.x, Node.js LTS + npm, Python 3, Git, GitHub CLI (`gh`)
- Docker Desktop/Podman when running generated PostgreSQL projects
- A GitHub account authenticated using `gh auth login`

## Commands in order

```bash
# Extract BusinessForge-Bootstrap.zip, then run:
cd businessforge-bootstrap
bash scripts/clone-references.sh --minimal  # optional --all for more references
bash scripts/init.sh
bash scripts/verify.sh
bash scripts/run-demo.sh                  # Ctrl+C to stop
```

React Studio: http://127.0.0.1:5173 | API health: http://127.0.0.1:5070/health

## Model → .NET + TypeScript using MSBuild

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
Current generator supports primitive fields, enum/constants/recordStruct typed statuses. It does not generate complete CRUD endpoints, migrations, React forms, API calls, rules or workflows yet.

## Existing repository / New generated application

```bash
bash scripts/link-project.sh hieugc/crm-platform crm-existing
bash scripts/new-generated-app.sh crm
```

`link-project` clones or symlinks an existing repo into `connected-projects/` (excluded from BusinessForge Git).
`new-generated-app` uses the CleanArchitecture template. Before generating application projects, BE-01 must normalize dependencies that require commercial/RPL licensing. See `docs/12-oss-first-architecture.md`.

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

Task register: `tasks/tasks.json` (69 development tasks + 9 bootstrap steps); architecture decisions and package/license matrix: `docs/12-oss-first-architecture.md` and `docs/11-resources.md`.

## Architecture Engine

- [Architecture Engine & Compiler Blueprint](14-architecture-engine-blueprint.md) — profile dimensions, typed IR, GenerationPlan, OSS adapters, compiler gates and worker integration.
- [Merlin task handoff](merlin/README.md) — current task registry and execution order.
