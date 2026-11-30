import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  analyzeExecutionGraph,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  diffManifests,
  emitCodeBundle,
  runTestSuite,
  sha256Hex,
  simulateRule,
  simulateWorkflow,
  validateManifest,
} from './compiler.ts';
import type {
  ArchitectureProfile,
  BusinessManifest,
  FixtureFile,
  ProjectSettings,
} from './compiler.ts';

type Role = 'Viewer' | 'Editor' | 'Admin';

const ROLE_RANK: Record<Role, number> = {
  Viewer: 1,
  Editor: 2,
  Admin: 3,
};

interface UserRecord {
  id: string;
  userName: string;
  normalizedUserName: string;
  passwordHash: string;
  workspaceId: string;
  role: Role;
  createdAt: string;
  isActive: boolean;
}

interface ProjectRecord {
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
  publicationHistory: Array<{
    generationId: string;
    commitSha: string;
    baseSha: string;
    branch: string;
    author: string;
    irDigest: string;
    planDigest: string;
    publishedAt: string;
  }>;
}

interface ProjectRevision {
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

interface StoredArtifact {
  id: string;
  kind: string;
  relativePath: string;
  sha256: string;
  sizeBytes: number;
  content: Buffer;
  contentType: string;
}

interface GenerationJobRecord {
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
  artifacts: StoredArtifact[];
}

interface AuthContext {
  userId: string;
  userName: string;
  workspaceId: string;
  role: Role;
}

interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_-]+$/;
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const defaultRoot = import.meta.dirname || process.cwd();
const configuredRoot = process.env.BUSINESSFORGE_ROOT?.trim();
const repoRoot =
  configuredRoot && fsSync.existsSync(path.join(configuredRoot, 'studio'))
    ? path.resolve(configuredRoot)
    : path.resolve(defaultRoot);
const jwtSecret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_LIFETIME_SECONDS = 3600;
const DEFAULT_WORKSPACE_ID = '00000000-0000-0000-0000-000000000001';

const DEFAULT_PROFILE: ArchitectureProfile = {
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

// In-memory state (seeded from workspace manifests, fixtures, and architecture profiles)
const usersById = new Map<string, UserRecord>();
const userIdByNormalizedName = new Map<string, string>();
const projectsByWorkspace = new Map<string, Map<string, ProjectRecord>>();
const revisionsByWorkspaceProject = new Map<string, ProjectRevision[]>();
const jobsById = new Map<string, GenerationJobRecord>();
const jobIdByWorkspaceIdempotency = new Map<string, string>();
const profilesById = new Map<string, ArchitectureProfile>();
const fixturesByProject = new Map<string, FixtureFile>();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(data: Buffer | string): string {
  return Buffer.from(data)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLength), 'base64');
}

function signJwt(user: UserRecord): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      unique_name: user.userName,
      workspace_id: user.workspaceId,
      role: user.role,
      iss: 'businessforge',
      aud: 'businessforge',
      iat: now,
      exp: now + TOKEN_LIFETIME_SECONDS,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', jwtSecret).update(signingInput).digest()
  );
  return `${signingInput}.${signature}`;
}

function verifyJwt(token: string): AuthContext | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest()
  );
  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload).toString('utf8')) as {
      sub?: string;
      workspace_id?: string;
      role?: string;
      iss?: string;
      aud?: string;
      exp?: number;
    };
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.iss !== 'businessforge' ||
      parsed.aud !== 'businessforge' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now ||
      !parsed.sub ||
      !parsed.workspace_id ||
      !parsed.role ||
      !(parsed.role in ROLE_RANK)
    ) {
      return null;
    }

    const user = usersById.get(parsed.sub);
    if (
      !user ||
      !user.isActive ||
      user.workspaceId !== parsed.workspace_id ||
      user.role !== parsed.role
    ) {
      return null;
    }

    return {
      userId: user.id,
      userName: user.userName,
      workspaceId: user.workspaceId,
      role: user.role,
    };
  } catch {
    return null;
  }
}

function toDisplayName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function defaultSettings(): ProjectSettings {
  return {
    databaseProvider: 'PostgreSQL',
    buildConfiguration: 'Debug',
    generateBackend: true,
    generateFrontend: true,
  };
}

function validateSettings(input: Partial<ProjectSettings>): ProjectSettings {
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

function contentTypeFor(relativePath: string): string {
  const ext = path.extname(relativePath).toLowerCase();
  switch (ext) {
    case '.json':
      return 'application/json';
    case '.cs':
    case '.ts':
    case '.tsx':
    case '.sql':
      return 'text/plain; charset=utf-8';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

function toPublicUser(user: UserRecord) {
  return {
    id: user.id,
    userName: user.userName,
    workspaceId: user.workspaceId,
    role: user.role,
    createdAt: user.createdAt,
    isActive: user.isActive,
  };
}

function toProjectSummary(project: ProjectRecord) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    entityCount: project.entityCount,
    file: project.file,
    settings: project.settings,
  };
}

function toJobResponse(job: GenerationJobRecord) {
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
    artifactRefs: job.artifacts.map((a) => ({
      id: a.id,
      kind: a.kind,
      relativePath: a.relativePath,
      sha256: a.sha256,
      sizeBytes: a.sizeBytes,
    })),
  };
}

