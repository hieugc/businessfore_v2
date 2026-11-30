# Security and operational safeguards

- Use GitHub CLI locally for bootstrap; later use GitHub App installations and short-lived tokens scoped to repositories.
- Never put tokens, connection strings, HRM API secrets or passwords in YAML/JSON or code repositories.
- Each generation job runs in an isolated workspace; avoid executing arbitrary custom code inside the public Studio API process.
- Apply time/memory limits to builds/tests and external integrations; maintain immutable structured logs per Generation ID.
- No force-push, branch creation, merge, rebase, or automatic conflict resolution with discarded changes.
- Demo uses a separate database and fixture seed. The generated app is not automatically deployed to production.
- Dry-run destructive database migrations; require review and backup policy.
- Define supply-chain pinning and license review for upstream CleanArchitecture, Refine, React Flow, FluentValidation, Hangfire and other transitive packages.
- Keep private project source in `connected-projects/` (gitignored). Do not include in BusinessForge platform commits.
- Protect custom source by a manifest of file ownership and an implementation contract compatibility check.

## Project filesystem boundary

- Project IDs are validated as lowercase slugs; path separators, traversal segments and absolute paths are rejected.
- Manifest files are resolved only below `business/projects`; settings are resolved only below `.businessforge/project-settings`.
- Registry/settings writes use temporary files followed by atomic replacement, and concurrent registry operations are serialized within the API process.
- The local registry index and per-project settings are ignored by Git. Secrets and credentials are not valid project settings.
