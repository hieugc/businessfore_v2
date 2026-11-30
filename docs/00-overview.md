# Product requirements and scope

## Vision
BusinessForge manages any number of business software projects: CRM, ERP, HRM, inventory, e-commerce, CAD management and unknown domains. It turns typed business contracts into independently versioned .NET Clean Architecture and React applications while preserving hand-written code and mapping business steps to source.

## User story
1. Workspace Owner connects GitHub account(s) and creates/imports a project.
2. Business Architect edits entities, field types, relationships, authorization, feature contracts, business rules and execution graph.
3. Developer adds a reusable method, custom API/validator or external API integration via managed extension points.
4. Studio validates draft, previews code/migration diffs, generates, tests, and displays feature→API→method→file mappings.
5. `apply` commits with Generation ID and pushes directly to that project's `origin/main` only.
6. Demo is runnable by CLI, separate from production.

## Required features
- Multi-project workspace, per-project repository, credentials, roles and policy controls.
- Entity/field types: primitive, enum, constants, record struct, class/smart enum, lookup entity.
- Database: EF Core migrations, constraints, FK, migration safety review.
- Backend: generic CRUD, business actions, custom validators, ASP.NET policies, workflows, DI, external clients.
- Frontend: React pages/forms/tables/navigation and custom UI extension points.
- Execution graph: sync/async/parallel, reused features, durable jobs, outbox, retries, cancellation.
- Tests: simulation, unit, integration, E2E, regression; negative/permission/concurrency tests.
- Visualization: business graph, sequence, ERD, code graph, click-through source location.
- CLI: generate, diff, build, test, demo, apply, package, status; MCP access.
- GitHub: direct commit/push to main; no branches/PR/merge/rebase or force push.

## Bootstrap versus complete platform
The delivered starter is a **foundation and working model-generator source**, not a finished BusinessForge application. The 68-task roadmap distinguishes actual work from future phases.