function parseRole(input: string | undefined, defaultRole?: Role): Role | null {
  if (!input || !input.trim()) return defaultRole ?? null;
  if (/^\d+$/.test(input.trim())) return null;
  const lowered = input.trim().toLowerCase();
  if (lowered === 'viewer') return 'Viewer';
  if (lowered === 'editor') return 'Editor';
  if (lowered === 'admin') return 'Admin';
  return null;
}

function buildJobArtifacts(project: ProjectRecord, fixedIds = false): StoredArtifact[] {
  const profile = profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
  const fixtures = fixturesByProject.get(project.id) ?? null;
  const bundle = emitCodeBundle(project.manifest, project.settings, profile, fixtures);

  const items: Array<{ idSeed: string; kind: string; relativePath: string; text: string }> = [
    { idSeed: '22222222-2222-2222-2222-222222222221', kind: 'manifest', relativePath: 'manifest.json', text: project.manifestContent },
    { idSeed: '22222222-2222-2222-2222-222222222222', kind: 'typescript-models', relativePath: `frontend/src/generated/${project.id}.generated.ts`, text: bundle.artifacts.typescriptModels },
    { idSeed: '22222222-2222-2222-2222-222222222223', kind: 'business-ir', relativePath: 'reports/business-ir.json', text: JSON.stringify(bundle.ir, null, 2) },
    { idSeed: '22222222-2222-2222-2222-222222222224', kind: 'generation-plan', relativePath: 'reports/generation-plan.json', text: bundle.artifacts.generationPlanJson },
    { idSeed: '22222222-2222-2222-2222-222222222225', kind: 'conformance-report', relativePath: 'reports/conformance-report.json', text: bundle.artifacts.conformanceReportJson },
    { idSeed: '22222222-2222-2222-2222-222222222226', kind: 'database-ddl', relativePath: `database/${project.id}.schema.sql`, text: bundle.artifacts.sqlDdl },
    { idSeed: '22222222-2222-2222-2222-222222222227', kind: 'seed-fixtures', relativePath: `database/${project.id}.seed.sql`, text: bundle.artifacts.seedSql },
    { idSeed: '22222222-2222-2222-2222-222222222228', kind: 'csharp-models', relativePath: `backend/src/App.Domain/${project.id}.g.cs`, text: bundle.artifacts.csharpModels },
    { idSeed: '22222222-2222-2222-2222-222222222229', kind: 'ef-dbcontext', relativePath: `backend/src/App.Infrastructure/${project.id}DbContext.g.cs`, text: bundle.artifacts.csharpDbContext },
    { idSeed: '22222222-2222-2222-2222-22222222222a', kind: 'csharp-endpoints', relativePath: `backend/src/App.Web/${project.id}Endpoints.g.cs`, text: bundle.artifacts.csharpEndpoints },
    { idSeed: '22222222-2222-2222-2222-22222222222e', kind: 'csharp-scaffolding', relativePath: `backend/${project.id}.slnx`, text: bundle.artifacts.csharpScaffolding },
    { idSeed: '22222222-2222-2222-2222-22222222222f', kind: 'csharp-extensions', relativePath: `backend/src/App.Application/${project.id}CustomExtensions.cs`, text: bundle.artifacts.csharpCustomExtensions },
    { idSeed: '22222222-2222-2222-2222-22222222222b', kind: 'openapi-spec', relativePath: 'contracts/openapi.json', text: bundle.artifacts.openApiJson },
    { idSeed: '22222222-2222-2222-2222-222222222230', kind: 'typescript-client', relativePath: `frontend/src/generated/${project.id}.client.ts`, text: bundle.artifacts.typescriptClient },
    { idSeed: '22222222-2222-2222-2222-22222222222c', kind: 'refine-resources', relativePath: `frontend/src/generated/${project.id}.resources.ts`, text: bundle.artifacts.refineResources },
    { idSeed: '22222222-2222-2222-2222-222222222231', kind: 'react-pages', relativePath: `frontend/src/generated/${project.id}.pages.tsx`, text: bundle.artifacts.reactPages },
    { idSeed: '22222222-2222-2222-2222-22222222222d', kind: 'nunit-tests', relativePath: `backend/tests/${project.id}AcceptanceTests.g.cs`, text: bundle.artifacts.nunitTests },
    { idSeed: '22222222-2222-2222-2222-222222222232', kind: 'playwright-tests', relativePath: `frontend/tests/${project.id}.e2e.spec.ts`, text: bundle.artifacts.playwrightTests },
    { idSeed: '22222222-2222-2222-2222-222222222233', kind: 'integration-tests', relativePath: `backend/tests/${project.id}IntegrationTests.g.cs`, text: bundle.artifacts.integrationTests },
  ];

  return items.map((item) => {
    const buf = Buffer.from(item.text, 'utf8');
    return {
      id: fixedIds ? item.idSeed : crypto.randomUUID(),
      kind: item.kind,
      relativePath: item.relativePath,
      sha256: sha256Hex(buf),
      sizeBytes: buf.length,
      content: buf,
      contentType: contentTypeFor(item.relativePath),
    };
  });
}

