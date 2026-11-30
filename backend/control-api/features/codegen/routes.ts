import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import {
  buildSourceTreePreview,
  buildStandaloneAppFiles,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  emitCodeBundle,
  exportStandaloneAppZip,
  OPERATOR_REGISTRY,
  sha256Hex,
  validateManifest,
} from '../../../compiler/index.ts';
import { AppError, GUID_PATTERN, SLUG_PATTERN } from '../../../shared/errors.ts';
import { DEFAULT_PROFILE, toJobResponse, toProjectSummary } from '../../domain/models.ts';
import type { AuthenticatedRequest, GenerationJobRecord } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import { buildJobArtifacts } from '../../infrastructure/job-artifacts.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const createJobBodySchema = z.object({
  manifestVersion: z.string().optional(),
  manifestSha256: z.string().optional(),
});

function assertSlug(raw: unknown): string {
  const projectId = String(raw ?? '');
  if (!SLUG_PATTERN.test(projectId)) {
    throw new AppError(400, 'Invalid project id.');
  }
  return projectId;
}

function safeZipFilename(projectId: string): string {
  const cleaned = projectId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${cleaned || 'application'}-standalone-app.zip`;
}

type PackageFileCategory = 'backend' | 'workflows' | 'frontend' | 'database' | 'tests' | 'infra' | 'reports';

function classifyPackageFile(relPath: string): PackageFileCategory {
  if (relPath.startsWith('backend/tests/') || relPath.startsWith('frontend/tests/')) return 'tests';
  if (relPath.startsWith('backend/workflows/') || relPath.includes('/Workflows/')) return 'workflows';
  if (relPath.startsWith('backend/')) return 'backend';
  if (relPath.startsWith('frontend/')) return 'frontend';
  if (relPath.startsWith('database/') || relPath.startsWith('contracts/')) return 'database';
  if (relPath.startsWith('reports/') || relPath === 'manifest.json') return 'reports';
  return 'infra';
}

export function createCodegenRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.get('/api/compiler/operators', auth.requireAuth('Viewer'), (_req: AuthenticatedRequest, res) => {
    res.json({ operators: OPERATOR_REGISTRY });
  });

  router.get('/api/projects/:projectId/source-tree', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const entries = buildSourceTreePreview(project.manifest, profile, project.settings);
    res.json({
      projectId: project.id,
      profileId: `${profile.id}@${profile.version}`,
      entries,
    });
  });

  router.get('/api/projects/:projectId/package-preview', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const fixtures = store.fixturesByProject.get(project.id) ?? null;

    const validation = validateManifest(project.manifest);
    const ir = compileBusinessIr(project.manifest);
    const plan = compileGenerationPlan(ir, profile, project.settings);
    const conformance = checkConformance(project.manifest, profile, project.settings);
    const sourceTree = buildSourceTreePreview(project.manifest, profile, project.settings);
    const treeMap = new Map(sourceTree.map((entry) => [entry.path, entry]));

    const fileMap = buildStandaloneAppFiles(project.manifest, project.settings, profile, fixtures);
    const categoryCounts: Record<PackageFileCategory, number> = {
      backend: 0,
      workflows: 0,
      frontend: 0,
      database: 0,
      tests: 0,
      infra: 0,
      reports: 0,
    };

    let totalBytes = 0;
    const files = Object.keys(fileMap)
      .sort((a, b) => a.localeCompare(b))
      .map((relPath) => {
        const content = fileMap[relPath];
        const sizeBytes = Buffer.byteLength(content, 'utf8');
        const category = classifyPackageFile(relPath);
        const treeEntry = treeMap.get(relPath);
        categoryCounts[category] += 1;
        totalBytes += sizeBytes;
        return {
          path: relPath,
          category,
          layer: treeEntry?.layer ?? category,
          ownership: treeEntry?.ownership ?? (relPath.endsWith('.g.cs') || relPath.includes('/generated/') ? 'generated' : 'scaffold'),
          sizeBytes,
          content,
        };
      });

    res.json({
      project: toProjectSummary(project),
      profile,
      settings: project.settings,
      manifestVersion: project.manifestVersion,
      manifestSha256: project.manifestSha256,
      validation,
      ir: { irDigest: ir.irDigest },
      plan,
      conformance,
      totalFiles: files.length,
      totalBytes,
      categoryCounts,
      files,
    });
  });

  router.get('/api/projects/:projectId/export.zip', auth.requireAuth('Viewer'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = assertSlug(req.params.projectId);
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }
      const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = store.fixturesByProject.get(project.id) ?? null;
      const zipBuffer = await exportStandaloneAppZip(project.manifest, project.settings, profile, fixtures);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeZipFilename(project.id)}"`);
      res.send(zipBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/projects/:projectId/codegen', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }
    const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const fixtures = store.fixturesByProject.get(project.id) ?? null;
    const bundle = emitCodeBundle(project.manifest, project.settings, profile, fixtures);
    res.json({
      project: toProjectSummary(project),
      profile,
      ...bundle,
    });
  });

  router.get('/api/projects/:projectId/jobs', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const jobs = store.listJobsByProject(req.auth!.workspaceId, projectId).map(toJobResponse);
    res.json(jobs);
  });

  router.post(
    '/api/projects/:projectId/generation-jobs',
    auth.requireAuth('Editor'),
    (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }

      const body = createJobBodySchema.parse(req.body ?? {});
      if (
        body.manifestVersion !== project.manifestVersion ||
        String(body.manifestSha256 ?? '').toLowerCase() !== project.manifestSha256
      ) {
        throw new AppError(422, 'Manifest version or digest does not match the current project artifact.');
      }

      const rawIdempotency = req.headers['idempotency-key'];
      if (typeof rawIdempotency !== 'string' || !rawIdempotency.trim() || rawIdempotency.trim().length > 200) {
        throw new AppError(400, 'A single Idempotency-Key header is required.');
      }
      const idempotencyKey = rawIdempotency.trim();
      const fingerprint = sha256Hex(`${project.id}\n${project.manifestVersion}\n${project.manifestSha256}`);

      const existingJob = store.getJobByIdempotencyKey(req.auth!.workspaceId, idempotencyKey);
      if (existingJob) {
        if (existingJob.requestFingerprint !== fingerprint) {
          throw new AppError(409, 'Idempotency-Key was already used for a different request.');
        }
        res.status(200).json(toJobResponse(existingJob));
        return;
      }

      const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = store.fixturesByProject.get(project.id) ?? null;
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
        artifacts: buildJobArtifacts(project, profile, fixtures, false),
      };

      store.insertJob(job);
      res.status(202).location(`/api/generation-jobs/${job.id}`).json(toJobResponse(job));
    }
  );

  router.get('/api/generation-jobs/:jobId', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const jobId = String(req.params.jobId ?? '');
    if (!GUID_PATTERN.test(jobId)) {
      res.status(404).end();
      return;
    }
    const job = store.getJobById(jobId, req.auth!.workspaceId);
    if (!job) {
      res.status(404).end();
      return;
    }
    res.json(toJobResponse(job));
  });

  router.get('/api/generation-jobs/:jobId/export.zip', auth.requireAuth('Viewer'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const jobId = String(req.params.jobId ?? '');
      if (!GUID_PATTERN.test(jobId)) {
        res.status(404).end();
        return;
      }
      const job = store.getJobById(jobId, req.auth!.workspaceId);
      if (!job) {
        res.status(404).end();
        return;
      }
      const project = store.getProject(req.auth!.workspaceId, job.projectId);
      if (!project) {
        res.status(404).end();
        return;
      }
      const manifestArt = job.artifacts.find((a) => a.relativePath === 'manifest.json');
      const manifest = manifestArt ? JSON.parse(manifestArt.content.toString('utf8')) : project.manifest;
      const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const fixtures = store.fixturesByProject.get(project.id) ?? null;
      const zipBuffer = await exportStandaloneAppZip(manifest, project.settings, profile, fixtures);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeZipFilename(project.id)}"`);
      res.send(zipBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/api/generation-jobs/:jobId/artifacts/:artifactId',
    auth.requireAuth('Viewer'),
    (req: AuthenticatedRequest, res) => {
      const jobId = String(req.params.jobId ?? '');
      const artifactId = String(req.params.artifactId ?? '');
      if (!GUID_PATTERN.test(jobId) || !GUID_PATTERN.test(artifactId)) {
        res.status(404).end();
        return;
      }
      const job = store.getJobById(jobId, req.auth!.workspaceId);
      if (!job) {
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
    }
  );

  router.get(
    '/api/generation-jobs/:jobId/artifacts/:artifactId/content',
    auth.requireAuth('Viewer'),
    (req: AuthenticatedRequest, res) => {
      const jobId = String(req.params.jobId ?? '');
      const artifactId = String(req.params.artifactId ?? '');
      if (!GUID_PATTERN.test(jobId) || !GUID_PATTERN.test(artifactId)) {
        res.status(404).end();
        return;
      }
      const job = store.getJobById(jobId, req.auth!.workspaceId);
      if (!job) {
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

  return router;
}
