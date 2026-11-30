import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  analyzeExecutionGraph,
  compileBusinessIr,
  diffManifests,
  sha256Hex,
  validateManifest,
} from '../../../compiler/index.ts';
import type { BusinessManifest } from '../../../compiler/contracts.ts';
import { AppError, SLUG_PATTERN } from '../../../shared/errors.ts';
import { DEFAULT_PROFILE, toProjectSummary } from '../../domain/models.ts';
import type { AuthenticatedRequest, ProjectRevision } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const createRevisionSchema = z.object({
  baseRevisionId: z.string().nullable().optional(),
  canonicalSnapshot: z.record(z.string(), z.unknown()).optional(),
  digest: z.string().optional(),
});

function assertSlug(raw: unknown): string {
  const projectId = String(raw ?? '');
  if (!SLUG_PATTERN.test(projectId)) {
    throw new AppError(400, 'Invalid project id.');
  }
  return projectId;
}

export function createManifestsRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.get('/api/projects/:projectId/manifest', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const validation = validateManifest(project.manifest);
    const ir = compileBusinessIr(project.manifest);
    const executionGraph = analyzeExecutionGraph(project.manifest);
    const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const fixtures = store.fixturesByProject.get(project.id) ?? null;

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

  router.put('/api/projects/:projectId/manifest', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = (req.body ?? {}) as { manifest?: BusinessManifest; summary?: string; repositorySlug?: string };
    const incoming = body.manifest;
    if (!incoming || typeof incoming !== 'object') {
      throw new AppError(400, 'Request body must include a manifest object.');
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
      flows: incoming.flows ?? [],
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
    const revs = store.listRevisions(req.auth!.workspaceId, projectId);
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

    store.withTransaction(() => {
      store.updateProject(req.auth!.workspaceId, project);
      store.insertRevision(newRev);
    });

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

  router.get('/api/projects/:projectId/revisions', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = store.listRevisions(req.auth!.workspaceId, projectId);
    res.json([...list].reverse());
  });

  router.get('/api/projects/:projectId/revisions/head', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = store.listRevisions(req.auth!.workspaceId, projectId);
    if (list.length === 0) {
      res.status(204).end();
      return;
    }
    res.json(list[list.length - 1]);
  });

  router.post('/api/projects/:projectId/revisions', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = createRevisionSchema.parse(req.body ?? {});
    const list = store.listRevisions(req.auth!.workspaceId, projectId);
    const currentHead = list.length > 0 ? list[list.length - 1].id : null;
    if ((body.baseRevisionId ?? null) !== currentHead) {
      throw new AppError(409, 'Base revision does not match current head.', 'REVISION_CONFLICT');
    }
    if (!body.digest || typeof body.digest !== 'string') {
      throw new AppError(400, 'Revision digest is required.');
    }
    const revision: ProjectRevision = {
      id: crypto.randomUUID(),
      workspaceId: req.auth!.workspaceId,
      projectId,
      revisionNumber: list.length + 1,
      baseRevisionId: currentHead,
      canonicalSnapshot: (body.canonicalSnapshot as unknown as BusinessManifest) ?? structuredClone(project.manifest),
      digest: body.digest,
      summary: 'Manual revision commit',
      createdAt: new Date().toISOString(),
      createdBy: req.auth!.userName,
    };
    store.insertRevision(revision);
    res.status(201).json(revision);
  });

  router.post(
    '/api/projects/:projectId/revisions/:revisionNumber/restore',
    auth.requireAuth('Editor'),
    (req: AuthenticatedRequest, res) => {
      const projectId = String(req.params.projectId ?? '');
      const revNum = Number(req.params.revisionNumber);
      if (!SLUG_PATTERN.test(projectId) || !Number.isInteger(revNum) || revNum < 1) {
        throw new AppError(400, 'Invalid project id or revision number.');
      }
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }
      const revs = store.listRevisions(req.auth!.workspaceId, projectId);
      const target = revs.find((r) => r.revisionNumber === revNum);
      if (!target) {
        throw new AppError(404, `Revision #${revNum} not found.`);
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

      store.withTransaction(() => {
        store.updateProject(req.auth!.workspaceId, project);
        store.insertRevision(newRev);
      });

      res.json({ revision: newRev, manifest: restored });
    }
  );

  router.get('/api/projects/:projectId/diff', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const list = store.listRevisions(req.auth!.workspaceId, projectId);
    if (list.length === 0) {
      throw new AppError(404, 'No revisions found.');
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
      throw new AppError(404, 'Requested revision not found.');
    }

    const diff = diffManifests(fromRev.canonicalSnapshot, toRev.canonicalSnapshot);
    res.json({
      fromRevision: { id: fromRev.id, revisionNumber: fromRev.revisionNumber, digest: fromRev.digest },
      toRevision: { id: toRev.id, revisionNumber: toRev.revisionNumber, digest: toRev.digest },
      ...diff,
    });
  });

  return router;
}
