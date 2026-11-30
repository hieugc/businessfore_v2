import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { sha256Hex } from '../../compiler/index.ts';
import { AppError } from '../../shared/errors.ts';
import type { SqliteWorkspaceStore } from '../infrastructure/sqlite-store.ts';

const execFileAsync = promisify(execFile);

export interface ConnectionSummary {
  id: string;
  workspaceId: string;
  installationId: string;
  accountLogin: string;
  allowedRepositories: string[];
  secretRef: string;
  status: 'Active' | 'Revoked';
  createdAt: string;
  updatedAt: string;
}

export interface TokenLease {
  token: string;
  expiresUtc: string;
  permissionSet: string[];
}

export type TokenProvider = (
  installationId: string,
  repositorySlug: string,
  secretRef: string
) => Promise<TokenLease>;

export interface RepoBinding {
  workspaceId: string;
  projectId: string;
  installationId: string;
  repositoryId: string;
  owner: string;
  name: string;
  repositorySlug: string;
  branch: 'main';
  version: number;
  updatedAt: string;
}

export interface RepoTarget {
  workspaceId: string;
  projectId: string;
  installationId: string;
  repositoryId: string;
  repositorySlug: string;
  branch: 'main';
  version: number;
}

export interface GenerationLease {
  workspaceId: string;
  repositoryId: string;
  branch: string;
  holderJobId: string;
  fenceToken: number;
  baseSha: string | null;
  expiresAt: string;
}

export interface PinnedBase {
  repositoryId: string;
  branch: string;
  baseSha: string;
  fenceToken: number;
  observedUtc: string;
}

export interface SnapshotHandle {
  jobId: string;
  root: string;
  baseSha: string;
  repoId: string;
  leaseFence: number;
}

export interface StagedChangeSet {
  paths: string[];
  skippedExcluded: string[];
  diffHash: string;
  verificationId: string;
}

export interface GenerationAuditRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  jobId: string;
  idempotencyKey: string;
  generationId: string;
  baseSha: string;
  commitSha: string | null;
  diffHash: string;
  gateId: string;
  actorId: string;
  status: 'Reserved' | 'NoChanges' | 'Committed' | 'Submitted' | 'Conflict';
  createdAt: string;
}

export interface PublishResult {
  status: 'Submitted' | 'StaleBase' | 'Conflict' | 'Unknown';
  commitSha?: string;
  observedSha?: string;
  reason?: string;
}

export interface RemoteReceipt {
  commitSha: string;
  observedMainSha: string | null;
  verifiedUtc: string;
  attemptCount: number;
  status: 'VerifiedAtHead' | 'VerifiedThenAdvanced' | 'RetriedAndVerified' | 'Conflict' | 'Unknown';
  reasonCode?: string;
}

export function redactGitHubSecrets(input: string, extraSecrets: string[] = []): string {
  let out = input
    .replace(/\b(gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{10,})\b/g, '[REDACTED_GH_TOKEN]')
    .replace(/(x-access-token:)[^@\s/]+(@)/gi, '$1[REDACTED]$2')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

async function runGit(
  args: string[],
  cwd?: string,
  extraSecrets: string[] = []
): Promise<{ stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync('git', args, {
      cwd,
      timeout: 15000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
    });
    return {
      stdout: String(res.stdout ?? ''),
      stderr: String(res.stderr ?? ''),
    };
  } catch (err) {
    const e = err as { message?: string; stdout?: string; stderr?: string };
    const combined = redactGitHubSecrets(
      [e.message, e.stderr, e.stdout].filter(Boolean).join('\n'),
      extraSecrets
    );
    throw new Error(combined);
  }
}

function repoAllowed(allowedPatterns: string[], repositorySlug: string): boolean {
  if (allowedPatterns.length === 0) return false;
  return allowedPatterns.some((pattern) => {
    const p = pattern.trim();
    if (!p) return false;
    if (p === '*' || p === repositorySlug) return true;
    if (p.endsWith('/*')) {
      const ownerPrefix = p.slice(0, -1);
      return repositorySlug.startsWith(ownerPrefix);
    }
    return false;
  });
}

function isSensitiveOrForbiddenPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..') || path.isAbsolute(relPath)) return true;
  const base = path.posix.basename(norm).toLowerCase();
  if (
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.key') ||
    base.endsWith('.pem') ||
    base.endsWith('.log') ||
    norm.startsWith('.git/') ||
    norm.includes('/.git/') ||
    norm.startsWith('node_modules/')
  ) {
    return true;
  }
  return false;
}

