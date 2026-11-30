import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { emitCodeBundle, sha256Hex } from '../../../compiler/index.ts';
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

export function createCodegenRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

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
