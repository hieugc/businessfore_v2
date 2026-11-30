# BusinessForge Studio & Architecture Compiler

A multi-project, business-driven application compiler and React Studio control plane running on Node.js 22, Express, TypeScript, and Vite.

## Runtime & Requirements

- Node.js 22 (`npm run dev`, `npm run build`, `npm test`)
- Python 3 (`python3 tasks/scripts/taskctl.py`)
- Server port: `3000` (`http://127.0.0.1:3000`, `/health` at `http://127.0.0.1:3000/health`)

## Quick Start Commands

```bash
npm install
npm test          # Runs Studio API client, compiler P1-P9/AR/EX, and HTTP integration tests
npm run build     # Type-checks server/compiler/CLI/Studio and builds studio/dist
npm run dev       # Starts BusinessForge Studio + Control API on http://0.0.0.0:3000
```

## Compiler & CLI (`cli.ts`)

```bash
npm run bf -- list
npm run bf -- validate crm
npm run bf -- ir crm
npm run bf -- plan crm
npm run bf -- conformance crm
npm run bf -- graph crm
npm run bf -- codegen crm
npm run bf -- diff crm hrm
npm run bf -- test
npm run bf -- mcp
```

Manifest JSON files under `business/projects/*.json` and fixtures under `business/fixtures/*.json` remain the canonical inputs. Generated outputs include:

- SQL DDL (constraints, foreign-key/unique indexes) and fixture seed SQL
- Clean Architecture `.slnx` scaffolding (Mapster MIT, FluentValidation Apache-2.0, Stateless Apache-2.0; excluding commercial/RPL packages) and custom extension boundaries
- C# domain models, EF Core `DbContext`, Minimal API + Stateless endpoints
- OpenAPI 3.0.3 spec, typed TypeScript models/API client, Refine MIT resources, and React CRUD pages
- NUnit acceptance tests, PostgreSQL integration tests, and Playwright E2E specs
- Deterministic `GenerationPlan`, conformance report, Roslyn/TS symbol spans, and Mermaid sequence diagrams

## Fast-Forward `main` Publication & Quality Gates

Before publishing to the bound repository's `main` branch (`owner/repo`), Studio verifies:

1. Manifest schema & semantic cross-references
2. Clean Architecture & OSS license conformance (`ARCH-001`..`ARCH-007`)
3. Rule and workflow acceptance test suite
4. Typed revision diff and SQL migration safety (`Safe` / `Warning` / `Destructive` with explicit approval gate)
5. Fast-forward base SHA check (`409` on stale remote SHA, no force pushes or merges)

## Task Tracker

```bash
python3 tasks/scripts/taskctl.py summary
python3 tasks/scripts/taskctl.py list --phase AR
python3 tasks/scripts/taskctl.py show AR-01
```

Task register: `tasks/tasks.json` and `tasks/ROADMAP.md` (83 tasks across `P0–P9`, `AR`, `EX`, and `BOOT`).

## Architecture Documentation

- [Architecture Engine & Compiler Blueprint](14-architecture-engine-blueprint.md)
- [OSS-First Architecture & License Policy](12-oss-first-architecture.md)
- [Approved Dependencies & Resources](11-resources.md)
- [Merlin Task Handoff](merlin/README.md)