export class InstallationConnectionService {
  private readonly store: SqliteWorkspaceStore;
  private readonly tokenCache = new Map<string, TokenLease>();
  private readonly inFlight = new Map<string, Promise<TokenLease>>();
  private readonly defaultProvider: TokenProvider;

  constructor(store: SqliteWorkspaceStore, provider?: TokenProvider) {
    this.store = store;
    this.defaultProvider =
      provider ??
      (async (installationId, repositorySlug) => ({
        token: `ghs_${sha256Hex(`${installationId}:${repositorySlug}:${Date.now()}`).slice(0, 24)}`,
        expiresUtc: new Date(Date.now() + 55 * 60 * 1000).toISOString(),
        permissionSet: ['contents:write', 'metadata:read'],
      }));
  }

  bindInstallation(params: {
    workspaceId: string;
    installationId: string;
    accountLogin: string;
    allowedRepositories: string[];
    secretRef: string;
  }): ConnectionSummary {
    const installationId = params.installationId.trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(installationId)) {
      throw new AppError(400, 'Invalid GitHub installationId.');
    }
    const accountLogin = params.accountLogin.trim();
    if (!accountLogin) {
      throw new AppError(400, 'accountLogin is required.');
    }
    const secretRef = params.secretRef.trim();
    if (!secretRef) {
      throw new AppError(400, 'secretRef is required (reference only, never raw secret).');
    }
    const now = new Date().toISOString();
    const existing = this.store.db
      .prepare('SELECT * FROM github_installations WHERE workspace_id = ? AND installation_id = ?')
      .get(params.workspaceId, installationId) as
      | {
          id: string;
          created_at: string;
        }
      | undefined;

    const id = existing?.id ?? crypto.randomUUID();
    const createdAt = existing?.created_at ?? now;

    if (existing) {
      this.store.db
        .prepare(
          `UPDATE github_installations
           SET account_login = ?, allowed_repositories_json = ?, secret_ref = ?, status = 'Active', updated_at = ?
           WHERE workspace_id = ? AND installation_id = ?`
        )
        .run(
          accountLogin,
          JSON.stringify(params.allowedRepositories),
          secretRef,
          now,
          params.workspaceId,
          installationId
        );
    } else {
      this.store.db
        .prepare(
          `INSERT INTO github_installations (
            id, workspace_id, installation_id, account_login, allowed_repositories_json, secret_ref, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'Active', ?, ?)`
        )
        .run(
          id,
          params.workspaceId,
          installationId,
          accountLogin,
          JSON.stringify(params.allowedRepositories),
          secretRef,
          createdAt,
          now
        );
    }

