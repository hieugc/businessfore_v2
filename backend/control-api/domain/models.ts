import type { Request } from 'express';
import type {
  ArchitectureProfile,
  BusinessManifest,
  ProjectSettings,
} from '../../compiler/contracts.ts';

export type Role = 'Viewer' | 'Editor' | 'Admin';

export const ROLE_RANK: Record<Role, number> = {
  Viewer: 1,
  Editor: 2,
  Admin: 3,
};

export const DEFAULT_WORKSPACE_ID = '00000000-0000-0000-0000-000000000001';

export const DEFAULT_PROFILE: ArchitectureProfile = {
  schemaVersion: '1.0',
  id: 'modular-monolith-clean-ddd-vslice',
  version: '1.0.0',
  deploymentTopology: 'ModularMonolith',
  applicationArchitecture: 'CleanArchitecture',
  domainModel: 'DDDTactical',
  codeOrganization: 'VerticalSlice',
  apiPresentation: 'MinimalApi',
  frontendPresentation: 'ReactSPA',
  persistenceProvider: 'EFCorePostgreSQL',
  integrationStyles: ['REST'],
  enabledCapabilities: ['backend', 'database', 'frontend', 'models', 'tests'],
};

export interface UserRecord {
  id: string;
  userName: string;
  normalizedUserName: string;
  passwordHash: string;
  workspaceId: string;
  role: Role;
  createdAt: string;
  isActive: boolean;
}

export interface PublicationEntry {
  generationId: string;
  commitSha: string;
  baseSha: string;
  branch: string;
  author: string;
  irDigest: string;
  planDigest: string;
  publishedAt: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  entityCount: number;
  file: string;
  manifest: BusinessManifest;
  manifestContent: string;
  manifestVersion: string;
  manifestSha256: string;
  settings: ProjectSettings;
  profileId: string;
  repositorySlug: string;
  remoteMainSha: string;
  publicationHistory: PublicationEntry[];
}

export interface ProjectRevision {
  id: string;
  workspaceId: string;
  projectId: string;
  revisionNumber: number;
  baseRevisionId: string | null;
  canonicalSnapshot: BusinessManifest;
  digest: string;
  summary: string;
  createdAt: string;
  createdBy: string;
}

export interface StoredArtifact {
  id: string;
  kind: string;
  relativePath: string;
  sha256: string;
  sizeBytes: number;
  content: Buffer;
  contentType: string;
}

export interface GenerationJobRecord {
  id: string;
  workspaceId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  status: 'Pending' | 'Running' | 'Completed' | 'Failed';
  projectId: string;
  manifestVersion: string;
  manifestSha256: string;
  attemptCount: number;
  createdAt: string;
  claimedAt: string | null;
  completedAt: string | null;
  leaseOwner?: string | null;
  leaseExpiresAt?: string | null;
  failureCode?: string | null;
  failureDetail?: string | null;
  nextRetryAt?: string | null;
  maxAttempts?: number;
  traceId?: string | null;
  pinnedProfileId?: string | null;
  pinnedSettings?: ProjectSettings | null;
  artifacts: StoredArtifact[];
}

export interface AuthContext {
  userId: string;
  userName: string;
  workspaceId: string;
  role: Role;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

export function toDisplayName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function defaultSettings(): ProjectSettings {
  return {
    databaseProvider: 'PostgreSQL',
    buildConfiguration: 'Debug',
    generateBackend: true,
    generateFrontend: true,
  };
}

export function validateSettings(input: Partial<ProjectSettings>): ProjectSettings {
  const dbRaw = String(input.databaseProvider ?? '').trim().toLowerCase();
  let databaseProvider: ProjectSettings['databaseProvider'];
  if (dbRaw === 'postgresql') databaseProvider = 'PostgreSQL';
  else if (dbRaw === 'sqlserver') databaseProvider = 'SqlServer';
  else if (dbRaw === 'sqlite') databaseProvider = 'SQLite';
  else throw new Error('DatabaseProvider must be PostgreSQL, SqlServer or SQLite.');

  const cfgRaw = String(input.buildConfiguration ?? '').trim().toLowerCase();
  let buildConfiguration: ProjectSettings['buildConfiguration'];
  if (cfgRaw === 'debug') buildConfiguration = 'Debug';
  else if (cfgRaw === 'release') buildConfiguration = 'Release';
  else throw new Error('BuildConfiguration must be Debug or Release.');

  return {
    databaseProvider,
    buildConfiguration,
    generateBackend: Boolean(input.generateBackend ?? true),
    generateFrontend: Boolean(input.generateFrontend ?? true),
  };
}

export function parseRole(input: string | undefined, defaultRole?: Role): Role | null {
  if (!input || !input.trim()) return defaultRole ?? null;
  if (/^\d+$/.test(input.trim())) return null;
  const lowered = input.trim().toLowerCase();
  if (lowered === 'viewer') return 'Viewer';
  if (lowered === 'editor') return 'Editor';
  if (lowered === 'admin') return 'Admin';
  return null;
}

export function toPublicUser(user: UserRecord) {
  return {
    id: user.id,
    userName: user.userName,
    workspaceId: user.workspaceId,
    role: user.role,
    createdAt: user.createdAt,
    isActive: user.isActive,
  };
}

export function toProjectSummary(project: ProjectRecord) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    entityCount: project.entityCount,
    file: project.file,
    settings: project.settings,
  };
}

export function toJobResponse(job: GenerationJobRecord) {
  return {
    id: job.id,
    status: job.status,
    projectId: job.projectId,
    manifestVersion: job.manifestVersion,
    manifestSha256: job.manifestSha256,
    attemptCount: job.attemptCount,
    createdAt: job.createdAt,
    claimedAt: job.claimedAt,
    completedAt: job.completedAt,
    leaseExpiresAt: job.leaseExpiresAt ?? null,
    failureCode: job.failureCode ?? null,
    failureDetail: job.failureDetail ?? null,
    traceId: job.traceId ?? null,
    artifactRefs: job.artifacts.map((a) => ({
      id: a.id,
      kind: a.kind,
      relativePath: a.relativePath,
      sha256: a.sha256,
      sizeBytes: a.sizeBytes,
    })),
  };
}