async function seedBootstrapData(): Promise<void> {
  profilesById.set(DEFAULT_PROFILE.id, DEFAULT_PROFILE);

  const profilesDir = path.join(repoRoot, 'business', 'architecture', 'profiles');
  if (fsSync.existsSync(profilesDir)) {
    for (const file of (await fs.readdir(profilesDir)).filter((f) => f.endsWith('.json'))) {
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(profilesDir, file), 'utf8')) as ArchitectureProfile;
        if (parsed.id) profilesById.set(parsed.id, parsed);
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
        if (parsed.project) fixturesByProject.set(parsed.project, parsed);
      } catch {
        // Skip invalid fixture
      }
    }
  }

  const adminUsername = (process.env.BOOTSTRAP_ADMIN_USERNAME || 'admin').trim();
  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'ChangeMe123!';
  const normalized = adminUsername.toUpperCase();

  if (!userIdByNormalizedName.has(normalized)) {
    const adminUser: UserRecord = {
      id: crypto.randomUUID(),
      userName: adminUsername,
      normalizedUserName: normalized,
      passwordHash: hashPassword(adminPassword),
      workspaceId: DEFAULT_WORKSPACE_ID,
      role: 'Admin',
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    usersById.set(adminUser.id, adminUser);
    userIdByNormalizedName.set(normalized, adminUser.id);
  }

  const workspaceProjects = new Map<string, ProjectRecord>();
  projectsByWorkspace.set(DEFAULT_WORKSPACE_ID, workspaceProjects);

  const manifestsDir = path.join(repoRoot, 'business', 'projects');
  if (fsSync.existsSync(manifestsDir)) {
    const entries = (await fs.readdir(manifestsDir)).filter((f) => f.endsWith('.json')).sort();
    for (const file of entries) {
      const slug = path.basename(file, '.json');
      if (!SLUG_PATTERN.test(slug)) continue;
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
        workspaceProjects.set(slug, record);

        const ir = compileBusinessIr(record.manifest);
        revisionsByWorkspaceProject.set(`${DEFAULT_WORKSPACE_ID}:${slug}`, [
          {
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
          },
        ]);
      } catch {
        // Ignore malformed manifest files on startup
      }
    }
  }

  const crmProject = workspaceProjects.get('crm');
  if (crmProject) {
    const jobId = '11111111-1111-1111-1111-111111111111';
    const now = new Date().toISOString();
    const job: GenerationJobRecord = {
      id: jobId,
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
      artifacts: buildJobArtifacts(crmProject, true),
    };
    jobsById.set(job.id, job);
    jobIdByWorkspaceIdempotency.set(`${DEFAULT_WORKSPACE_ID}:${job.idempotencyKey}`, job.id);
  }
}

function requireAuth(minRole?: Role) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const ctx = verifyJwt(token);
    if (!ctx) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    if (minRole && ROLE_RANK[ctx.role] < ROLE_RANK[minRole]) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    req.auth = ctx;
    next();
  };
}

function getWorkspaceProjects(workspaceId: string): Map<string, ProjectRecord> {
  let map = projectsByWorkspace.get(workspaceId);
  if (!map) {
    map = new Map();
    projectsByWorkspace.set(workspaceId, map);
  }
  return map;
}

