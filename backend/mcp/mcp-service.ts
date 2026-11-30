import crypto from 'node:crypto';
import {
  analyzeExecutionGraph,
  buildFlowDraftFromPrompt,
  buildSourceTreePreview,
  buildStandaloneAppFiles,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  diffManifests,
  emitCodeBundle,
  runTestSuite,
  sha256Hex,
  simulateBusinessFlow,
  validateManifest,
} from '../compiler/index.ts';
import type { BusinessFlowDef, BusinessManifest } from '../compiler/contracts.ts';
import { DEFAULT_PROFILE, ROLE_RANK, toJobResponse, toProjectSummary } from '../control-api/domain/models.ts';
import type { GenerationJobRecord, ProjectRecord, ProjectRevision, Role } from '../control-api/domain/models.ts';
import { buildJobArtifacts } from '../control-api/infrastructure/job-artifacts.ts';
import type { SqliteWorkspaceStore } from '../control-api/infrastructure/sqlite-store.ts';
import { GUID_PATTERN } from '../shared/errors.ts';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_INFO = {
  name: 'businessforge-mcp',
  version: '2.0.0',
};

export interface McpExecutionContext {
  store: SqliteWorkspaceStore;
  workspaceId: string;
  userName: string;
  role: Role;
}

export interface McpToolSpec {
  name: string;
  description: string;
  requiredRole: Role;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export const MCP_TOOLS: McpToolSpec[] = [
  {
    name: 'businessforge.list_projects',
    description: 'List BusinessForge projects inside the active workspace.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.get_manifest',
    description: 'Return canonical BusinessManifest, validation report, architecture profile, and execution graph for a project.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug (e.g. crm, hrm, inventory)' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.validate_manifest',
    description: 'Validate BusinessManifest schema, I/O dataflow contracts, relationships, rules, and workflows.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Existing project slug to validate' },
        manifest: { type: 'object', description: 'Optional inline BusinessManifest object to validate instead of stored manifest' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.compile_ir',
    description: 'Compile project manifest to deterministic Business IR and GenerationPlan.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.draft_flow',
    description: 'Generate a typed visual BusinessFlow graph from a natural-language prompt and optionally persist a new project revision.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        prompt: { type: 'string', description: 'Flow description (e.g. "lấy danh sách sản phẩm | xem chi tiết")' },
        persist: { type: 'boolean', description: 'When true (requires Editor role), save drafted flow(s) into project manifest revision' },
      },
      required: ['projectId', 'prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.simulate_flow',
    description: 'Execute a BusinessFlow step-by-step against sample/fixture records with route/query input.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        flowId: { type: 'string', description: 'Flow ID to execute (defaults to first flow if omitted)' },
        input: { type: 'object', description: 'Initial input payload (e.g. { page: 1, pageSize: 10, id: "1" })' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.run_acceptance_tests',
    description: 'Run deterministic validation rule and workflow transition acceptance cases for a project.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.emit_codegen',
    description: 'Generate deterministic SQL, C# CleanArchitecture, Elsa workflows, OpenAPI, TypeScript, React pages, and tests.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        artifactKey: { type: 'string', description: 'Optional specific artifact key to inspect (e.g. openApiJson, csharpEndpoints, reactPages)' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.diff_revisions',
    description: 'Compute typed diff and SQL migration safety report between two project revisions.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        fromRevisionId: { type: 'string', description: 'Optional source revision ID' },
        toRevisionId: { type: 'string', description: 'Optional target revision ID' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.source_tree',
    description: 'Preview clean-architecture target directory layout and file ownership before export.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.package_preview',
    description: 'Build standalone application file inventory (backend, frontend, database, Docker, CI) without leaving workspace scope.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        includeContents: { type: 'boolean', description: 'Include full text contents for generated files (defaults to false for compact metadata)' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.save_manifest',
    description: 'Validate and save an updated BusinessManifest as a new immutable revision (requires Editor role).',
    requiredRole: 'Editor',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        manifest: { type: 'object', description: 'Complete BusinessManifest object' },
        summary: { type: 'string', description: 'Optional revision commit summary' },
      },
      required: ['projectId', 'manifest'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.describe_project',
    description: 'Return a compact workspace-scoped descriptor (entities, features, workflows, flows, revision & IR digest) without dumping full repository files.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.create_job',
    description: 'Create an idempotent generation job with workspace isolation and artifact hashes (requires Editor role).',
    requiredRole: 'Editor',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project slug' },
        idempotencyKey: { type: 'string', description: 'Unique idempotency key (1-200 chars)' },
        manifestVersion: { type: 'string', description: 'Optional expected manifestVersion guard' },
        manifestSha256: { type: 'string', description: 'Optional expected manifestSha256 guard' },
      },
      required: ['projectId', 'idempotencyKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'businessforge.get_job',
    description: 'Fetch generation job status and artifact metadata within the active workspace.',
    requiredRole: 'Viewer',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Generation job UUID' },
      },
      required: ['jobId'],
      additionalProperties: false,
    },
  },
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function getScopedProject(ctx: McpExecutionContext, rawProjectId: unknown): ProjectRecord {
  const projectId = typeof rawProjectId === 'string' ? rawProjectId.trim() : '';
  if (!projectId) {
    throw { code: -32602, message: 'Invalid params: projectId is required.' };
  }
  const project = ctx.store.getProject(ctx.workspaceId, projectId);
  if (!project) {
    throw { code: -32002, message: `Project '${projectId}' was not found in active workspace '${ctx.workspaceId}'.` };
  }
  return project;
}

function assertRole(ctx: McpExecutionContext, requiredRole: Role): void {
  if ((ROLE_RANK[ctx.role] ?? 0) < ROLE_RANK[requiredRole]) {
    throw { code: -32001, message: `Permission denied: '${requiredRole}' role is required (current role: '${ctx.role}').` };
  }
}

function persistManifestRevision(
  ctx: McpExecutionContext,
  project: ProjectRecord,
  incoming: BusinessManifest,
  summary?: string
) {
  const normalized: BusinessManifest = {
    schemaVersion: incoming.schemaVersion || '1.0',
    project: project.id,
    name: incoming.name || project.name,
    description: incoming.description ?? project.description,
    types: incoming.types ?? [],
    entities: incoming.entities ?? [],
    relationships: incoming.relationships ?? [],
    features: incoming.features ?? [],
    workflows: incoming.workflows ?? [],
    flows: incoming.flows ?? [],
    roles: incoming.roles ?? [],
    grants: incoming.grants ?? [],
    rules: incoming.rules ?? [],
  };

  const validation = validateManifest(normalized);
  if (!validation.valid) {
    throw {
      code: -32602,
      message: validation.errors[0]?.message || 'Manifest validation failed.',
      data: validation,
    };
  }

  const previousManifest = structuredClone(project.manifest);
  const manifestContent = JSON.stringify(normalized, null, 2) + '\n';
  project.manifest = normalized;
  project.name = normalized.name?.trim() || project.name;
  project.description = normalized.description?.trim() ?? '';
  project.entityCount = normalized.entities.length;
  project.manifestContent = manifestContent;
  project.manifestSha256 = sha256Hex(manifestContent);

  const ir = compileBusinessIr(normalized);
  const revs = ctx.store.listRevisions(ctx.workspaceId, project.id);
  const head = revs.length > 0 ? revs[revs.length - 1] : null;
  const diff = diffManifests(previousManifest, normalized);
  const newRev: ProjectRevision = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    projectId: project.id,
    revisionNumber: revs.length + 1,
    baseRevisionId: head?.id ?? null,
    canonicalSnapshot: structuredClone(normalized),
    digest: ir.irDigest,
    summary: summary?.trim() || `MCP update (${diff.changes.length} changes · ${diff.overallSafety})`,
    createdAt: new Date().toISOString(),
    createdBy: ctx.userName,
  };

  ctx.store.withTransaction(() => {
    ctx.store.updateProject(ctx.workspaceId, project);
    ctx.store.insertRevision(newRev);
  });

  return { project: toProjectSummary(project), validation, ir, revision: newRev, diff };
}

export function listMcpResources(ctx: McpExecutionContext) {
  const projects = ctx.store.listProjects(ctx.workspaceId);
  return projects.flatMap((project) => [
    {
      uri: `businessforge://projects/${project.id}/manifest`,
      name: `${project.name} Manifest`,
      description: `Canonical BusinessManifest JSON for ${project.id}`,
      mimeType: 'application/json',
    },
    {
      uri: `businessforge://projects/${project.id}/ir`,
      name: `${project.name} Business IR`,
      description: `Compiled deterministic Business IR for ${project.id}`,
      mimeType: 'application/json',
    },
    {
      uri: `businessforge://projects/${project.id}/source-tree`,
      name: `${project.name} Source Tree`,
      description: `Clean-architecture source layout preview for ${project.id}`,
      mimeType: 'application/json',
    },
  ]);
}

export function readMcpResource(ctx: McpExecutionContext, rawUri: unknown) {
  const uri = typeof rawUri === 'string' ? rawUri.trim() : '';
  const match = /^businessforge:\/\/projects\/([a-z0-9-]+)\/(manifest|ir|source-tree)$/.exec(uri);
  if (!match) {
    throw { code: -32602, message: `Invalid or unsupported resource URI '${uri}'.` };
  }
  const [, slug, kind] = match;
  const project = getScopedProject(ctx, slug);
  const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;

  let payload: unknown;
  if (kind === 'manifest') {
    payload = project.manifest;
  } else if (kind === 'ir') {
    payload = compileBusinessIr(project.manifest);
  } else {
    payload = buildSourceTreePreview(project.manifest, profile, project.settings);
  }

  return {
    contents: [
      {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function executeMcpTool(
  ctx: McpExecutionContext,
  toolName: string,
  rawArgs: unknown
): { structured: unknown; text: string; isError?: boolean } {
  const tool = MCP_TOOLS.find((item) => item.name === toolName);
  if (!tool) {
    throw { code: -32601, message: `Unknown MCP tool '${toolName}'.` };
  }
  assertRole(ctx, tool.requiredRole);

  const args = asRecord(rawArgs);

  switch (tool.name) {
    case 'businessforge.list_projects': {
      const projects = ctx.store.listProjects(ctx.workspaceId).map(toProjectSummary);
      const data = { workspaceId: ctx.workspaceId, count: projects.length, projects };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.get_manifest': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const data = {
        project: toProjectSummary(project),
        profile,
        validation: validateManifest(project.manifest),
        executionGraph: analyzeExecutionGraph(project.manifest),
        manifest: project.manifest,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.validate_manifest': {
      const targetManifest =
        args.manifest && typeof args.manifest === 'object'
          ? (args.manifest as BusinessManifest)
          : getScopedProject(ctx, args.projectId).manifest;
      const validation = validateManifest(targetManifest);
      return {
        structured: validation,
        text: JSON.stringify(validation, null, 2),
        isError: !validation.valid,
      };
    }

    case 'businessforge.compile_ir': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const ir = compileBusinessIr(project.manifest);
      const plan = compileGenerationPlan(ir, profile, project.settings);
      const conformance = checkConformance(project.manifest, profile, project.settings);
      const data = { projectId: project.id, ir, plan, conformance };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.draft_flow': {
      const project = getScopedProject(ctx, args.projectId);
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        throw { code: -32602, message: 'Invalid params: prompt must be a non-empty string.' };
      }
      const persist = Boolean(args.persist);
      if (persist) {
        assertRole(ctx, 'Editor');
      }

      const primaryFlow: BusinessFlowDef = buildFlowDraftFromPrompt(prompt, project.manifest);
      const allDraftFlows: BusinessFlowDef[] = [primaryFlow];

      if (!persist) {
        const data = {
          projectId: project.id,
          persisted: false,
          flowCount: allDraftFlows.length,
          flow: primaryFlow,
          flows: allDraftFlows,
        };
        return { structured: data, text: JSON.stringify(data, null, 2) };
      }

      const existing = [...(project.manifest.flows ?? [])];
      for (const nextFlow of allDraftFlows) {
        const idx = existing.findIndex((item) => item.id === nextFlow.id);
        if (idx >= 0) existing[idx] = nextFlow;
        else existing.push(nextFlow);
      }

      const saved = persistManifestRevision(
        ctx,
        project,
        { ...project.manifest, flows: existing },
        `MCP drafted ${allDraftFlows.length} flow(s): ${allDraftFlows.map((f) => f.id).join(', ')}`
      );
      const data = {
        projectId: project.id,
        persisted: true,
        flowCount: allDraftFlows.length,
        flows: allDraftFlows,
        revision: saved.revision,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.simulate_flow': {
      const project = getScopedProject(ctx, args.projectId);
      const flows = project.manifest.flows ?? [];
      if (flows.length === 0) {
        throw { code: -32002, message: `Project '${project.id}' has no BusinessFlow definitions.` };
      }
      const requestedId = typeof args.flowId === 'string' ? args.flowId.trim() : '';
      const flow = requestedId ? flows.find((f) => f.id === requestedId) : flows[0];
      if (!flow) {
        throw { code: -32002, message: `BusinessFlow '${requestedId}' not found in project '${project.id}'.` };
      }
      const input = asRecord(args.input);
      const fixtures = ctx.store.fixturesByProject.get(project.id) ?? null;
      const simulation = simulateBusinessFlow(flow, input, project.manifest, 0, fixtures);
      return {
        structured: simulation,
        text: JSON.stringify(simulation, null, 2),
        isError: simulation.outcome === 'error',
      };
    }

    case 'businessforge.run_acceptance_tests': {
      const project = getScopedProject(ctx, args.projectId);
      const suite = runTestSuite(project.manifest);
      return {
        structured: suite,
        text: JSON.stringify(suite, null, 2),
        isError: !suite.allPassed,
      };
    }

    case 'businessforge.emit_codegen': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = ctx.store.fixturesByProject.get(project.id) ?? null;
      const bundle = emitCodeBundle(project.manifest, project.settings, profile, fixtures);
      const artifactKey = typeof args.artifactKey === 'string' ? args.artifactKey.trim() : '';
      if (artifactKey) {
        const artifactsMap = bundle.artifacts as Record<string, string>;
        if (!(artifactKey in artifactsMap)) {
          throw {
            code: -32602,
            message: `Unknown artifactKey '${artifactKey}'. Available: ${Object.keys(artifactsMap).join(', ')}`,
          };
        }
        const data = {
          projectId: project.id,
          irDigest: bundle.ir.irDigest,
          planDigest: bundle.plan.planDigest,
          artifactKey,
          content: artifactsMap[artifactKey],
        };
        return { structured: data, text: JSON.stringify(data, null, 2) };
      }

      const data = {
        projectId: project.id,
        irDigest: bundle.ir.irDigest,
        planDigest: bundle.plan.planDigest,
        conformance: bundle.conformance,
        artifactKeys: Object.keys(bundle.artifacts),
        symbolCount: bundle.symbolIndex.length,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.diff_revisions': {
      const project = getScopedProject(ctx, args.projectId);
      const revs = ctx.store.listRevisions(ctx.workspaceId, project.id);
      if (revs.length === 0) {
        throw { code: -32002, message: `Project '${project.id}' has no revisions.` };
      }
      const fromId = typeof args.fromRevisionId === 'string' ? args.fromRevisionId : undefined;
      const toId = typeof args.toRevisionId === 'string' ? args.toRevisionId : undefined;
      const toRev = toId ? revs.find((r) => r.id === toId) : revs[revs.length - 1];
      const fromRev = fromId
        ? revs.find((r) => r.id === fromId)
        : revs.length > 1
        ? revs[revs.length - 2]
        : revs[0];
      if (!fromRev || !toRev) {
        throw { code: -32002, message: 'Requested revision ID was not found.' };
      }
      const diff = diffManifests(fromRev.canonicalSnapshot, toRev.canonicalSnapshot);
      const data = {
        projectId: project.id,
        fromRevision: { id: fromRev.id, revisionNumber: fromRev.revisionNumber, digest: fromRev.digest },
        toRevision: { id: toRev.id, revisionNumber: toRev.revisionNumber, digest: toRev.digest },
        ...diff,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.source_tree': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const entries = buildSourceTreePreview(project.manifest, profile, project.settings);
      const data = {
        projectId: project.id,
        profileId: `${profile.id}@${profile.version}`,
        entryCount: entries.length,
        entries,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.package_preview': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = ctx.store.fixturesByProject.get(project.id) ?? null;
      const includeContents = Boolean(args.includeContents);
      const fileMap = buildStandaloneAppFiles(project.manifest, project.settings, profile, fixtures);
      const files = Object.keys(fileMap)
        .sort((a, b) => a.localeCompare(b))
        .map((relPath) => ({
          path: relPath,
          sizeBytes: Buffer.byteLength(fileMap[relPath], 'utf8'),
          ...(includeContents ? { content: fileMap[relPath] } : {}),
        }));
      const data = {
        projectId: project.id,
        totalFiles: files.length,
        totalBytes: files.reduce((sum, f) => sum + f.sizeBytes, 0),
        files,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.save_manifest': {
      const project = getScopedProject(ctx, args.projectId);
      if (!args.manifest || typeof args.manifest !== 'object') {
        throw { code: -32602, message: 'Invalid params: manifest object is required.' };
      }
      const summary = typeof args.summary === 'string' ? args.summary : undefined;
      const saved = persistManifestRevision(ctx, project, args.manifest as BusinessManifest, summary);
      return { structured: saved, text: JSON.stringify(saved, null, 2) };
    }

    case 'businessforge.describe_project': {
      const project = getScopedProject(ctx, args.projectId);
      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const ir = compileBusinessIr(project.manifest);
      const revs = ctx.store.listRevisions(ctx.workspaceId, project.id);
      const latestRev = revs.length > 0 ? revs[revs.length - 1] : null;
      const sourceTree = buildSourceTreePreview(project.manifest, profile, project.settings);
      const data = {
        projectId: project.id,
        name: project.name,
        description: project.description,
        workspaceId: ctx.workspaceId,
        manifestVersion: project.manifestVersion,
        manifestSha256: project.manifestSha256,
        profileId: `${profile.id}@${profile.version}`,
        irDigest: ir.irDigest,
        latestRevision: latestRev
          ? { id: latestRev.id, revisionNumber: latestRev.revisionNumber, digest: latestRev.digest, createdAt: latestRev.createdAt }
          : null,
        entityIds: project.manifest.entities.map((e) => e.name),
        featureIds: (project.manifest.features ?? []).map((f) => f.id),
        workflowIds: (project.manifest.workflows ?? []).map((w) => w.id),
        flowIds: (project.manifest.flows ?? []).map((fl) => fl.id),
        sourceTreeEntryCount: sourceTree.length,
      };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.create_job': {
      const project = getScopedProject(ctx, args.projectId);
      const rawKey = typeof args.idempotencyKey === 'string' ? args.idempotencyKey.trim() : '';
      if (!rawKey || rawKey.length > 200) {
        throw { code: -32602, message: 'Invalid params: idempotencyKey (1-200 chars) is required.' };
      }
      if (args.manifestVersion !== undefined && args.manifestVersion !== project.manifestVersion) {
        throw { code: -32602, message: 'Manifest version does not match current project artifact.' };
      }
      if (
        args.manifestSha256 !== undefined &&
        String(args.manifestSha256).toLowerCase() !== project.manifestSha256
      ) {
        throw { code: -32602, message: 'Manifest sha256 does not match current project artifact.' };
      }

      const fingerprint = sha256Hex(`${project.id}\n${project.manifestVersion}\n${project.manifestSha256}`);
      const existing = ctx.store.getJobByIdempotencyKey(ctx.workspaceId, rawKey);
      if (existing) {
        if (existing.requestFingerprint !== fingerprint) {
          throw { code: -32003, message: 'Idempotency-Key was already used for a different request.' };
        }
        const data = { replayed: true, job: toJobResponse(existing) };
        return { structured: data, text: JSON.stringify(data, null, 2) };
      }

      const profile = ctx.store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = ctx.store.fixturesByProject.get(project.id) ?? null;
      const now = new Date().toISOString();
      const job: GenerationJobRecord = {
        id: crypto.randomUUID(),
        workspaceId: ctx.workspaceId,
        idempotencyKey: rawKey,
        requestFingerprint: fingerprint,
        status: 'Completed',
        projectId: project.id,
        manifestVersion: project.manifestVersion,
        manifestSha256: project.manifestSha256,
        attemptCount: 1,
        createdAt: now,
        claimedAt: now,
        completedAt: now,
        artifacts: buildJobArtifacts(project, profile, fixtures, false),
      };
      ctx.store.insertJob(job);
      const data = { replayed: false, job: toJobResponse(job) };
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    case 'businessforge.get_job': {
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      if (!GUID_PATTERN.test(jobId)) {
        throw { code: -32602, message: 'Invalid params: jobId must be a valid UUID.' };
      }
      const job = ctx.store.getJobById(jobId, ctx.workspaceId);
      if (!job) {
        throw { code: -32002, message: `Generation job '${jobId}' was not found in active workspace '${ctx.workspaceId}'.` };
      }
      const data = toJobResponse(job);
      return { structured: data, text: JSON.stringify(data, null, 2) };
    }

    default:
      throw { code: -32601, message: `Unsupported tool '${tool.name}'.` };
  }
}

export function handleSingleJsonRpc(request: unknown, ctx: McpExecutionContext): JsonRpcResponse | null {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC Request object.' },
    };
  }

  const req = request as JsonRpcRequest;
  const id = req.id !== undefined ? req.id : null;
  const isNotification = req.id === undefined;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string' || !req.method.trim()) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 envelope.' },
    };
  }

  const params = asRecord(req.params);

  try {
    let result: unknown;
    switch (req.method) {
      case 'initialize': {
        result = {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
        };
        break;
      }
      case 'notifications/initialized':
      case 'initialized': {
        if (isNotification) return null;
        result = {};
        break;
      }
      case 'ping': {
        result = {};
        break;
      }
      case 'tools/list': {
        result = {
          tools: MCP_TOOLS.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        };
        break;
      }
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        if (!name) {
          throw { code: -32602, message: 'Invalid params: tools/call requires params.name.' };
        }
        const executed = executeMcpTool(ctx, name, params.arguments ?? {});
        result = {
          content: [{ type: 'text', text: executed.text }],
          structuredContent: executed.structured,
          isError: Boolean(executed.isError),
        };
        break;
      }
      case 'resources/list': {
        result = { resources: listMcpResources(ctx) };
        break;
      }
      case 'resources/read': {
        result = readMcpResource(ctx, params.uri);
        break;
      }
      default:
        throw { code: -32601, message: `Method not found: '${req.method}'.` };
    }

    if (isNotification) return null;
    return { jsonrpc: '2.0', id, result };
  } catch (err) {
    if (isNotification) return null;
    const rpcErr =
      err && typeof err === 'object' && 'code' in err && 'message' in err
        ? (err as { code: number; message: string; data?: unknown })
        : { code: -32603, message: err instanceof Error ? err.message : 'Internal MCP error.' };
    return {
      jsonrpc: '2.0',
      id,
      error: rpcErr,
    };
  }
}

export function handleMcpJsonRpc(
  payload: unknown,
  ctx: McpExecutionContext
): JsonRpcResponse | JsonRpcResponse[] | null {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Empty JSON-RPC batch request.' },
      };
    }
    const responses = payload
      .map((item) => handleSingleJsonRpc(item, ctx))
      .filter((item): item is JsonRpcResponse => item !== null);
    return responses.length > 0 ? responses : null;
  }
  return handleSingleJsonRpc(payload, ctx);
}
