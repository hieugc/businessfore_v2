# Technical review and acceptance gates

## Nine bootstrap requirements
1. Clone external source: `clone-references.sh`, shallow clones under `.references/`.
2. Main source structure: `src/`, `tools/`, `studio/`, `business/`, `scripts/`, `tasks/`, `docs/`.
3. Link existing repo: `link-project.sh`, independent repo in ignored `connected-projects/`.
4. Tasks ZIP: `BusinessForge-Tasks.zip` with 69+9 tracked tasks, acceptance and roadmap.
5. Docs ZIP: `BusinessForge-Docs.zip` with architecture, schemas, execution, tests, security, GitHub and CLI.
6. Define backend/frontend models via MSBuild: `modelctl.py` + `BusinessForge.Build.proj -t:GenerateModels`.
7. Update task status: `task-status.sh set TASK-ID STATUS`, committed in `tasks/tasks.json`.
8. GitHub initialize: `github-init.sh OWNER/businessforge`.
9. Push code: `git-push-main.sh BF-CORE-000001` after full verification, SHA checked.

## Explicit limitations
- Scripts were authored/tested in a container without .NET 10, npm network or authenticated GitHub. `dotnet build`, browser demo, remote clone and Git push require executing on the MacBook.
- Bootstrap models are not full CRUD/API/UI/migrations, these require future tasks in P1–P4.
- Full production GitHub App authorization, source graph, all test modes and background job orchestration are not implemented.
- MSBuild calls a custom generator; it does not have native `business → CRUD` conversion.

## Acceptance check
Run `bash scripts/verify.sh`, then `bash scripts/run-demo.sh`. Validate `/health`, `/api/projects`, generated C#/TS under `src/.../Generated` and `studio/src/generated`. Test model mutation/re-generation. Only then call `github-init.sh` and `git-push-main.sh`.


## OSS and package-license acceptance

- Every direct/transitive runtime and build dependency has a repository URL, package name, pinned version and license record.
- Default license family is MIT, Apache-2.0, BSD-2-Clause/3-Clause, ISC and PostgreSQL License.
- LGPL requires an explicit review; commercial-license, RPL, GPL/AGPL and non-commercial dependencies are excluded by default.
- Template repository license and dependency licenses are audited separately.
- No generated application may include current MediatR >=13 or AutoMapper >=15 under the default policy without an approved license decision.
- Package installation is task-scoped; candidates in the resource matrix are not considered installed until their implementation task adds and tests them.