export async function createControlApiApp(options: { attachVite?: boolean } = {}) {
  await seedBootstrapData();

  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BusinessForge.ControlApi' });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = (req.body ?? {}) as { username?: string; password?: string };
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username.trim() || !password) {
      res.status(401).end();
      return;
    }

    const userId = userIdByNormalizedName.get(username.toUpperCase());
    const user = userId ? usersById.get(userId) : undefined;
    if (!user || !user.isActive || !verifyPassword(password, user.passwordHash)) {
      res.status(401).end();
      return;
    }

    const token = signJwt(user);
    res.json({
      token,
      user: toPublicUser(user),
    });
  });

  app.get('/api/auth/me', requireAuth(), (req: AuthenticatedRequest, res) => {
    res.json({
      userId: req.auth!.userId,
      workspaceId: req.auth!.workspaceId,
      role: req.auth!.role,
    });
  });

  app.post('/api/auth/register', requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { username?: string; password?: string; role?: string };
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username.trim() || username.length < 2 || username.length > 64 || !USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        error: 'Username must be 2-64 characters and contain only letters, digits, underscores and hyphens.',
      });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const role = parseRole(body.role, 'Viewer');
    if (!role) {
      res.status(400).json({ error: 'Invalid role. Must be Viewer, Editor, or Admin.' });
      return;
    }

    const normalized = username.toUpperCase();
    if (userIdByNormalizedName.has(normalized)) {
      res.status(409).json({ error: 'A user with that username already exists in this workspace.' });
      return;
    }

    const user: UserRecord = {
      id: crypto.randomUUID(),
      userName: username,
      normalizedUserName: normalized,
      passwordHash: hashPassword(password),
      workspaceId: req.auth!.workspaceId,
      role,
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    usersById.set(user.id, user);
    userIdByNormalizedName.set(normalized, user.id);

    res.status(201).json({
      id: user.id,
      username: user.userName,
      workspaceId: user.workspaceId,
      role: user.role,
    });
  });

  app.get('/api/architecture-profiles', requireAuth('Viewer'), (_req, res) => {
    res.json(Array.from(profilesById.values()));
  });

  app.get('/api/projects', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projects = Array.from(getWorkspaceProjects(req.auth!.workspaceId).values())
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map(toProjectSummary);
    res.json(projects);
  });

  app.get('/api/projects/:projectId', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    res.json(toProjectSummary(project));
  });

  app.post('/api/projects', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { slug?: string; name?: string; description?: string };
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!slug || !SLUG_PATTERN.test(slug)) {
      res.status(400).json({ error: 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.' });
      return;
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      res.status(400).json({ error: 'Project name must contain 2–80 printable characters.' });
      return;
    }
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 500) {
      res.status(400).json({ error: 'Project description cannot exceed 500 characters.' });
      return;
    }

    const workspaceProjects = getWorkspaceProjects(req.auth!.workspaceId);
    if (workspaceProjects.has(slug)) {
      res.status(409).json({ error: `Project '${slug}' already exists.` });
      return;
    }

    const manifestObj: BusinessManifest = {
      schemaVersion: '1.0',
      project: slug,
      name,
      description,
      types: [],
      entities: [
        {
          name: 'Record',
          fields: [
            { name: 'Id', type: 'uuid', required: true },
            { name: 'Name', type: 'string', required: true },
          ],
        },
      ],
      relationships: [],
      features: [],
      workflows: [],
      roles: [{ id: 'Viewer', parents: [] }, { id: 'Editor', parents: ['Viewer'] }],
      grants: [],
      rules: [],
    };
    const manifestContent = JSON.stringify(manifestObj, null, 2) + '\n';
    const record: ProjectRecord = {
      id: slug,
      name,
      description,
      entityCount: manifestObj.entities.length,
      file: `${slug}.json`,
      manifest: manifestObj,
      manifestContent,
      manifestVersion: '1.0',
      manifestSha256: sha256Hex(manifestContent),
      settings: defaultSettings(),
      profileId: DEFAULT_PROFILE.id,
      repositorySlug: `hieugc/${slug}-generated`,
      remoteMainSha: sha256Hex(`init:${slug}`).slice(0, 12),
      publicationHistory: [],
    };
    workspaceProjects.set(slug, record);

    const ir = compileBusinessIr(manifestObj);
    revisionsByWorkspaceProject.set(`${req.auth!.workspaceId}:${slug}`, [
      {
        id: crypto.randomUUID(),
        workspaceId: req.auth!.workspaceId,
        projectId: slug,
        revisionNumber: 1,
        baseRevisionId: null,
        canonicalSnapshot: structuredClone(manifestObj),
        digest: ir.irDigest,
        summary: 'Initial project creation',
        createdAt: new Date().toISOString(),
        createdBy: req.auth!.userName,
      },
    ]);

    res.status(201).json(toProjectSummary(record));
  });

  app.get('/api/projects/:projectId/manifest', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const validation = validateManifest(project.manifest);
    const ir = compileBusinessIr(project.manifest);
    const executionGraph = analyzeExecutionGraph(project.manifest);
    const profile = profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const fixtures = fixturesByProject.get(project.id) ?? null;

    res.json({
      project: toProjectSummary(project),
      manifest: project.manifest,
      manifestVersion: project.manifestVersion,
      manifestSha256: project.manifestSha256,
      repositorySlug: project.repositorySlug,
      remoteMainSha: project.remoteMainSha,
      publicationHistory: project.publicationHistory,
      profile,
      validation,
      ir,
      executionGraph,
      fixtures: fixtures?.fixtures ?? [],
    });
  });

  app.put('/api/projects/:projectId/manifest', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = (req.body ?? {}) as { manifest?: BusinessManifest; summary?: string; repositorySlug?: string };
    const incoming = body.manifest;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Request body must include a manifest object.' });
      return;
    }

    const normalized: BusinessManifest = {
      schemaVersion: incoming.schemaVersion || '1.0',
      project: projectId,
      name: incoming.name || project.name,
      description: incoming.description ?? project.description,
      types: incoming.types ?? [],
      entities: incoming.entities ?? [],
      relationships: incoming.relationships ?? [],
      features: incoming.features ?? [],
      workflows: incoming.workflows ?? [],
      roles: incoming.roles ?? [],
      grants: incoming.grants ?? [],
      rules: incoming.rules ?? [],
    };

    const validation = validateManifest(normalized);
    if (!validation.valid) {
      res.status(422).json({ error: validation.errors[0]?.message || 'Manifest validation failed.', validation });
      return;
    }

    const previousManifest = structuredClone(project.manifest);
    const manifestContent = JSON.stringify(normalized, null, 2) + '\n';
    project.manifest = normalized;
    project.name = normalized.name?.trim() || project.name;
    project.description = normalized.description?.trim() ?? '';
    project.entityCount = normalized.entities.length;
    project.manifestContent = manifestContent;
    project.manifestSha256 = sha256Hex(manifestContent);
    if (body.repositorySlug && typeof body.repositorySlug === 'string') {
      project.repositorySlug = body.repositorySlug.trim();
    }

    const ir = compileBusinessIr(normalized);
    const revKey = `${req.auth!.workspaceId}:${projectId}`;
    const revs = revisionsByWorkspaceProject.get(revKey) ?? [];
    const head = revs.length > 0 ? revs[revs.length - 1] : null;
    const diff = diffManifests(previousManifest, normalized);
    const newRev: ProjectRevision = {
      id: crypto.randomUUID(),
      workspaceId: req.auth!.workspaceId,
      projectId,
      revisionNumber: revs.length + 1,
      baseRevisionId: head?.id ?? null,
      canonicalSnapshot: structuredClone(normalized),
      digest: ir.irDigest,
      summary: body.summary?.trim() || `Updated model (${diff.changes.length} changes · ${diff.overallSafety})`,
      createdAt: new Date().toISOString(),
      createdBy: req.auth!.userName,
    };
    revs.push(newRev);
    revisionsByWorkspaceProject.set(revKey, revs);

    res.json({
      project: toProjectSummary(project),
      manifest: project.manifest,
      manifestVersion: project.manifestVersion,
      manifestSha256: project.manifestSha256,
      validation,
      ir,
      revision: newRev,
      diff,
    });
  });

  app.get('/api/projects/:projectId/settings', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    res.json(project.settings);
  });

  app.put('/api/projects/:projectId/settings', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    try {
      project.settings = validateSettings((req.body ?? {}) as Partial<ProjectSettings>);
      res.json(project.settings);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings.' });
    }
  });

  app.put('/api/projects/:projectId/profile', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = (req.body ?? {}) as { profileId?: string };
    const profileId = String(body.profileId ?? '').trim();
    const profile = profilesById.get(profileId);
    if (!profile) {
      res.status(400).json({ error: `Architecture profile '${profileId}' does not exist in catalog.` });
      return;
    }
    project.profileId = profile.id;
    res.json({ projectId: project.id, profile });
  });

  app.put('/api/projects/:projectId/repository', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = (req.body ?? {}) as { repositorySlug?: string };
    const repo = String(body.repositorySlug ?? '').trim();
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
      res.status(400).json({ error: 'Repository slug must follow owner/repo format.' });
      return;
    }
    project.repositorySlug = repo;
    res.json({ projectId: project.id, repositorySlug: project.repositorySlug, remoteMainSha: project.remoteMainSha });
  });

  app.get('/api/projects/:projectId/revisions', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = revisionsByWorkspaceProject.get(`${req.auth!.workspaceId}:${projectId}`) ?? [];
    res.json([...list].reverse());
  });

  app.get('/api/projects/:projectId/revisions/head', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = revisionsByWorkspaceProject.get(`${req.auth!.workspaceId}:${projectId}`) ?? [];
    if (list.length === 0) {
      res.status(204).end();
      return;
    }
    res.json(list[list.length - 1]);
  });

  app.post('/api/projects/:projectId/revisions', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = (req.body ?? {}) as {
      baseRevisionId?: string | null;
      canonicalSnapshot?: BusinessManifest;
      digest?: string;
    };
    const key = `${req.auth!.workspaceId}:${projectId}`;
    const list = revisionsByWorkspaceProject.get(key) ?? [];
    const currentHead = list.length > 0 ? list[list.length - 1].id : null;
    if ((body.baseRevisionId ?? null) !== currentHead) {
      res.status(409).json({ code: 'REVISION_CONFLICT', error: 'Base revision does not match current head.' });
      return;
    }
    if (!body.digest || typeof body.digest !== 'string') {
      res.status(400).json({ error: 'Revision digest is required.' });
      return;
    }
    const revision: ProjectRevision = {
      id: crypto.randomUUID(),
      workspaceId: req.auth!.workspaceId,
      projectId,
      revisionNumber: list.length + 1,
      baseRevisionId: currentHead,
      canonicalSnapshot: body.canonicalSnapshot ?? structuredClone(project.manifest),
      digest: body.digest,
      summary: 'Manual revision commit',
      createdAt: new Date().toISOString(),
      createdBy: req.auth!.userName,
    };
    list.push(revision);
    revisionsByWorkspaceProject.set(key, list);
    res.status(201).json(revision);
  });

  app.post('/api/projects/:projectId/revisions/:revisionNumber/restore', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    const revNum = Number(req.params.revisionNumber);
    if (!SLUG_PATTERN.test(projectId) || !Number.isInteger(revNum) || revNum < 1) {
      res.status(400).json({ error: 'Invalid project id or revision number.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const revKey = `${req.auth!.workspaceId}:${projectId}`;
    const revs = revisionsByWorkspaceProject.get(revKey) ?? [];
    const target = revs.find((r) => r.revisionNumber === revNum);
    if (!target) {
      res.status(404).json({ error: `Revision #${revNum} not found.` });
      return;
    }
    const restored = structuredClone(target.canonicalSnapshot);
    const manifestContent = JSON.stringify(restored, null, 2) + '\n';
    project.manifest = restored;
    project.name = restored.name?.trim() || project.name;
    project.description = restored.description?.trim() ?? '';
    project.entityCount = restored.entities.length;
    project.manifestContent = manifestContent;
    project.manifestSha256 = sha256Hex(manifestContent);

    const ir = compileBusinessIr(restored);
    const head = revs[revs.length - 1] ?? null;
    const newRev: ProjectRevision = {
      id: crypto.randomUUID(),
      workspaceId: req.auth!.workspaceId,
      projectId,
      revisionNumber: revs.length + 1,
      baseRevisionId: head?.id ?? null,
      canonicalSnapshot: structuredClone(restored),
      digest: ir.irDigest,
      summary: `Restored snapshot from revision #${revNum}`,
      createdAt: new Date().toISOString(),
      createdBy: req.auth!.userName,
    };
    revs.push(newRev);
    revisionsByWorkspaceProject.set(revKey, revs);
    res.json({ revision: newRev, manifest: restored });
  });

  app.get('/api/projects/:projectId/diff', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = revisionsByWorkspaceProject.get(`${req.auth!.workspaceId}:${projectId}`) ?? [];
    if (list.length === 0) {
      res.status(404).json({ error: 'No revisions found.' });
      return;
    }
    const fromId = typeof req.query.from === 'string' ? req.query.from : undefined;
    const toId = typeof req.query.to === 'string' ? req.query.to : undefined;

    const toRev = toId ? list.find((r) => r.id === toId) : list[list.length - 1];
    const fromRev = fromId
      ? list.find((r) => r.id === fromId)
      : list.length > 1
      ? list[list.length - 2]
      : list[0];

    if (!fromRev || !toRev) {
      res.status(404).json({ error: 'Requested revision not found.' });
      return;
    }

    const diff = diffManifests(fromRev.canonicalSnapshot, toRev.canonicalSnapshot);
    res.json({
      fromRevision: { id: fromRev.id, revisionNumber: fromRev.revisionNumber, digest: fromRev.digest },
      toRevision: { id: toRev.id, revisionNumber: toRev.revisionNumber, digest: toRev.digest },
      ...diff,
    });
  });

  app.get('/api/projects/:projectId/codegen', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const profile = profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const fixtures = fixturesByProject.get(project.id) ?? null;
    const bundle = emitCodeBundle(project.manifest, project.settings, profile, fixtures);
    res.json({
      project: toProjectSummary(project),
      profile,
      ...bundle,
    });
  });

  app.post('/api/projects/:projectId/simulate', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const suite = runTestSuite(project.manifest);
    const body = (req.body ?? {}) as {
      ruleId?: string;
      given?: unknown;
      workflowId?: string;
      currentStateId?: string;
      triggerId?: string;
    };

    let customRuleResult = null;
    if (body.ruleId) {
      const rule = (project.manifest.rules ?? []).find((r) => r.id === body.ruleId);
      if (rule) {
        customRuleResult = { ruleId: rule.id, given: body.given, ...simulateRule(rule, body.given) };
      }
    }

    let customWorkflowResult = null;
    if (body.workflowId && body.currentStateId && body.triggerId) {
      const wf = (project.manifest.workflows ?? []).find((w) => w.id === body.workflowId);
      if (wf) {
        customWorkflowResult = {
          workflowId: wf.id,
          currentStateId: body.currentStateId,
          triggerId: body.triggerId,
          ...simulateWorkflow(wf, body.currentStateId, body.triggerId),
        };
      }
    }

    res.json({
      suite,
      customRuleResult,
      customWorkflowResult,
    });
  });

  app.post('/api/projects/:projectId/publication-preview', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const profile = profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const ir = compileBusinessIr(project.manifest);
    const plan = compileGenerationPlan(ir, profile, project.settings);
    const conformance = checkConformance(project.manifest, profile, project.settings);
    const suite = runTestSuite(project.manifest);
    const revs = revisionsByWorkspaceProject.get(`${req.auth!.workspaceId}:${projectId}`) ?? [];
    const latestDiff =
      revs.length > 1
        ? diffManifests(revs[revs.length - 2].canonicalSnapshot, revs[revs.length - 1].canonicalSnapshot)
        : null;

    const qualityGates = [
      { gate: 'Manifest Schema & Cross-References', passed: conformance.errors.length === 0, detail: `${conformance.errors.length} errors, ${conformance.warnings.length} warnings` },
      { gate: 'Architecture Conformance', passed: conformance.architectureCompliant, detail: `${conformance.checks.filter((c) => c.passed).length}/${conformance.checks.length} CleanArchitecture rules passed` },
      { gate: 'Rule & Workflow Acceptance Suite', passed: suite.allPassed, detail: `${suite.passedTests}/${suite.totalTests} cases passed` },
      { gate: 'Migration Safety Review', passed: latestDiff?.overallSafety !== 'Destructive', detail: latestDiff ? `Latest revision classified ${latestDiff.overallSafety}` : 'Initial baseline (Safe)' },
    ];

    const ready = qualityGates.every((g) => g.passed);
    const commitDigest = sha256Hex(`${project.id}:${project.manifestSha256}:${plan.planDigest}:${Date.now()}`);

    res.json({
      projectId: project.id,
      repositorySlug: project.repositorySlug,
      targetBranch: 'main',
      publicationMode: 'fast-forward-only',
      readyToPublish: ready,
      remoteMainSha: project.remoteMainSha,
      candidateSha: commitDigest.slice(0, 12),
      irDigest: ir.irDigest,
      planDigest: plan.planDigest,
      generatedAt: new Date().toISOString(),
      qualityGates,
      receipt: {
        schemaVersion: '1.0',
        project: project.id,
        repository: project.repositorySlug,
        branch: 'main',
        irDigest: ir.irDigest,
        planDigest: plan.planDigest,
        manifestSha256: project.manifestSha256,
        author: req.auth!.userName,
        gateStatus: ready ? 'PASSED' : 'BLOCKED',
      },
    });
  });

  app.post('/api/projects/:projectId/publish', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = (req.body ?? {}) as { expectedBaseSha?: string; migrationApproved?: boolean };
    const expectedBaseSha = String(body.expectedBaseSha ?? '').trim();
    if (!expectedBaseSha || expectedBaseSha !== project.remoteMainSha) {
      res.status(409).json({
        code: 'FAST_FORWARD_CONFLICT',
        error: `Fast-forward rejected: remote main is at ${project.remoteMainSha}, expected ${expectedBaseSha || 'none'}. Fetch latest main and re-run preview.`,
        remoteMainSha: project.remoteMainSha,
      });
      return;
    }

    const profile = profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const ir = compileBusinessIr(project.manifest);
    const plan = compileGenerationPlan(ir, profile, project.settings);
    const conformance = checkConformance(project.manifest, profile, project.settings);
    const suite = runTestSuite(project.manifest);
    const revs = revisionsByWorkspaceProject.get(`${req.auth!.workspaceId}:${projectId}`) ?? [];
    const latestDiff =
      revs.length > 1
        ? diffManifests(revs[revs.length - 2].canonicalSnapshot, revs[revs.length - 1].canonicalSnapshot)
        : null;

    if (!conformance.architectureCompliant || !suite.allPassed) {
      res.status(422).json({ error: 'Quality gates failed: architecture conformance and acceptance suite must pass before publish.' });
      return;
    }
    if (latestDiff?.overallSafety === 'Destructive' && !body.migrationApproved) {
      res.status(422).json({ error: 'Destructive schema migration requires explicit approval before publishing to main.' });
      return;
    }

    const generationId = crypto.randomUUID();
    const nextCommitSha = sha256Hex(`${project.remoteMainSha}:${project.manifestSha256}:${generationId}`).slice(0, 12);
    const entry = {
      generationId,
      commitSha: nextCommitSha,
      baseSha: project.remoteMainSha,
      branch: 'main',
      author: req.auth!.userName,
      irDigest: ir.irDigest,
      planDigest: plan.planDigest,
      publishedAt: new Date().toISOString(),
    };
    project.remoteMainSha = nextCommitSha;
    project.publicationHistory.unshift(entry);
    res.status(201).json({
      published: true,
      repositorySlug: project.repositorySlug,
      remoteMainSha: project.remoteMainSha,
      entry,
      publicationHistory: project.publicationHistory,
    });
  });

  app.get('/api/mcp/tools', requireAuth('Viewer'), (_req, res) => {
    res.json({
      server: 'businessforge-studio-mcp',
      version: '1.0.0',
      tools: [
        { name: 'businessforge.validate_manifest', description: 'Validate BusinessManifest schema and cross-references' },
        { name: 'businessforge.compile_ir', description: 'Compile manifest to deterministic Business IR' },
        { name: 'businessforge.diff_revisions', description: 'Compute typed revision diff and SQL migration safety report' },
        { name: 'businessforge.emit_codegen', description: 'Generate SQL, C# CleanArchitecture, OpenAPI, TypeScript, Refine, and Tests' },
        { name: 'businessforge.run_acceptance_tests', description: 'Simulate validation rules and workflow transitions' },
        { name: 'businessforge.publish_main_ff', description: 'Verify fast-forward push readiness and quality gates' },
      ],
    });
  });

  app.get('/api/projects/:projectId/jobs', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const jobs = Array.from(jobsById.values())
      .filter((j) => j.workspaceId === req.auth!.workspaceId && j.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toJobResponse);
    res.json(jobs);
  });

  app.post('/api/projects/:projectId/generation-jobs', requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid project id.' });
      return;
    }
    const project = getWorkspaceProjects(req.auth!.workspaceId).get(projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = (req.body ?? {}) as { manifestVersion?: string; manifestSha256?: string };
    if (
      body.manifestVersion !== project.manifestVersion ||
      String(body.manifestSha256 ?? '').toLowerCase() !== project.manifestSha256
    ) {
      res.status(422).json({ error: 'Manifest version or digest does not match the current project artifact.' });
      return;
    }

    const rawIdempotency = req.headers['idempotency-key'];
    if (typeof rawIdempotency !== 'string' || !rawIdempotency.trim() || rawIdempotency.trim().length > 200) {
      res.status(400).json({ error: 'A single Idempotency-Key header is required.' });
      return;
    }
    const idempotencyKey = rawIdempotency.trim();
    const fingerprint = sha256Hex(`${project.id}\n${project.manifestVersion}\n${project.manifestSha256}`);
    const idempMapKey = `${req.auth!.workspaceId}:${idempotencyKey}`;
    const existingId = jobIdByWorkspaceIdempotency.get(idempMapKey);
    if (existingId) {
      const existingJob = jobsById.get(existingId);
      if (existingJob) {
        if (existingJob.requestFingerprint !== fingerprint) {
          res.status(409).json({ error: 'Idempotency-Key was already used for a different request.' });
          return;
        }
        res.status(200).json(toJobResponse(existingJob));
        return;
      }
    }

    const now = new Date().toISOString();
    const job: GenerationJobRecord = {
      id: crypto.randomUUID(),
      workspaceId: req.auth!.workspaceId,
      idempotencyKey,
      requestFingerprint: fingerprint,
      status: 'Completed',
      projectId: project.id,
      manifestVersion: project.manifestVersion,
      manifestSha256: project.manifestSha256,
      attemptCount: 1,
      createdAt: now,
      claimedAt: now,
      completedAt: now,
      artifacts: buildJobArtifacts(project, false),
    };
    jobsById.set(job.id, job);
    jobIdByWorkspaceIdempotency.set(idempMapKey, job.id);
    res.status(202).location(`/api/generation-jobs/${job.id}`).json(toJobResponse(job));
  });

  app.get('/api/generation-jobs/:jobId', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const jobId = String(req.params.jobId ?? '');
    if (!GUID_PATTERN.test(jobId)) {
      res.status(404).end();
      return;
    }
    const job = jobsById.get(jobId.toLowerCase());
    if (!job || job.workspaceId !== req.auth!.workspaceId) {
      res.status(404).end();
      return;
    }
    res.json(toJobResponse(job));
  });

  app.get('/api/generation-jobs/:jobId/artifacts/:artifactId', requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const jobId = String(req.params.jobId ?? '');
    const artifactId = String(req.params.artifactId ?? '');
    if (!GUID_PATTERN.test(jobId) || !GUID_PATTERN.test(artifactId)) {
      res.status(404).end();
      return;
    }
    const job = jobsById.get(jobId.toLowerCase());
    if (!job || job.workspaceId !== req.auth!.workspaceId) {
      res.status(404).end();
      return;
    }
    const artifact = job.artifacts.find((a) => a.id.toLowerCase() === artifactId.toLowerCase());
    if (!artifact) {
      res.status(404).end();
      return;
    }
    res.json({
      id: artifact.id,
      kind: artifact.kind,
      relativePath: artifact.relativePath,
      sha256: artifact.sha256,
      sizeBytes: artifact.sizeBytes,
    });
  });

  app.get(
    '/api/generation-jobs/:jobId/artifacts/:artifactId/content',
    requireAuth('Viewer'),
    (req: AuthenticatedRequest, res) => {
      const jobId = String(req.params.jobId ?? '');
      const artifactId = String(req.params.artifactId ?? '');
      if (!GUID_PATTERN.test(jobId) || !GUID_PATTERN.test(artifactId)) {
        res.status(404).end();
        return;
      }
      const job = jobsById.get(jobId.toLowerCase());
      if (!job || job.workspaceId !== req.auth!.workspaceId) {
        res.status(404).end();
        return;
      }
      const artifact = job.artifacts.find((a) => a.id.toLowerCase() === artifactId.toLowerCase());
      if (!artifact) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', artifact.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${path.basename(artifact.relativePath)}"`
      );
      res.send(artifact.content);
    }
  );

  app.get('/api/users', requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const users = Array.from(usersById.values())
      .filter((u) => u.workspaceId === req.auth!.workspaceId)
      .map(toPublicUser);
    res.json(users);
  });

  app.post('/api/users', requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { username?: string; password?: string; role?: string };
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || username.length < 2 || username.length > 64 || !USERNAME_PATTERN.test(username)) {
      res.status(400).json(['Username must be 2-64 characters and contain only letters, digits, underscores and hyphens.']);
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json(['Password must be at least 6 characters.']);
      return;
    }
    const role = parseRole(body.role);
    if (!role) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    const normalized = username.toUpperCase();
    if (userIdByNormalizedName.has(normalized)) {
      res.status(409).json(['A user with that username already exists in this workspace.']);
      return;
    }
    const user: UserRecord = {
      id: crypto.randomUUID(),
      userName: username,
      normalizedUserName: normalized,
      passwordHash: hashPassword(password),
      workspaceId: req.auth!.workspaceId,
      role,
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    usersById.set(user.id, user);
    userIdByNormalizedName.set(normalized, user.id);
    res.status(201).json(toPublicUser(user));
  });

  app.put('/api/users/:userId/role', requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId ?? '');
    const user = usersById.get(userId);
    if (!user || user.workspaceId !== req.auth!.workspaceId) {
      res.status(404).json({ error: 'User not found in workspace' });
      return;
    }
    const body = (req.body ?? {}) as { role?: string };
    const newRole = parseRole(body.role);
    if (!newRole) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    user.role = newRole;
    res.json(toPublicUser(user));
  });

  app.delete('/api/users/:userId', requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId ?? '');
    const user = usersById.get(userId);
    if (!user || user.workspaceId !== req.auth!.workspaceId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (user.id === req.auth!.userId) {
      res.status(400).json({ error: 'Cannot delete the currently signed-in admin user.' });
      return;
    }
    usersById.delete(user.id);
    userIdByNormalizedName.delete(user.normalizedUserName);
    res.json({ message: 'User deleted' });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  const studioDist = path.join(repoRoot, 'studio', 'dist');
  const useProdStatic = process.env.NODE_ENV === 'production' && fsSync.existsSync(studioDist);

  if (options.attachVite !== false) {
    if (useProdStatic) {
      app.use(express.static(studioDist));
      app.use((_req, res) => {
        res.sendFile(path.join(studioDist, 'index.html'));
      });
    } else {
      const [{ createServer: createViteServer }, { default: react }] = await Promise.all([
        import('vite'),
        import('@vitejs/plugin-react'),
      ]);
      const vite = await createViteServer({
        configFile: false,
        root: path.join(repoRoot, 'studio'),
        plugins: [react()],
        server: {
          middlewareMode: true,
          allowedHosts: true,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  return app;
}

if (process.env.BUSINESSFORGE_TEST_MODE !== '1') {
  createControlApiApp({ attachVite: true })
    .then((app) => {
      const port = 3000;
      app.listen(port, '0.0.0.0', () => {
        console.log(`BusinessForge Studio server listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start BusinessForge Studio server:', err);
      process.exit(1);
    });
}
