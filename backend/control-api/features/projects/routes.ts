import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { compileBusinessIr, sha256Hex } from '../../../compiler/index.ts';
import type { BusinessManifest, ProjectSettings } from '../../../compiler/contracts.ts';
import { AppError, SLUG_PATTERN } from '../../../shared/errors.ts';
import {
  DEFAULT_PROFILE,
  defaultSettings,
  toProjectSummary,
  validateSettings,
} from '../../domain/models.ts';
import type { AuthenticatedRequest, ProjectRecord } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const createProjectSchema = z.object({
  slug: z.string().optional(),
  name: z.string().optional(),
  description: z.string().optional(),
});

const profileUpdateSchema = z.object({
  profileId: z.string().optional(),
});

const repositoryUpdateSchema = z.object({
  repositorySlug: z.string().optional(),
});

function assertSlug(raw: unknown): string {
  const projectId = String(raw ?? '');
  if (!SLUG_PATTERN.test(projectId)) {
    throw new AppError(400, 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.');
  }
  return projectId;
}

export function createProjectsRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.get('/api/architecture-profiles', auth.requireAuth('Viewer'), (_req, res) => {
    res.json(Array.from(store.profilesById.values()));
  });

  router.get('/api/projects', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projects = store.listProjects(req.auth!.workspaceId).map(toProjectSummary);
    res.json(projects);
  });

  router.get('/api/projects/:projectId', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    res.json(toProjectSummary(project));
  });

  router.post('/api/projects', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const body = createProjectSchema.parse(req.body ?? {});
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!slug || !SLUG_PATTERN.test(slug)) {
      throw new AppError(400, 'Project id must be a lowercase slug containing only letters, numbers and internal hyphens.');
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new AppError(400, 'Project name must contain 2–80 printable characters.');
    }
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 500) {
      throw new AppError(400, 'Project description cannot exceed 500 characters.');
    }

    if (store.getProject(req.auth!.workspaceId, slug)) {
      throw new AppError(409, `Project '${slug}' already exists.`);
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
      flows: [],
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

    const ir = compileBusinessIr(manifestObj);
    store.withTransaction(() => {
      store.insertProject(req.auth!.workspaceId, record);
      store.insertRevision({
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
      });
    });

    res.status(201).json(toProjectSummary(record));
  });

  router.get('/api/projects/:projectId/settings', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    res.json(project.settings);
  });

  router.put('/api/projects/:projectId/settings', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    try {
      project.settings = validateSettings((req.body ?? {}) as Partial<ProjectSettings>);
      store.updateProject(req.auth!.workspaceId, project);
      res.json(project.settings);
    } catch (err) {
      throw new AppError(400, err instanceof Error ? err.message : 'Invalid settings.');
    }
  });

  router.put('/api/projects/:projectId/profile', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      throw new AppError(400, 'Invalid project id.');
    }
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = profileUpdateSchema.parse(req.body ?? {});
    const profileId = String(body.profileId ?? '').trim();
    const profile = store.profilesById.get(profileId);
    if (!profile) {
      throw new AppError(400, `Architecture profile '${profileId}' does not exist in catalog.`);
    }
    project.profileId = profile.id;
    store.updateProject(req.auth!.workspaceId, project);
    res.json({ projectId: project.id, profile });
  });

  router.put('/api/projects/:projectId/repository', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      throw new AppError(400, 'Invalid project id.');
    }
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const body = repositoryUpdateSchema.parse(req.body ?? {});
    const repo = String(body.repositorySlug ?? '').trim();
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
      throw new AppError(400, 'Repository slug must follow owner/repo format.');
    }
    project.repositorySlug = repo;
    store.updateProject(req.auth!.workspaceId, project);
    res.json({ projectId: project.id, repositorySlug: project.repositorySlug, remoteMainSha: project.remoteMainSha });
  });

  return router;
}
