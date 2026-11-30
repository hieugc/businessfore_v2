import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  diffManifests,
  runTestSuite,
  sha256Hex,
} from '../../../compiler/index.ts';
import { AppError, SLUG_PATTERN } from '../../../shared/errors.ts';
import { DEFAULT_PROFILE } from '../../domain/models.ts';
import type { AuthenticatedRequest } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const publishSchema = z.object({
  expectedBaseSha: z.string().optional(),
  migrationApproved: z.boolean().optional(),
});

function assertSlug(raw: unknown): string {
  const projectId = String(raw ?? '');
  if (!SLUG_PATTERN.test(projectId)) {
    throw new AppError(400, 'Invalid project id.');
  }
  return projectId;
}

export function createPublicationRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.post(
    '/api/projects/:projectId/publication-preview',
    auth.requireAuth('Editor'),
    (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }

      const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const ir = compileBusinessIr(project.manifest);
      const plan = compileGenerationPlan(ir, profile, project.settings);
      const conformance = checkConformance(project.manifest, profile, project.settings);
      const suite = runTestSuite(project.manifest);
      const revs = store.listRevisions(req.auth!.workspaceId, projectId);
      const latestDiff =
        revs.length > 1
          ? diffManifests(revs[revs.length - 2].canonicalSnapshot, revs[revs.length - 1].canonicalSnapshot)
          : null;

      const qualityGates = [
        {
          gate: 'Manifest Schema & Cross-References',
          passed: conformance.errors.length === 0,
          detail: `${conformance.errors.length} errors, ${conformance.warnings.length} warnings`,
        },
        {
          gate: 'Architecture Conformance',
          passed: conformance.architectureCompliant,
          detail: `${conformance.checks.filter((c) => c.passed).length}/${conformance.checks.length} CleanArchitecture rules passed`,
        },
        {
          gate: 'Rule & Workflow Acceptance Suite',
          passed: suite.allPassed,
          detail: `${suite.passedTests}/${suite.totalTests} cases passed`,
        },
        {
          gate: 'Migration Safety Review',
          passed: latestDiff?.overallSafety !== 'Destructive',
          detail: latestDiff ? `Latest revision classified ${latestDiff.overallSafety}` : 'Initial baseline (Safe)',
        },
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
    }
  );

  router.post('/api/projects/:projectId/publish', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = assertSlug(req.params.projectId);
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = publishSchema.parse(req.body ?? {});
    const expectedBaseSha = String(body.expectedBaseSha ?? '').trim();
    if (!expectedBaseSha || expectedBaseSha !== project.remoteMainSha) {
      res.status(409).json({
        code: 'FAST_FORWARD_CONFLICT',
        error: `Fast-forward rejected: remote main is at ${project.remoteMainSha}, expected ${expectedBaseSha || 'none'}. Fetch latest main and re-run preview.`,
        remoteMainSha: project.remoteMainSha,
      });
      return;
    }

    const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
    const ir = compileBusinessIr(project.manifest);
    const plan = compileGenerationPlan(ir, profile, project.settings);
    const conformance = checkConformance(project.manifest, profile, project.settings);
    const suite = runTestSuite(project.manifest);
    const revs = store.listRevisions(req.auth!.workspaceId, projectId);
    const latestDiff =
      revs.length > 1
        ? diffManifests(revs[revs.length - 2].canonicalSnapshot, revs[revs.length - 1].canonicalSnapshot)
        : null;

    if (!conformance.architectureCompliant || !suite.allPassed) {
      throw new AppError(
        422,
        'Quality gates failed: architecture conformance and acceptance suite must pass before publish.'
      );
    }
    if (latestDiff?.overallSafety === 'Destructive' && !body.migrationApproved) {
      throw new AppError(422, 'Destructive schema migration requires explicit approval before publishing to main.');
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
    store.updateProject(req.auth!.workspaceId, project);

    res.status(201).json({
      published: true,
      repositorySlug: project.repositorySlug,
      remoteMainSha: project.remoteMainSha,
      entry,
      publicationHistory: project.publicationHistory,
    });
  });

  return router;
}
