import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { compileBusinessIr, sha256Hex } from '../../compiler/index.ts';
import type { ArchitectureProfile, BusinessManifest, FixtureFile, ProjectSettings } from '../../compiler/contracts.ts';
import { AppError, SLUG_PATTERN } from '../../shared/errors.ts';
import {
  DEFAULT_PROFILE,
  DEFAULT_WORKSPACE_ID,
  defaultSettings,
  toDisplayName,
} from '../domain/models.ts';
import type {
  GenerationJobRecord,
  ProjectRecord,
  ProjectRevision,
  PublicationEntry,
  Role,
  StoredArtifact,
  UserRecord,
} from '../domain/models.ts';
import { buildJobArtifacts } from './job-artifacts.ts';

interface SqliteUserRow {
  id: string;
  user_name: string;
  normalized_user_name: string;
  password_hash: string;
  workspace_id: string;
  role: Role;
  created_at: string;
  is_active: number;
}

interface SqliteProjectRow {
  workspace_id: string;
  id: string;
  name: string;
  description: string;
  entity_count: number;
  file: string;
  manifest_json: string;
  manifest_content: string;
  manifest_version: string;
  manifest_sha256: string;
  settings_json: string;
  profile_id: string;
  repository_slug: string;
  remote_main_sha: string;
  publication_history_json: string;
}

interface SqliteRevisionRow {
  id: string;
  workspace_id: string;
  project_id: string;
  revision_number: number;
  base_revision_id: string | null;
  canonical_snapshot_json: string;
  digest: string;
  summary: string;
  created_at: string;
  created_by: string;
}

interface SqliteJobRow {
  id: string;
  workspace_id: string;
  idempotency_key: string;
  request_fingerprint: string;
  status: GenerationJobRecord['status'];
  project_id: string;
  manifest_version: string;
  manifest_sha256: string;
  attempt_count: number;
  created_at: string;
  claimed_at: string | null;
  completed_at: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  failure_code: string | null;
  failure_detail: string | null;
  next_retry_at: string | null;
  max_attempts: number;
  trace_id: string | null;
  pinned_profile_id: string | null;
  pinned_settings_json: string | null;
}

interface SqliteArtifactRow {
  id: string;
  kind: string;
  relative_path: string;
  sha256: string;
  size_bytes: number;
  content: Uint8Array;
  content_type: string;
}

function hashBootstrapPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyBootstrapPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class SqliteWorkspaceStore {
  readonly db: DatabaseSync;
  readonly profilesById = new Map<string, ArchitectureProfile>();
  readonly fixturesByProject = new Map<string, FixtureFile>();

  constructor(dbPath: string) {
    if (dbPath === ':memory:') {
      this.db = new DatabaseSync(':memory:');
    } else {
      const safeName = path.basename(dbPath) || 'studio.db';
      const primaryPath = dbPath === '/' ? `/tmp/businessforge-data/${safeName}` : dbPath;
      let opened: DatabaseSync | null = null;
      const candidates = [primaryPath, `/tmp/businessforge-data/${safeName}`];
      for (const candidate of candidates) {
        try {
          fsSync.mkdirSync(path.dirname(candidate), { recursive: true });
          const instance = new DatabaseSync(candidate);
          instance.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
          opened = instance;
          break;
        } catch {
          // Try next writable candidate
        }
      }
      if (opened) {
        this.db = opened;
        this.initSchema();
        return;
      }
      this.db = new DatabaseSync(':memory:');
    }
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        user_name TEXT NOT NULL,
        normalized_user_name TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS projects (
        workspace_id TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        entity_count INTEGER NOT NULL,
        file TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        manifest_content TEXT NOT NULL,
        manifest_version TEXT NOT NULL,
        manifest_sha256 TEXT NOT NULL,
        settings_json TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        repository_slug TEXT NOT NULL,
        remote_main_sha TEXT NOT NULL,
        publication_history_json TEXT NOT NULL,
        PRIMARY KEY (workspace_id, id)
      );

      CREATE TABLE IF NOT EXISTS revisions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        revision_number INTEGER NOT NULL,
        base_revision_id TEXT,
        canonical_snapshot_json TEXT NOT NULL,
        digest TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by TEXT NOT NULL,
        UNIQUE (workspace_id, project_id, revision_number)
      );

      CREATE INDEX IF NOT EXISTS ix_revisions_ws_proj
        ON revisions (workspace_id, project_id, revision_number);

      CREATE TABLE IF NOT EXISTS generation_jobs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        request_fingerprint TEXT NOT NULL,
        status TEXT NOT NULL,
        project_id TEXT NOT NULL,
        manifest_version TEXT NOT NULL,
        manifest_sha256 TEXT NOT NULL,
        attempt_count INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        claimed_at TEXT,
        completed_at TEXT,
        lease_owner TEXT,
        lease_expires_at TEXT,
        failure_code TEXT,
        failure_detail TEXT,
        next_retry_at TEXT,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        trace_id TEXT,
        UNIQUE (workspace_id, idempotency_key)
      );

      CREATE INDEX IF NOT EXISTS ix_jobs_ws_proj
        ON generation_jobs (workspace_id, project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS job_artifacts (
        job_id TEXT NOT NULL,
        id TEXT NOT NULL,
        kind TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        content BLOB NOT NULL,
        content_type TEXT NOT NULL,
        PRIMARY KEY (job_id, id),
        FOREIGN KEY (job_id) REFERENCES generation_jobs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS github_installations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        installation_id TEXT NOT NULL,
        account_login TEXT NOT NULL,
        allowed_repositories_json TEXT NOT NULL,
        secret_ref TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, installation_id)
      );

      CREATE TABLE IF NOT EXISTS project_repo_bindings (
        workspace_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        installation_id TEXT NOT NULL,
        repository_id TEXT NOT NULL,
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        repository_slug TEXT NOT NULL,
        branch TEXT NOT NULL DEFAULT 'main',
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, project_id),
        UNIQUE (workspace_id, repository_id)
      );

      CREATE TABLE IF NOT EXISTS repo_generation_leases (
        workspace_id TEXT NOT NULL,
        repository_id TEXT NOT NULL,
        branch TEXT NOT NULL,
        holder_job_id TEXT NOT NULL,
        fence_token INTEGER NOT NULL,
        base_sha TEXT,
        expires_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, repository_id, branch)
      );

      CREATE TABLE IF NOT EXISTS generation_audits (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        job_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        generation_id TEXT NOT NULL,
        base_sha TEXT NOT NULL,
        commit_sha TEXT,
        diff_hash TEXT NOT NULL,
        gate_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (workspace_id, idempotency_key)
      );
    `);

    const cols = (this.db.prepare('PRAGMA table_info(generation_jobs)').all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    const colSet = new Set(cols);
    const additiveColumns: Array<[string, string]> = [
      ['lease_owner', 'TEXT'],
      ['lease_expires_at', 'TEXT'],
      ['failure_code', 'TEXT'],
      ['failure_detail', 'TEXT'],
      ['next_retry_at', 'TEXT'],
      ['max_attempts', 'INTEGER NOT NULL DEFAULT 3'],
      ['trace_id', 'TEXT'],
      ['pinned_profile_id', 'TEXT'],
      ['pinned_settings_json', 'TEXT'],
    ];
    for (const [colName, colType] of additiveColumns) {
      if (!colSet.has(colName)) {
        this.db.exec(`ALTER TABLE generation_jobs ADD COLUMN ${colName} ${colType};`);
      }
    }
    this.db.exec(
      'CREATE INDEX IF NOT EXISTS ix_jobs_status_lease ON generation_jobs (status, lease_expires_at);'
    );
  }

  close(): void {
    this.db.close();
  }

  withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private mapUserRow(row: SqliteUserRow): UserRecord {
    return {
      id: row.id,
      userName: row.user_name,
      normalizedUserName: row.normalized_user_name,
      passwordHash: row.password_hash,
      workspaceId: row.workspace_id,
      role: row.role,
      createdAt: row.created_at,
      isActive: row.is_active === 1,
    };
  }

  private mapProjectRow(row: SqliteProjectRow): ProjectRecord {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      entityCount: row.entity_count,
      file: row.file,
      manifest: JSON.parse(row.manifest_json) as BusinessManifest,
      manifestContent: row.manifest_content,
      manifestVersion: row.manifest_version,
      manifestSha256: row.manifest_sha256,
      settings: JSON.parse(row.settings_json) as ProjectSettings,
      profileId: row.profile_id,
      repositorySlug: row.repository_slug,
      remoteMainSha: row.remote_main_sha,
      publicationHistory: JSON.parse(row.publication_history_json) as PublicationEntry[],
    };
  }

  private mapRevisionRow(row: SqliteRevisionRow): ProjectRevision {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      revisionNumber: row.revision_number,
      baseRevisionId: row.base_revision_id,
      canonicalSnapshot: JSON.parse(row.canonical_snapshot_json) as BusinessManifest,
      digest: row.digest,
      summary: row.summary,
      createdAt: row.created_at,
      createdBy: row.created_by,
    };
  }

  getUserById(userId: string): UserRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as unknown as SqliteUserRow | undefined;
    return row ? this.mapUserRow(row) : undefined;
  }

  getUserByNormalizedName(normalizedName: string): UserRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM users WHERE normalized_user_name = ?')
      .get(normalizedName) as unknown as SqliteUserRow | undefined;
    return row ? this.mapUserRow(row) : undefined;
  }

  listUsersByWorkspace(workspaceId: string): UserRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM users WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspaceId) as unknown as SqliteUserRow[];
    return rows.map((r) => this.mapUserRow(r));
  }

  insertUser(user: UserRecord): void {
    this.db
      .prepare(
        `INSERT INTO users (id, user_name, normalized_user_name, password_hash, workspace_id, role, created_at, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        user.userName,
        user.normalizedUserName,
        user.passwordHash,
        user.workspaceId,
        user.role,
        user.createdAt,
        user.isActive ? 1 : 0
      );
  }

  updateUserRole(userId: string, workspaceId: string, role: Role): UserRecord | undefined {
    const res = this.db
      .prepare('UPDATE users SET role = ? WHERE id = ? AND workspace_id = ?')
      .run(role, userId, workspaceId);
    if (res.changes === 0) return undefined;
    return this.getUserById(userId);
  }

  deleteUser(userId: string, workspaceId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM users WHERE id = ? AND workspace_id = ?')
      .run(userId, workspaceId);
    return Number(res.changes) > 0;
  }

  listProjects(workspaceId: string): ProjectRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM projects WHERE workspace_id = ?')
      .all(workspaceId) as unknown as SqliteProjectRow[];
    return rows
      .map((r) => this.mapProjectRow(r))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  getProject(workspaceId: string, projectId: string): ProjectRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM projects WHERE workspace_id = ? AND id = ?')
      .get(workspaceId, projectId) as unknown as SqliteProjectRow | undefined;
    return row ? this.mapProjectRow(row) : undefined;
  }

  insertProject(workspaceId: string, project: ProjectRecord): void {
    this.db
      .prepare(
        `INSERT INTO projects (
          workspace_id, id, name, description, entity_count, file, manifest_json, manifest_content,
          manifest_version, manifest_sha256, settings_json, profile_id, repository_slug, remote_main_sha, publication_history_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        workspaceId,
        project.id,
        project.name,
        project.description,
        project.entityCount,
        project.file,
        JSON.stringify(project.manifest),
        project.manifestContent,
        project.manifestVersion,
        project.manifestSha256,
        JSON.stringify(project.settings),
        project.profileId,
        project.repositorySlug,
        project.remoteMainSha,
        JSON.stringify(project.publicationHistory)
      );
  }

  updateProject(workspaceId: string, project: ProjectRecord): void {
    this.db
      .prepare(
        `UPDATE projects SET
          name = ?, description = ?, entity_count = ?, file = ?, manifest_json = ?, manifest_content = ?,
          manifest_version = ?, manifest_sha256 = ?, settings_json = ?, profile_id = ?, repository_slug = ?,
          remote_main_sha = ?, publication_history_json = ?
         WHERE workspace_id = ? AND id = ?`
      )
      .run(
        project.name,
        project.description,
        project.entityCount,
        project.file,
        JSON.stringify(project.manifest),
        project.manifestContent,
        project.manifestVersion,
        project.manifestSha256,
        JSON.stringify(project.settings),
        project.profileId,
        project.repositorySlug,
        project.remoteMainSha,
        JSON.stringify(project.publicationHistory),
        workspaceId,
        project.id
      );
  }

  listRevisions(workspaceId: string, projectId: string): ProjectRevision[] {
    const rows = this.db
      .prepare('SELECT * FROM revisions WHERE workspace_id = ? AND project_id = ? ORDER BY revision_number ASC')
      .all(workspaceId, projectId) as unknown as SqliteRevisionRow[];
    return rows.map((r) => this.mapRevisionRow(r));
  }

  insertRevision(rev: ProjectRevision): void {
    this.db
      .prepare(
        `INSERT INTO revisions (
          id, workspace_id, project_id, revision_number, base_revision_id,
          canonical_snapshot_json, digest, summary, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rev.id,
        rev.workspaceId,
        rev.projectId,
        rev.revisionNumber,
        rev.baseRevisionId,
        JSON.stringify(rev.canonicalSnapshot),
        rev.digest,
        rev.summary,
        rev.createdAt,
        rev.createdBy
      );
  }

  private loadArtifactsForJob(jobId: string): StoredArtifact[] {
    const rows = this.db
      .prepare('SELECT * FROM job_artifacts WHERE job_id = ?')
      .all(jobId) as unknown as SqliteArtifactRow[];
    return rows.map((a) => ({
      id: a.id,
      kind: a.kind,
      relativePath: a.relative_path,
      sha256: a.sha256,
      sizeBytes: a.size_bytes,
      content: Buffer.from(a.content),
      contentType: a.content_type,
    }));
  }

  private mapJobRow(row: SqliteJobRow, includeArtifacts = true): GenerationJobRecord {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      idempotencyKey: row.idempotency_key,
      requestFingerprint: row.request_fingerprint,
      status: row.status,
      projectId: row.project_id,
      manifestVersion: row.manifest_version,
      manifestSha256: row.manifest_sha256,
      attemptCount: row.attempt_count,
      createdAt: row.created_at,
      claimedAt: row.claimed_at,
      completedAt: row.completed_at,
      leaseOwner: row.lease_owner ?? null,
      leaseExpiresAt: row.lease_expires_at ?? null,
      failureCode: row.failure_code ?? null,
      failureDetail: row.failure_detail ?? null,
      nextRetryAt: row.next_retry_at ?? null,
      maxAttempts: row.max_attempts ?? 3,
      traceId: row.trace_id ?? null,
      pinnedProfileId: row.pinned_profile_id ?? null,
      pinnedSettings: row.pinned_settings_json ? (JSON.parse(row.pinned_settings_json) as ProjectSettings) : null,
      artifacts: includeArtifacts ? this.loadArtifactsForJob(row.id) : [],
    };
  }

  listJobsByProject(workspaceId: string, projectId: string): GenerationJobRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM generation_jobs WHERE workspace_id = ? AND project_id = ? ORDER BY created_at DESC')
      .all(workspaceId, projectId) as unknown as SqliteJobRow[];
    return rows.map((r) => this.mapJobRow(r, true));
  }

  getJobById(jobId: string, workspaceId: string): GenerationJobRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM generation_jobs WHERE lower(id) = lower(?) AND workspace_id = ?')
      .get(jobId, workspaceId) as unknown as SqliteJobRow | undefined;
    return row ? this.mapJobRow(row, true) : undefined;
  }

  getJobByIdempotencyKey(workspaceId: string, idempotencyKey: string): GenerationJobRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM generation_jobs WHERE workspace_id = ? AND idempotency_key = ?')
      .get(workspaceId, idempotencyKey) as unknown as SqliteJobRow | undefined;
    return row ? this.mapJobRow(row, true) : undefined;
  }

  insertJob(job: GenerationJobRecord): void {
    this.withTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO generation_jobs (
            id, workspace_id, idempotency_key, request_fingerprint, status,
            project_id, manifest_version, manifest_sha256, attempt_count, created_at, claimed_at, completed_at,
            lease_owner, lease_expires_at, failure_code, failure_detail, next_retry_at, max_attempts, trace_id,
            pinned_profile_id, pinned_settings_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          job.id,
          job.workspaceId,
          job.idempotencyKey,
          job.requestFingerprint,
          job.status,
          job.projectId,
          job.manifestVersion,
          job.manifestSha256,
          job.attemptCount,
          job.createdAt,
          job.claimedAt,
          job.completedAt,
          job.leaseOwner ?? null,
          job.leaseExpiresAt ?? null,
          job.failureCode ?? null,
          job.failureDetail ?? null,
          job.nextRetryAt ?? null,
          job.maxAttempts ?? 3,
          job.traceId ?? null,
          job.pinnedProfileId ?? null,
          job.pinnedSettings ? JSON.stringify(job.pinnedSettings) : null
        );

      const artStmt = this.db.prepare(
        `INSERT INTO job_artifacts (job_id, id, kind, relative_path, sha256, size_bytes, content, content_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const art of job.artifacts) {
        artStmt.run(job.id, art.id, art.kind, art.relativePath, art.sha256, art.sizeBytes, art.content, art.contentType);
      }
    });
  }

  claimNextGenerationJob(
    workerId: string,
    leaseDurationMs = 30_000,
    now = new Date()
  ): { claimed: GenerationJobRecord | null; exhaustedJobIds: string[] } {
    return this.withTransaction(() => {
      const nowIso = now.toISOString();
      const leaseUntilIso = new Date(now.getTime() + leaseDurationMs).toISOString();
      const exhaustedJobIds: string[] = [];

      const candidates = this.db
        .prepare(
          `SELECT * FROM generation_jobs
           WHERE (status = 'Pending' AND (next_retry_at IS NULL OR next_retry_at <= ?))
              OR (status = 'Running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)
           ORDER BY created_at ASC`
        )
        .all(nowIso, nowIso) as unknown as SqliteJobRow[];

      for (const row of candidates) {
        if (row.attempt_count >= (row.max_attempts ?? 3)) {
          this.db
            .prepare(
              `UPDATE generation_jobs
               SET status = 'Failed', completed_at = ?, lease_owner = NULL, lease_expires_at = NULL,
                   failure_code = 'RETRY_EXHAUSTED',
                   failure_detail = 'Generation job exhausted maximum allowed attempts.'
               WHERE id = ? AND attempt_count = ?`
            )
            .run(nowIso, row.id, row.attempt_count);
          exhaustedJobIds.push(row.id);
          continue;
        }

        const nextAttempt = row.attempt_count + 1;
        const traceId = row.trace_id || crypto.randomBytes(16).toString('hex');
        const upd = this.db
          .prepare(
            `UPDATE generation_jobs
             SET status = 'Running',
                 attempt_count = ?,
                 claimed_at = ?,
                 lease_owner = ?,
                 lease_expires_at = ?,
                 next_retry_at = NULL,
                 trace_id = ?
             WHERE id = ? AND status = ? AND attempt_count = ?`
          )
          .run(nextAttempt, nowIso, workerId, leaseUntilIso, traceId, row.id, row.status, row.attempt_count);

        if (Number(upd.changes) === 1) {
          const updatedRow = this.db
            .prepare('SELECT * FROM generation_jobs WHERE id = ?')
            .get(row.id) as unknown as SqliteJobRow;
          return { claimed: this.mapJobRow(updatedRow, false), exhaustedJobIds };
        }
      }

      return { claimed: null, exhaustedJobIds };
    });
  }

  renewGenerationJobLease(
    jobId: string,
    workerId: string,
    expectedAttempt: number,
    leaseDurationMs = 30_000,
    now = new Date()
  ): boolean {
    const leaseUntilIso = new Date(now.getTime() + leaseDurationMs).toISOString();
    const res = this.db
      .prepare(
        `UPDATE generation_jobs
         SET lease_expires_at = ?
         WHERE id = ? AND status = 'Running' AND lease_owner = ? AND attempt_count = ?`
      )
      .run(leaseUntilIso, jobId, workerId, expectedAttempt);
    return Number(res.changes) === 1;
  }

  completeGenerationJob(
    jobId: string,
    workerId: string,
    expectedAttempt: number,
    artifacts: StoredArtifact[],
    now = new Date()
  ): GenerationJobRecord {
    if (!artifacts || artifacts.length === 0) {
      throw new AppError(422, 'Cannot complete generation job without non-empty output artifacts.');
    }
    const nowIso = now.toISOString();
    return this.withTransaction(() => {
      const upd = this.db
        .prepare(
          `UPDATE generation_jobs
           SET status = 'Completed',
               completed_at = ?,
               lease_owner = NULL,
               lease_expires_at = NULL,
               failure_code = NULL,
               failure_detail = NULL
           WHERE id = ? AND status = 'Running' AND lease_owner = ? AND attempt_count = ?`
        )
        .run(nowIso, jobId, workerId, expectedAttempt);

      if (Number(upd.changes) !== 1) {
        throw new AppError(409, 'Job lease ownership or attempt fence is no longer valid.');
      }

      this.db.prepare('DELETE FROM job_artifacts WHERE job_id = ?').run(jobId);
      const artStmt = this.db.prepare(
        `INSERT INTO job_artifacts (job_id, id, kind, relative_path, sha256, size_bytes, content, content_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const art of artifacts) {
        artStmt.run(jobId, art.id, art.kind, art.relativePath, art.sha256, art.sizeBytes, art.content, art.contentType);
      }

      const row = this.db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(jobId) as unknown as SqliteJobRow;
      return this.mapJobRow(row, true);
    });
  }

  failGenerationJob(
    jobId: string,
    workerId: string,
    expectedAttempt: number,
    failureCode: string,
    fixedSafeDetail: string,
    retryDelayMs = 0,
    now = new Date()
  ): GenerationJobRecord {
    const nowIso = now.toISOString();
    const safeCode = (failureCode || 'GenerationError').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 80) || 'GenerationError';
    return this.withTransaction(() => {
      const row = this.db
        .prepare(
          `SELECT * FROM generation_jobs
           WHERE id = ? AND status = 'Running' AND lease_owner = ? AND attempt_count = ?`
        )
        .get(jobId, workerId, expectedAttempt) as unknown as SqliteJobRow | undefined;

      if (!row) {
        throw new AppError(409, 'Job lease ownership or attempt fence is no longer valid.');
      }

      const retryable = row.attempt_count < (row.max_attempts ?? 3);
      if (retryable) {
        const nextRetryIso = new Date(now.getTime() + Math.max(0, retryDelayMs)).toISOString();
        this.db
          .prepare(
            `UPDATE generation_jobs
             SET status = 'Pending',
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 next_retry_at = ?,
                 failure_code = ?,
                 failure_detail = ?
             WHERE id = ? AND attempt_count = ? AND lease_owner = ?`
          )
          .run(nextRetryIso, safeCode, fixedSafeDetail, jobId, expectedAttempt, workerId);
      } else {
        this.db
          .prepare(
            `UPDATE generation_jobs
             SET status = 'Failed',
                 completed_at = ?,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 next_retry_at = NULL,
                 failure_code = ?,
                 failure_detail = ?
             WHERE id = ? AND attempt_count = ? AND lease_owner = ?`
          )
          .run(nowIso, safeCode, fixedSafeDetail, jobId, expectedAttempt, workerId);
      }

      const updated = this.db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(jobId) as unknown as SqliteJobRow;
      return this.mapJobRow(updated, false);
    });
  }

  async seedBootstrapData(repoRoot: string): Promise<void> {
    this.profilesById.set(DEFAULT_PROFILE.id, DEFAULT_PROFILE);

    const profilesDir = path.join(repoRoot, 'business', 'architecture', 'profiles');
    if (fsSync.existsSync(profilesDir)) {
      for (const file of (await fs.readdir(profilesDir)).filter((f) => f.endsWith('.json'))) {
        try {
          const parsed = JSON.parse(await fs.readFile(path.join(profilesDir, file), 'utf8')) as ArchitectureProfile;
          if (parsed.id) this.profilesById.set(parsed.id, parsed);
        } catch {
          // Skip invalid profile
        }
      }
    }

    const fixturesDir = path.join(repoRoot, 'business', 'fixtures');
    if (fsSync.existsSync(fixturesDir)) {
      for (const file of (await fs.readdir(fixturesDir)).filter((f) => f.endsWith('.json'))) {
        try {
          const parsed = JSON.parse(await fs.readFile(path.join(fixturesDir, file), 'utf8')) as FixtureFile;
          if (parsed.project) this.fixturesByProject.set(parsed.project, parsed);
        } catch {
          // Skip invalid fixture
        }
      }
    }

    const adminUsername = (process.env.BOOTSTRAP_ADMIN_USERNAME || 'admin').trim();
    const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'ChangeMe123!';
    const normalized = adminUsername.toUpperCase();

    const existingAdmin = this.getUserByNormalizedName(normalized);
    if (!existingAdmin) {
      this.insertUser({
        id: crypto.randomUUID(),
        userName: adminUsername,
        normalizedUserName: normalized,
        passwordHash: hashBootstrapPassword(adminPassword),
        workspaceId: DEFAULT_WORKSPACE_ID,
        role: 'Admin',
        createdAt: new Date().toISOString(),
        isActive: true,
      });
    } else if (process.env.BOOTSTRAP_ADMIN_PASSWORD && !verifyBootstrapPassword(adminPassword, existingAdmin.passwordHash)) {
      this.db
        .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .run(hashBootstrapPassword(adminPassword), existingAdmin.id);
    }

    const manifestsDir = path.join(repoRoot, 'business', 'projects');
    if (fsSync.existsSync(manifestsDir)) {
      const entries = (await fs.readdir(manifestsDir)).filter((f) => f.endsWith('.json')).sort();
      for (const file of entries) {
        const slug = path.basename(file, '.json');
        if (!SLUG_PATTERN.test(slug)) continue;
        if (this.getProject(DEFAULT_WORKSPACE_ID, slug)) continue;

        try {
          const raw = await fs.readFile(path.join(manifestsDir, file), 'utf8');
          const parsed = JSON.parse(raw) as BusinessManifest;
          if (parsed.project && parsed.project !== slug) continue;
          const record: ProjectRecord = {
            id: slug,
            name: parsed.name?.trim() || toDisplayName(slug),
            description: parsed.description?.trim() || '',
            entityCount: Array.isArray(parsed.entities) ? parsed.entities.length : 0,
            file,
            manifest: {
              schemaVersion: parsed.schemaVersion || '1.0',
              project: slug,
              name: parsed.name?.trim() || toDisplayName(slug),
              description: parsed.description?.trim() || '',
              types: parsed.types ?? [],
              entities: parsed.entities ?? [],
              relationships: parsed.relationships ?? [],
              features: parsed.features ?? [],
              workflows: parsed.workflows ?? [],
              flows: parsed.flows ?? [],
              roles: parsed.roles ?? [],
              grants: parsed.grants ?? [],
              rules: parsed.rules ?? [],
            },
            manifestContent: raw,
            manifestVersion: parsed.schemaVersion || '1.0',
            manifestSha256: sha256Hex(raw),
            settings: defaultSettings(),
            profileId: DEFAULT_PROFILE.id,
            repositorySlug: `hieugc/${slug}-generated`,
            remoteMainSha: sha256Hex(`init:${slug}`).slice(0, 12),
            publicationHistory: [],
          };
          const ir = compileBusinessIr(record.manifest);
          this.withTransaction(() => {
            this.insertProject(DEFAULT_WORKSPACE_ID, record);
            this.insertRevision({
              id: crypto.randomUUID(),
              workspaceId: DEFAULT_WORKSPACE_ID,
              projectId: slug,
              revisionNumber: 1,
              baseRevisionId: null,
              canonicalSnapshot: structuredClone(record.manifest),
              digest: ir.irDigest,
              summary: 'Initial manifest import',
              createdAt: new Date().toISOString(),
              createdBy: adminUsername,
            });
          });
        } catch {
          // Ignore malformed manifest files on startup
        }
      }
    }

    const crmProject = this.getProject(DEFAULT_WORKSPACE_ID, 'crm');
    const seedJobId = '11111111-1111-1111-1111-111111111111';
    if (crmProject && !this.getJobById(seedJobId, DEFAULT_WORKSPACE_ID)) {
      const profile = this.profilesById.get(crmProject.profileId) ?? DEFAULT_PROFILE;
      const fixtures = this.fixturesByProject.get(crmProject.id) ?? null;
      const now = new Date().toISOString();
      this.insertJob({
        id: seedJobId,
        workspaceId: DEFAULT_WORKSPACE_ID,
        idempotencyKey: 'seed-crm-initial',
        requestFingerprint: sha256Hex(`${crmProject.id}\n${crmProject.manifestVersion}\n${crmProject.manifestSha256}`),
        status: 'Completed',
        projectId: crmProject.id,
        manifestVersion: crmProject.manifestVersion,
        manifestSha256: crmProject.manifestSha256,
        attemptCount: 1,
        createdAt: now,
        claimedAt: now,
        completedAt: now,
        artifacts: buildJobArtifacts(crmProject, profile, fixtures, true),
      });
    }
  }
}
