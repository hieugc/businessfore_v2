import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  detectToolchainCapabilities,
  diffManifests,
  runTestSuite,
  sha256Hex,
  TestProfileRunner,
} from '../../../compiler/index.ts';
import { AppError, SLUG_PATTERN } from '../../../shared/errors.ts';
import { DEFAULT_PROFILE } from '../../domain/models.ts';
import type { AuthenticatedRequest } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';
import {
  GenerationAuditWriter,
  InstallationConnectionService,
  RepositoryBindingService,
} from '../../github/github-service.ts';

const publishSchema = z.object({
  expectedBaseSha: z.string().optional(),
  migrationApproved: z.boolean().optional(),
  approvedSqlSha256: z.string().optional(),
});

const testProfileSchema = z.object({
  profile: z.enum(['unit', 'integration', 'e2e', 'regression', 'release']).default('unit'),
});

const bindInstallationSchema = z.object({
  installationId: z.string().min(1),
  accountLogin: z.string().min(1),
  allowedRepositories: z.array(z.string()).default([]),
  secretRef: z.string().min(1),
});

const bindRepoSchema = z.object({
  installationId: z.string().min(1),
  repositorySlug: z.string().min(3),
  repositoryId: z.string().optional(),
  expectedVersion: z.number().int().positive().optional(),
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
  const installations = new InstallationConnectionService(store);
  const repoBindings = new RepositoryBindingService(store, installations);
  const audits = new GenerationAuditWriter(store);

  router.post(
    '/api/projects/:projectId/test-profiles/run',
    auth.requireAuth('Viewer'),
    async (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }
      const parsed = testProfileSchema.parse(req.body ?? {});
      const profile = store.profilesById.get(project.profileId) ?? DEFAULT_PROFILE;
      const capabilities = detectToolchainCapabilities(process.cwd());
      const plan = TestProfileRunner.resolve(parsed.profile, capabilities, {
        sha: project.manifestSha256.slice(0, 12),
        manifest: project.manifest,
        architectureProfile: profile,
        settings: project.settings,
      });

      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) controller.abort();
      });

      const report = await TestProfileRunner.runAsync(plan, controller.signal);
      res.json(report);
    }
  );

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
        migrationDiff: latestDiff
          ? {
              overallSafety: latestDiff.overallSafety,
              upSqlSha256: latestDiff.upSqlSha256,
              downSqlSha256: latestDiff.downSqlSha256,
              requiresApproval: latestDiff.overallSafety === 'Destructive',
              canApply: false,
            }
          : null,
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
    if (body.approvedSqlSha256 && latestDiff && body.approvedSqlSha256.trim().toLowerCase() !== latestDiff.upSqlSha256) {
      res.status(422).json({
        code: 'MIGRATION_SQL_DIGEST_MISMATCH',
        error: 'Migration SQL changed after approval digest was captured; re-review and re-approve before publishing.',
        expectedSqlSha256: latestDiff.upSqlSha256,
        providedSqlSha256: body.approvedSqlSha256,
      });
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
    store.updateProject(req.auth!.workspaceId, project);

    res.status(201).json({
      published: true,
      repositorySlug: project.repositorySlug,
      remoteMainSha: project.remoteMainSha,
      entry,
      publicationHistory: project.publicationHistory,
    });
  });

  router.get('/api/github/installations', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    res.json(installations.listInstallations(req.auth!.workspaceId));
  });

  router.post('/api/github/installations', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const body = bindInstallationSchema.parse(req.body ?? {});
    const summary = installations.bindInstallation({
      workspaceId: req.auth!.workspaceId,
      installationId: body.installationId,
      accountLogin: body.accountLogin,
      allowedRepositories: body.allowedRepositories,
      secretRef: body.secretRef,
    });
    res.status(201).json(summary);
  });

  router.post(
    '/api/github/installations/:installationId/revoke',
    auth.requireAuth('Admin'),
    (req: AuthenticatedRequest, res) => {
      const summary = installations.revokeInstallation(
        req.auth!.workspaceId,
        String(req.params.installationId ?? '')
      );
      res.json(summary);
    }
  );

  router.get(
    '/api/projects/:projectId/repository-binding',
    auth.requireAuth('Viewer'),
    (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const target = repoBindings.resolveTarget(req.auth!.workspaceId, projectId);
      res.json(target);
    }
  );

  router.put(
    '/api/projects/:projectId/repository-binding',
    auth.requireAuth('Editor'),
    (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const body = bindRepoSchema.parse(req.body ?? {});
      const binding = repoBindings.bindRepository({
        workspaceId: req.auth!.workspaceId,
        projectId,
        installationId: body.installationId,
        repositorySlug: body.repositorySlug,
        repositoryId: body.repositoryId,
        expectedVersion: body.expectedVersion,
      });
      res.json(binding);
    }
  );

  router.get(
    '/api/projects/:projectId/audits/:generationId',
    auth.requireAuth('Viewer'),
    (req: AuthenticatedRequest, res) => {
      const projectId = assertSlug(req.params.projectId);
      const project = store.getProject(req.auth!.workspaceId, projectId);
      if (!project) {
        res.status(404).end();
        return;
      }
      const rec = audits.getByGenerationId(
        req.auth!.workspaceId,
        String(req.params.generationId ?? '')
      );
      if (!rec || rec.projectId !== projectId) {
        res.status(404).end();
        return;
      }
      res.json(rec);
    }
  );

  return router;
}
