# Multi-project GitHub main-only policy

## Per-project binding
Store repository ID/name, account GitHub App installation ID, `origin/main` SHA, project ID, generation ID, last verified SHA. Keep credentials outside manifests in a secret store. Source repos for CRM and HRM remain separate from the BusinessForge platform repo.

## Direct push sequence
1. Fetch `origin/main` and read SHA.
2. Acquire a per-project generation lock and produce an isolated snapshot from that exact main.
3. Apply reviewed business revision, generate, preview diff, build and test.
4. Write a single commit: `[BF-CRM-000142] Update Lead assignment rules` plus Generation ID trailer.
5. Push to `origin/main` using **fast-forward only**. Never force-push, merge, rebase, create PR or branch.
6. Fetch/compare the remote commit SHA, then update Source Explorer mapping. If push failed, don't claim main was updated.
7. On stale main, re-run from the latest baseline and re-test; on conflict, block rather than overwrite.

## Bootstrap commands

```bash
gh auth login
bash scripts/github-init.sh OWNER/businessforge
bash scripts/git-push-main.sh BF-CORE-000001 'Initial source and documents'
```

`github-init.sh` creates a private repo if missing and sets origin; does not push. `git-push-main.sh` refuses divergent histories, runs verification, commits only changed files and checks remote SHA. It does not use a GitHub App yet, just authenticated local `gh` and `git`; a GitHub App is a later task.

## Safety checks
A protected `main` branch may reject direct pushes. The product must report that failure and respect policies. Never bypass required checks or scan for secrets in ignored folders. If the user has an existing unrelated history, import it as a distinct project and regenerate from its own current main; do not graft the platform repository onto it.
