# Acceptance criteria and evidence requirements

## Global definition of done

A development task is DONE only when (1) source or config is committed; (2) focused tests run and pass;
(3) business and generated files are linked with stable IDs; (4) no custom code is overwritten;
(5) docs and source mappings match actual code; (6) task status and Git SHA are recorded.

## Milestones

- M1: Multi-domain schema → EF/.NET backend (CRM + Inventory + HRM); compile and test.
- M2: React CRUD pages use real APIs, compatible with backend types and auth.
- M3: Feature selection → execution graph → source spans; rule simulation/unit/integration/E2E.
- M4: isolated job + direct fast-forward push to main + remote SHA verified + runnable demo + MCP.

## Open-source and license gate

Every new direct and transitive dependency must be recorded in `docs/11-resources.md` with repository, package name, SPDX/license identifier, intended use and whether it is a runtime or build-time dependency.

Default approved license family: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC and PostgreSQL License. LGPL dependencies require explicit architecture/license review. Commercial-license, RPL, GPL/AGPL and non-commercial dependencies are not part of the default stack.

The upstream CleanArchitecture repository is MIT, but that does not automatically license its dependencies. The inspected upstream package manifest references AutoMapper 16.3.0 and MediatR 14.3.0; current versions require a commercial license or an RPL-1.5 licensing path. BE-01 must normalize these dependencies before generated projects use the template. Do not downgrade to unsupported historical versions merely to avoid licensing.

The accepted baseline reuses packages for infrastructure and code generation, while BusinessForge owns only the business-specific adapters: manifest-to-IR, semantic rules, feature graph, custom workflow mapping, deterministic file ownership, generated acceptance scenarios and safe main-branch orchestration.

## Non-goals of the bootstrap

The starter ships an actual model generator proof, REST project index and basic React Studio.
It does NOT yet implement universal CRUD/DB/workflow generation, production GitHub App,
Business Rule Studio, source call graph, or actual project deployment.
These are tracked in tasks/tasks.json and must not be called complete until implemented.

## Dependency-first generation gate

Before implementing a business feature, record the canonical source model, evaluated OSS package/scaffolder, generated artifacts, residual custom logic, license/dependency scope, and focused tests. No hand-maintained duplicate DTO/client/entity schema when a pinned generator can derive it from the canonical contract. No generated file may overwrite a custom-owned file, and repeating generation with unchanged input must be deterministic. Generated acceptance tests must be derived from explicit business requirements, not solely from the generated implementation. Migration generation requires review, and applying migrations must not be a build/publish side effect. See `AGENTS.md` and `docs/13-dependency-first-code-generation.md`.