    return {
      id,
      workspaceId: params.workspaceId,
      installationId,
      accountLogin,
      allowedRepositories: [...params.allowedRepositories],
      secretRef,
      status: 'Active',
      createdAt,
      updatedAt: now,
    };
  }

  listInstallations(workspaceId: string): ConnectionSummary[] {
    const rows = this.store.db
      .prepare('SELECT * FROM github_installations WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspaceId) as Array<{
      id: string;
      workspace_id: string;
      installation_id: string;
      account_login: string;
      allowed_repositories_json: string;
      secret_ref: string;
      status: 'Active' | 'Revoked';
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspace_id,
      installationId: r.installation_id,
      accountLogin: r.account_login,
      allowedRepositories: JSON.parse(r.allowed_repositories_json) as string[],
      secretRef: r.secret_ref,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  getInstallation(workspaceId: string, installationId: string): ConnectionSummary | undefined {
    const list = this.listInstallations(workspaceId);
    return list.find((i) => i.installationId === installationId);
  }

  revokeInstallation(workspaceId: string, installationId: string): ConnectionSummary {
    const now = new Date().toISOString();
    const res = this.store.db
      .prepare(
        `UPDATE github_installations SET status = 'Revoked', updated_at = ? WHERE workspace_id = ? AND installation_id = ?`
      )
      .run(now, workspaceId, installationId);
    if (Number(res.changes) === 0) {
      throw new AppError(404, `GitHub installation '${installationId}' not found in workspace.`);
    }
    const prefix = `${workspaceId}:${installationId}:`;
    for (const k of this.tokenCache.keys()) {
      if (k.startsWith(prefix)) this.tokenCache.delete(k);
    }
    return this.getInstallation(workspaceId, installationId)!;
  }

  async getInstallationToken(
    workspaceId: string,
    installationId: string,
    repositorySlug: string,
    provider?: TokenProvider
  ): Promise<TokenLease> {
    const conn = this.getInstallation(workspaceId, installationId);
    if (!conn) {
      throw new AppError(403, `GitHub installation '${installationId}' is not connected to workspace.`);
    }
    if (conn.status !== 'Active') {
      throw new AppError(403, `GitHub installation '${installationId}' has been revoked; reauthorize before pushing.`);
    }
    if (!repoAllowed(conn.allowedRepositories, repositorySlug)) {
      throw new AppError(403, `Repository '${repositorySlug}' is not permitted by installation '${installationId}'.`);
    }

    const cacheKey = `${workspaceId}:${installationId}:${repositorySlug}`;
    const cached = this.tokenCache.get(cacheKey);
    if (cached && Date.parse(cached.expiresUtc) - Date.now() > 30_000) {
      return cached;
    }

    const inflight = this.inFlight.get(cacheKey);
    if (inflight) {
      return inflight;
    }

    const useProvider = provider ?? this.defaultProvider;
    const promise = (async () => {
      try {
        const lease = await useProvider(installationId, repositorySlug, conn.secretRef);
        const latest = this.getInstallation(workspaceId, installationId);
        if (!latest || latest.status !== 'Active') {
          throw new AppError(403, `GitHub installation '${installationId}' was revoked.`);
        }
        this.tokenCache.set(cacheKey, lease);
        return lease;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, promise);
    return promise;
  }
}

export class RepositoryBindingService {
  private readonly store: SqliteWorkspaceStore;
  private readonly connections: InstallationConnectionService;

  constructor(store: SqliteWorkspaceStore, connections: InstallationConnectionService) {
    this.store = store;
    this.connections = connections;
  }

  bindRepository(params: {
    workspaceId: string;
    projectId: string;
    installationId: string;
    repositorySlug: string;
    repositoryId?: string;
    expectedVersion?: number;
  }): RepoBinding {
    const project = this.store.getProject(params.workspaceId, params.projectId);
    if (!project) {
      throw new AppError(404, `Project '${params.projectId}' not found in workspace.`);
    }
    const slug = params.repositorySlug.trim();
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(slug)) {
      throw new AppError(400, 'Repository slug must follow owner/repo format.');
    }
    const [owner, name] = slug.split('/');
    const conn = this.connections.getInstallation(params.workspaceId, params.installationId);
    if (!conn || conn.status !== 'Active') {
      throw new AppError(403, `Installation '${params.installationId}' is inactive or outside workspace.`);
    }
    if (!repoAllowed(conn.allowedRepositories, slug)) {
      throw new AppError(403, `Installation '${params.installationId}' does not permit '${slug}'.`);
    }

    const repositoryId =
      params.repositoryId?.trim() ||
      `repo_${sha256Hex(`${params.installationId}:${slug}`).slice(0, 12)}`;

    const now = new Date().toISOString();

    return this.store.withTransaction(() => {
      const dup = this.store.db
        .prepare(
          'SELECT project_id FROM project_repo_bindings WHERE workspace_id = ? AND repository_id = ? AND project_id <> ?'
        )
        .get(params.workspaceId, repositoryId, params.projectId) as { project_id: string } | undefined;
      if (dup) {
        throw new AppError(
          409,
          `Repository '${repositoryId}' is already bound to project '${dup.project_id}'.`
        );
      }

      const existing = this.store.db
        .prepare('SELECT version FROM project_repo_bindings WHERE workspace_id = ? AND project_id = ?')
        .get(params.workspaceId, params.projectId) as { version: number } | undefined;

      if (existing && params.expectedVersion !== undefined && existing.version !== params.expectedVersion) {
        throw new AppError(
          409,
          `Repository binding version mismatch: expected ${params.expectedVersion}, actual ${existing.version}.`
        );
      }

      const nextVersion = existing ? existing.version + 1 : 1;
      if (existing) {
        this.store.db
          .prepare(
            `UPDATE project_repo_bindings
             SET installation_id = ?, repository_id = ?, owner = ?, name = ?, repository_slug = ?, branch = 'main', version = ?, updated_at = ?
             WHERE workspace_id = ? AND project_id = ?`
          )
          .run(
            params.installationId,
            repositoryId,
            owner,
            name,
            slug,
            nextVersion,
            now,
            params.workspaceId,
            params.projectId
          );
      } else {
        this.store.db
          .prepare(
            `INSERT INTO project_repo_bindings (
              workspace_id, project_id, installation_id, repository_id, owner, name, repository_slug, branch, version, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'main', ?, ?)`
          )
          .run(
            params.workspaceId,
            params.projectId,
            params.installationId,
            repositoryId,
            owner,
            name,
            slug,
            nextVersion,
            now
          );
      }

      project.repositorySlug = slug;
      this.store.updateProject(params.workspaceId, project);

      return {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        installationId: params.installationId,
        repositoryId,
        owner,
        name,
        repositorySlug: slug,
        branch: 'main',
        version: nextVersion,
        updatedAt: now,
      };
    });
  }

  resolveTarget(workspaceId: string, projectId: string): RepoTarget {
    const row = this.store.db
      .prepare('SELECT * FROM project_repo_bindings WHERE workspace_id = ? AND project_id = ?')
      .get(workspaceId, projectId) as
      | {
          workspace_id: string;
          project_id: string;
          installation_id: string;
          repository_id: string;
          repository_slug: string;
          branch: 'main';
          version: number;
        }
      | undefined;
    if (!row) {
      throw new AppError(404, `Missing repository binding for project '${projectId}'.`);
    }
    const conn = this.connections.getInstallation(workspaceId, row.installation_id);
    if (!conn || conn.status !== 'Active') {
      throw new AppError(403, `Installation '${row.installation_id}' is revoked or unavailable.`);
    }
    return {
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      installationId: row.installation_id,
      repositoryId: row.repository_id,
      repositorySlug: row.repository_slug,
      branch: row.branch,
      version: row.version,
    };
  }
}

export class GenerationLeaseService {
  private readonly store: SqliteWorkspaceStore;

  constructor(store: SqliteWorkspaceStore) {
    this.store = store;
  }

  acquireLease(params: {
    workspaceId: string;
    repositoryId: string;
    branch?: string;
    jobId: string;
    ttlMs?: number;
  }): GenerationLease {
    const branch = params.branch ?? 'main';
    const ttlMs = params.ttlMs ?? 30_000;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlMs).toISOString();

    return this.store.withTransaction(() => {
      const existing = this.store.db
        .prepare(
          'SELECT holder_job_id, fence_token, base_sha, expires_at FROM repo_generation_leases WHERE workspace_id = ? AND repository_id = ? AND branch = ?'
        )
        .get(params.workspaceId, params.repositoryId, branch) as
        | { holder_job_id: string; fence_token: number; base_sha: string | null; expires_at: string }
        | undefined;

      if (existing) {
        const expired = Date.parse(existing.expires_at) <= nowMs;
        if (!expired && existing.holder_job_id !== params.jobId) {
          throw new AppError(
            409,
            `Repository '${params.repositoryId}@${branch}' lease is held by job '${existing.holder_job_id}'.`
          );
        }
        const nextFence = existing.fence_token + 1;
        this.store.db
          .prepare(
            `UPDATE repo_generation_leases
             SET holder_job_id = ?, fence_token = ?, expires_at = ?, updated_at = ?
             WHERE workspace_id = ? AND repository_id = ? AND branch = ?`
          )
          .run(
            params.jobId,
            nextFence,
            expiresAt,
            nowIso,
            params.workspaceId,
            params.repositoryId,
            branch
          );
        return {
          workspaceId: params.workspaceId,
          repositoryId: params.repositoryId,
          branch,
          holderJobId: params.jobId,
          fenceToken: nextFence,
          baseSha: existing.base_sha,
          expiresAt,
        };
      }

      this.store.db
        .prepare(
          `INSERT INTO repo_generation_leases (
            workspace_id, repository_id, branch, holder_job_id, fence_token, base_sha, expires_at, updated_at
          ) VALUES (?, ?, ?, ?, 1, NULL, ?, ?)`
        )
        .run(params.workspaceId, params.repositoryId, branch, params.jobId, expiresAt, nowIso);

      return {
        workspaceId: params.workspaceId,
        repositoryId: params.repositoryId,
        branch,
        holderJobId: params.jobId,
        fenceToken: 1,
        baseSha: null,
        expiresAt,
      };
    });
  }

  assertLeaseHeld(
    workspaceId: string,
    repositoryId: string,
    branch: string,
    jobId: string,
    fenceToken: number
  ): void {
    const row = this.store.db
      .prepare(
        'SELECT holder_job_id, fence_token, expires_at FROM repo_generation_leases WHERE workspace_id = ? AND repository_id = ? AND branch = ?'
      )
      .get(workspaceId, repositoryId, branch) as
      | { holder_job_id: string; fence_token: number; expires_at: string }
      | undefined;

    if (!row || row.holder_job_id !== jobId || row.fence_token !== fenceToken) {
      throw new AppError(409, `Lease lost: job '${jobId}' fence ${fenceToken} is stale.`);
    }
    if (Date.parse(row.expires_at) <= Date.now()) {
      throw new AppError(409, `Lease expired for job '${jobId}' fence ${fenceToken}.`);
    }
  }

  releaseLease(
    workspaceId: string,
    repositoryId: string,
    branch: string,
    jobId: string,
    fenceToken: number
  ): void {
    this.store.db
      .prepare(
        'DELETE FROM repo_generation_leases WHERE workspace_id = ? AND repository_id = ? AND branch = ? AND holder_job_id = ? AND fence_token = ?'
      )
      .run(workspaceId, repositoryId, branch, jobId, fenceToken);
  }

  async fetchMainAndPinBase(params: {
    lease: GenerationLease;
    remoteUrl: string;
    token?: string;
  }): Promise<PinnedBase> {
    const { lease, remoteUrl, token } = params;
    this.assertLeaseHeld(
      lease.workspaceId,
      lease.repositoryId,
      lease.branch,
      lease.holderJobId,
      lease.fenceToken
    );

    const refSpec = `refs/heads/${lease.branch}`;
    const { stdout } = await runGit(
      ['ls-remote', remoteUrl, refSpec],
      undefined,
      token ? [token] : []
    );
    const line = stdout.trim().split('\n').find(Boolean);
    const baseSha = line ? line.split(/\s+/)[0] : '';
    if (!baseSha || !/^[0-9a-f]{40}$/i.test(baseSha)) {
      throw new AppError(404, `Remote ref '${refSpec}' could not be resolved.`);
    }

    this.store.withTransaction(() => {
      this.assertLeaseHeld(
        lease.workspaceId,
        lease.repositoryId,
        lease.branch,
        lease.holderJobId,
        lease.fenceToken
      );
      this.store.db
        .prepare(
          `UPDATE repo_generation_leases
           SET base_sha = ?, updated_at = ?
           WHERE workspace_id = ? AND repository_id = ? AND branch = ? AND holder_job_id = ? AND fence_token = ?`
        )
        .run(
          baseSha,
          new Date().toISOString(),
          lease.workspaceId,
          lease.repositoryId,
          lease.branch,
          lease.holderJobId,
          lease.fenceToken
        );
    });

    return {
      repositoryId: lease.repositoryId,
      branch: lease.branch,
      baseSha,
      fenceToken: lease.fenceToken,
      observedUtc: new Date().toISOString(),
    };
  }
}

export class SnapshotWorkspace {
  static async create(params: {
    snapshotsRoot: string;
    pinnedBase: PinnedBase;
    remoteUrl: string;
    jobId: string;
    token?: string;
  }): Promise<SnapshotHandle> {
    if (!/^[A-Za-z0-9._-]+$/.test(params.jobId)) {
      throw new AppError(400, 'Invalid jobId for snapshot workspace.');
    }
    const baseResolved = path.resolve(params.snapshotsRoot);
    const root = path.resolve(baseResolved, params.jobId);
    if (!root.startsWith(baseResolved + path.sep)) {
      throw new AppError(400, 'Snapshot path escapes snapshotsRoot.');
    }

    await fs.rm(root, { recursive: true, force: true });
    await fs.mkdir(root, { recursive: true });
    const secrets = params.token ? [params.token] : [];

    await runGit(['init', '-q'], root, secrets);
    await runGit(['config', 'user.name', 'BusinessForge Factory'], root, secrets);
    await runGit(['config', 'user.email', 'factory@businessforge.local'], root, secrets);
    await runGit(['fetch', '--quiet', '--depth', '1', params.remoteUrl, params.pinnedBase.baseSha], root, secrets);
    await runGit(['checkout', '--quiet', '--detach', params.pinnedBase.baseSha], root, secrets);

    const head = (await runGit(['rev-parse', 'HEAD'], root, secrets)).stdout.trim();
    if (head !== params.pinnedBase.baseSha) {
      throw new AppError(409, `Snapshot HEAD mismatch: expected ${params.pinnedBase.baseSha}, got ${head}.`);
    }

    const status = (await runGit(['status', '--porcelain'], root, secrets)).stdout.trim();
    if (status) {
      throw new AppError(409, 'Fresh snapshot working tree is not clean.');
    }

    return {
      jobId: params.jobId,
      root,
      baseSha: params.pinnedBase.baseSha,
      repoId: params.pinnedBase.repositoryId,
      leaseFence: params.pinnedBase.fenceToken,
    };
  }

  static async stageOwnedChanges(params: {
    handle: SnapshotHandle;
    files: Record<string, string>;
    allowedPlanPaths: string[];
    verificationId: string;
  }): Promise<StagedChangeSet> {
    const allowedSet = new Set(allowedPlanPathsOrNormalize(params.allowedPlanPaths));
    const stagedPaths: string[] = [];
    const skippedExcluded: string[] = [];

    for (const [rawRel, content] of Object.entries(params.files)) {
      const norm = rawRel.replace(/\\/g, '/').replace(/^\/+/, '');
      if (isSensitiveOrForbiddenPath(norm) || !allowedSet.has(norm)) {
        skippedExcluded.push(norm);
        continue;
      }
      const absTarget = path.resolve(params.handle.root, norm);
      if (!absTarget.startsWith(params.handle.root + path.sep)) {
        skippedExcluded.push(norm);
        continue;
      }
      await fs.mkdir(path.dirname(absTarget), { recursive: true });
      await fs.writeFile(absTarget, content, 'utf8');
      stagedPaths.push(norm);
    }

    if (stagedPaths.length > 0) {
      await runGit(['add', '--', ...stagedPaths], params.handle.root);
    }

    const diff = (await runGit(['diff', '--cached', '--binary'], params.handle.root)).stdout;
    const diffHash = diff ? sha256Hex(diff) : '';

    return {
      paths: stagedPaths,
      skippedExcluded,
      diffHash,
      verificationId: params.verificationId,
    };
  }

  static async cleanup(handle: SnapshotHandle): Promise<void> {
    if (fsSync.existsSync(handle.root)) {
      await fs.rm(handle.root, { recursive: true, force: true });
    }
  }
}

function allowedPlanPathsOrNormalize(pathsList: string[]): string[] {
  return pathsList.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
}

export class GenerationAuditWriter {
  private readonly store: SqliteWorkspaceStore;

  constructor(store: SqliteWorkspaceStore) {
    this.store = store;
  }

  reserveId(params: {
    workspaceId: string;
    projectId: string;
    jobId: string;
    idempotencyKey: string;
    baseSha: string;
    gateId: string;
    actorId: string;
  }): GenerationAuditRecord {
    return this.store.withTransaction(() => {
      const existing = this.store.db
        .prepare('SELECT * FROM generation_audits WHERE workspace_id = ? AND idempotency_key = ?')
        .get(params.workspaceId, params.idempotencyKey) as
        | {
            id: string;
            workspace_id: string;
            project_id: string;
            job_id: string;
            idempotency_key: string;
            generation_id: string;
            base_sha: string;
            commit_sha: string | null;
            diff_hash: string;
            gate_id: string;
            actor_id: string;
            status: GenerationAuditRecord['status'];
            created_at: string;
          }
        | undefined;
      if (existing) {
        return {
          id: existing.id,
          workspaceId: existing.workspace_id,
          projectId: existing.project_id,
          jobId: existing.job_id,
          idempotencyKey: existing.idempotency_key,
          generationId: existing.generation_id,
          baseSha: existing.base_sha,
          commitSha: existing.commit_sha,
          diffHash: existing.diff_hash,
          gateId: existing.gate_id,
          actorId: existing.actor_id,
          status: existing.status,
          createdAt: existing.created_at,
        };
      }

      const countRow = this.store.db
        .prepare('SELECT COUNT(*) AS cnt FROM generation_audits WHERE workspace_id = ?')
        .get(params.workspaceId) as { cnt: number };
      const seq = Number(countRow.cnt ?? 0) + 1;
      const scope = params.projectId.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'APP';
      const generationId = `BF-${scope}-${String(seq).padStart(6, '0')}`;
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      this.store.db
        .prepare(
          `INSERT INTO generation_audits (
            id, workspace_id, project_id, job_id, idempotency_key, generation_id,
            base_sha, commit_sha, diff_hash, gate_id, actor_id, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '', ?, ?, 'Reserved', ?)`
        )
        .run(
          id,
          params.workspaceId,
          params.projectId,
          params.jobId,
          params.idempotencyKey,
          generationId,
          params.baseSha,
          params.gateId,
          params.actorId,
          now
        );

      return {
        id,
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        jobId: params.jobId,
        idempotencyKey: params.idempotencyKey,
        generationId,
        baseSha: params.baseSha,
        commitSha: null,
        diffHash: '',
        gateId: params.gateId,
        actorId: params.actorId,
        status: 'Reserved',
        createdAt: now,
      };
    });
  }

  async commitVerified(params: {
    workspaceId: string;
    projectId: string;
    jobId: string;
    idempotencyKey: string;
    handle: SnapshotHandle;
    staged: StagedChangeSet;
    gateId: string;
    actorId: string;
  }): Promise<GenerationAuditRecord> {
    const reserved = this.reserveId({
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      jobId: params.jobId,
      idempotencyKey: params.idempotencyKey,
      baseSha: params.handle.baseSha,
      gateId: params.gateId,
      actorId: params.actorId,
    });

    if (reserved.commitSha && (reserved.status === 'Committed' || reserved.status === 'Submitted')) {
      return reserved;
    }

    if (!params.staged.diffHash) {
      this.store.db
        .prepare(`UPDATE generation_audits SET status = 'NoChanges', diff_hash = '' WHERE id = ?`)
        .run(reserved.id);
      return { ...reserved, status: 'NoChanges', diffHash: '' };
    }

    const message = [
      `chore(${params.projectId}): generate verified application artifacts`,
      '',
      `BusinessForge-Generation-ID: ${reserved.generationId}`,
      `BusinessForge-Gate-ID: ${params.gateId}`,
      `BusinessForge-Job-ID: ${params.jobId}`,
      `BusinessForge-Diff-Hash: ${params.staged.diffHash}`,
    ].join('\n');

    await runGit(['commit', '-q', '-m', message], params.handle.root);
    const commitSha = (await runGit(['rev-parse', 'HEAD'], params.handle.root)).stdout.trim();

    this.store.db
      .prepare(
        `UPDATE generation_audits SET commit_sha = ?, diff_hash = ?, status = 'Committed' WHERE id = ?`
      )
      .run(commitSha, params.staged.diffHash, reserved.id);

    return {
      ...reserved,
      commitSha,
      diffHash: params.staged.diffHash,
      status: 'Committed',
    };
  }

  markStatus(auditId: string, status: GenerationAuditRecord['status']): void {
    this.store.db
      .prepare('UPDATE generation_audits SET status = ? WHERE id = ?')
      .run(status, auditId);
  }

  getByGenerationId(workspaceId: string, generationId: string): GenerationAuditRecord | undefined {
    const row = this.store.db
      .prepare('SELECT * FROM generation_audits WHERE workspace_id = ? AND generation_id = ?')
      .get(workspaceId, generationId) as
      | {
          id: string;
          workspace_id: string;
          project_id: string;
          job_id: string;
          idempotency_key: string;
          generation_id: string;
          base_sha: string;
          commit_sha: string | null;
          diff_hash: string;
          gate_id: string;
          actor_id: string;
          status: GenerationAuditRecord['status'];
          created_at: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      jobId: row.job_id,
      idempotencyKey: row.idempotency_key,
      generationId: row.generation_id,
      baseSha: row.base_sha,
      commitSha: row.commit_sha,
      diffHash: row.diff_hash,
      gateId: row.gate_id,
      actorId: row.actor_id,
      status: row.status,
      createdAt: row.created_at,
    };
  }
}

export class MainPublisher {
  private readonly leases: GenerationLeaseService;
  private readonly audits: GenerationAuditWriter;

  constructor(leases: GenerationLeaseService, audits: GenerationAuditWriter) {
    this.leases = leases;
    this.audits = audits;
  }

  async pushFastForward(params: {
    lease: GenerationLease;
    handle: SnapshotHandle;
    audit: GenerationAuditRecord;
    remoteUrl: string;
    token?: string;
  }): Promise<PublishResult> {
    const { lease, handle, audit, remoteUrl, token } = params;
    const secrets = token ? [token] : [];

    this.leases.assertLeaseHeld(
      lease.workspaceId,
      lease.repositoryId,
      lease.branch,
      lease.holderJobId,
      lease.fenceToken
    );

    if (!audit.commitSha) {
      throw new AppError(400, 'Cannot push audit record without commitSha.');
    }

    const lsOut = (
      await runGit(['ls-remote', remoteUrl, `refs/heads/${lease.branch}`], handle.root, secrets)
    ).stdout;
    const observedSha = lsOut.trim().split(/\s+/)[0] || '';
    if (observedSha !== audit.baseSha) {
      this.audits.markStatus(audit.id, 'Conflict');
      return {
        status: 'StaleBase',
        commitSha: audit.commitSha,
        observedSha,
        reason: `Remote ${lease.branch} moved from ${audit.baseSha} to ${observedSha}. Regenerate from latest main.`,
      };
    }

    try {
      await runGit(
        ['push', remoteUrl, `${audit.commitSha}:refs/heads/${lease.branch}`],
        handle.root,
        secrets
      );
      this.audits.markStatus(audit.id, 'Submitted');
      return {
        status: 'Submitted',
        commitSha: audit.commitSha,
        observedSha: audit.commitSha,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('non-fast-forward') || msg.includes('fetch first') || msg.includes('[rejected]')) {
        this.audits.markStatus(audit.id, 'Conflict');
        const latestOut = (
          await runGit(['ls-remote', remoteUrl, `refs/heads/${lease.branch}`], handle.root, secrets)
        ).stdout;
        return {
          status: 'Conflict',
          commitSha: audit.commitSha,
          observedSha: latestOut.trim().split(/\s+/)[0] || '',
          reason: 'Remote main advanced concurrently; non-fast-forward push rejected cleanly.',
        };
      }
      return {
        status: 'Unknown',
        commitSha: audit.commitSha,
        reason: redactGitHubSecrets(msg, secrets),
      };
    }
  }
}

export class RemoteReceiptVerifier {
  private readonly leases: GenerationLeaseService;
  private readonly publisher: MainPublisher;
  private readonly audits: GenerationAuditWriter;

  constructor(leases: GenerationLeaseService, publisher: MainPublisher, audits: GenerationAuditWriter) {
    this.leases = leases;
    this.publisher = publisher;
    this.audits = audits;
  }

  async verifyAndRetry(params: {
    lease: GenerationLease;
    handle: SnapshotHandle;
    audit: GenerationAuditRecord;
    remoteUrl: string;
    retryIfAtBase?: boolean;
    token?: string;
  }): Promise<RemoteReceipt> {
    const { lease, handle, audit, remoteUrl, retryIfAtBase = true, token } = params;
    const secrets = token ? [token] : [];
    const verifiedUtc = new Date().toISOString();

    if (!audit.commitSha) {
      return {
        commitSha: '',
        observedMainSha: null,
        verifiedUtc,
        attemptCount: 1,
        status: 'Unknown',
        reasonCode: 'MISSING_COMMIT_SHA',
      };
    }

    const lsOut = (
      await runGit(['ls-remote', remoteUrl, `refs/heads/${lease.branch}`], handle.root, secrets)
    ).stdout;
    const observedHead = lsOut.trim().split(/\s+/)[0] || null;

    if (observedHead === audit.commitSha) {
      this.audits.markStatus(audit.id, 'Submitted');
      return {
        commitSha: audit.commitSha,
        observedMainSha: observedHead,
        verifiedUtc,
        attemptCount: 1,
        status: 'VerifiedAtHead',
      };
    }

    if (observedHead) {
      await runGit(['fetch', '--quiet', remoteUrl, `refs/heads/${lease.branch}`], handle.root, secrets);
      try {
        await runGit(
          ['merge-base', '--is-ancestor', audit.commitSha, observedHead],
          handle.root,
          secrets
        );
        this.audits.markStatus(audit.id, 'Submitted');
        return {
          commitSha: audit.commitSha,
          observedMainSha: observedHead,
          verifiedUtc,
          attemptCount: 1,
          status: 'VerifiedThenAdvanced',
        };
      } catch {
        // Not an ancestor — either still at baseSha or diverged
      }
    }

    if (retryIfAtBase && observedHead === audit.baseSha) {
      const pushRes = await this.publisher.pushFastForward({
        lease,
        handle,
        audit,
        remoteUrl,
        token,
      });
      if (pushRes.status === 'Submitted') {
        return {
          commitSha: audit.commitSha,
          observedMainSha: audit.commitSha,
          verifiedUtc,
          attemptCount: 2,
          status: 'RetriedAndVerified',
        };
      }
      return {
        commitSha: audit.commitSha,
        observedMainSha: pushRes.observedSha ?? observedHead,
        verifiedUtc,
        attemptCount: 2,
        status: pushRes.status === 'Conflict' || pushRes.status === 'StaleBase' ? 'Conflict' : 'Unknown',
        reasonCode: pushRes.reason,
      };
    }

    this.audits.markStatus(audit.id, 'Conflict');
    return {
      commitSha: audit.commitSha,
      observedMainSha: observedHead,
      verifiedUtc,
      attemptCount: 1,
      status: 'Conflict',
      reasonCode: 'REMOTE_DIVERGED',
    };
  }
}
