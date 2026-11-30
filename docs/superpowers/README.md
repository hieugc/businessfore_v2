# BusinessForge — active engineering workflow

**Execution owner:** ChatGPT using GitHub + Superpowers. Merlin is no longer part of the execution path.

## Current state

- Repository: [hieugc/businessforge](https://github.com/hieugc/businessforge)
- Branch policy: `main` only; no branches or pull requests.
- Current main baseline: `81d4bf4f20193d5dd6aaf9e7f536a91471e77a29`.
- Registry: 83 total tasks; 19 DONE; 62 TODO; 2 IN_PROGRESS; 0 BLOCKED.
- Last passing CI run [44806505434](https://github.com/hieugc/businessforge/actions/runs/44806505434): PASS — 30 Python, 99 .NET Release, dependency audit, Release FullBuild, Studio production build, schema 9/9, relationship 15/15 and API smoke.
- B-03 and B-04 are DONE. B-05/B-06 implementation is committed with earlier Release CI passes on their candidate SHAs; final integrated latest-main verification remains queued. B-07 implementation is in progress. B-04 full Release verification passed in [Actions run 44867721617](https://github.com/hieugc/businessforge/actions/runs/44867721617): 31 Python tests, 99 .NET Release tests, dependency audit, FullBuild, Studio production build, schema 15/15, status 4/4, relationships 15/15 and API smoke.

## Authoritative project documents

1. [Application Factory design](specs/2026-11-21-businessforge-application-factory-design.md) — selected architecture and quality boundaries.
2. [Master implementation plan](plans/2026-11-21-businessforge-application-factory.md) — execution order for all 66 remaining tasks.
3. [Task registry](../../tasks/tasks.json) — the only source of task status.
4. [Architecture Engine blueprint](../14-architecture-engine-blueprint.md) — profile dimensions, first supported profile, IR/plan contracts and worker integration.
5. [OSS-first policy](../12-oss-first-architecture.md) and [dependency-first generator policy](../13-dependency-first-code-generation.md).
6. [Task specifications](../merlin/tasks) — legacy directory retained to preserve existing links and detailed per-task class/method/acceptance briefs. These documents are specifications only; they do not require Merlin.

## Working rules

- One task at a time, respecting `depends_on`.
- Use Superpowers brainstorming/design/planning/TDD/execution/review/verification skills.
- Read only the selected task brief, relevant source, tests and contracts before each task.
- Tests first: observe RED, implement minimal GREEN, refactor, run focused and full Release verification.
- Reuse OSS and official generators before writing custom infrastructure.
- Update task status only with committed source and actual test evidence.
- Every commit includes its task ID. Update `main` fast-forward only after checking the current remote SHA.
- No generated output, connected repositories, secrets or machine-specific state in the platform repository.
- Do not modify the completed foundation without regression evidence.

## Task status commands

```bash
python3 tasks/scripts/taskctl.py summary
python3 tasks/scripts/taskctl.py list --phase P1
python3 tasks/scripts/taskctl.py show B-03
```

## Plan and evidence

The master plan lists all unfinished IDs in dependency order. Detailed specifications remain in `docs/merlin/tasks/` for compatibility. Each task's `tasks/tasks.json` record must include the implementation commit, focused/full test command and result, generated artifact/report digest when applicable, and remote SHA.

A task remains TODO or IN_PROGRESS when the environment cannot provide required evidence. Never convert a task to DONE based on documentation or a code diff alone.
