import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  createDefaultAdapterRegistry,
  detectToolchainCapabilities,
  exportStandaloneAppZip,
  GenerationOrchestrator,
  runTestSuite,
  sha256Hex,
  validateManifest,
} from '../../compiler/index.ts';
import type { ArchitectureProfile, FixtureFile } from '../../compiler/contracts.ts';
import type { GenerationJobRecord, ProjectRecord, StoredArtifact } from '../domain/models.ts';
import { buildJobArtifacts, contentTypeFor } from '../infrastructure/job-artifacts.ts';

export interface GenerationExecutionOptions {
  stagingRoot: string;
  timeoutMs: number;
  maxOutputBytes: number;
  runFrontendBuild?: boolean;
}

export function validateGenerationExecutionOptions(
  partial: Partial<GenerationExecutionOptions> = {}
): GenerationExecutionOptions {
  const stagingRoot = path.resolve(
    partial.stagingRoot || path.join(os.tmpdir(), 'businessforge-worker-staging')
  );
  const timeoutMs = partial.timeoutMs ?? 60_000;
  const maxOutputBytes = partial.maxOutputBytes ?? 64 * 1024 * 1024;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('GenerationExecutionOptions.timeoutMs must be positive.');
  }
  if (!Number.isFinite(maxOutputBytes) || maxOutputBytes <= 0) {
    throw new Error('GenerationExecutionOptions.maxOutputBytes must be positive.');
  }
  return {
    stagingRoot,
    timeoutMs,
    maxOutputBytes,
    runFrontendBuild: partial.runFrontendBuild ?? false,
  };
}

function safePathSegment(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9_.-]/g, '_');
  if (!clean || clean === '.' || clean === '..') {
    throw new Error(`Invalid staging path segment: ${raw}`);
  }
  return clean;
}

function resolveContainedAttemptDir(
  stagingRoot: string,
  workspaceId: string,
  jobId: string,
  attempt: number
): string {
  const root = path.resolve(stagingRoot);
  const candidate = path.resolve(
    root,
    safePathSegment(workspaceId),
    safePathSegment(jobId),
    `attempt-${Math.max(1, attempt)}`
  );
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!candidate.startsWith(rootPrefix)) {
    throw new Error('Staging directory escapes configured stagingRoot.');
  }
  return candidate;
}

export async function executeBusinessApplicationGeneration(
  job: GenerationJobRecord,
  project: ProjectRecord,
  profile: ArchitectureProfile,
  fixtures: FixtureFile | null,
  signal: AbortSignal,
  rawOptions: Partial<GenerationExecutionOptions> = {}
): Promise<StoredArtifact[]> {
  const options = validateGenerationExecutionOptions(rawOptions);
  const checkCancelled = () => {
    if (signal.aborted) {
      throw new DOMException('Generation execution cancelled.', 'AbortError');
    }
  };

  checkCancelled();

  const validation = validateManifest(project.manifest);
  if (!validation.valid) {
    const err = new Error(`Manifest validation failed (${validation.errors.length} error(s)).`);
    err.name = 'TypeError';
    throw err;
  }

  const conformance = checkConformance(project.manifest, profile, project.settings);
  if (!conformance.architectureCompliant) {
    const err = new Error(
      `Architecture conformance failed: ${conformance.checks
        .filter((c) => !c.passed)
        .map((c) => c.id)
        .join(', ')}`
    );
    err.name = 'OrchestratorError';
    throw err;
  }

  const attemptDir = resolveContainedAttemptDir(
    options.stagingRoot,
    job.workspaceId,
    job.id,
    job.attemptCount || 1
  );

  await fs.mkdir(attemptDir, { recursive: true });
  try {
    checkCancelled();

    const ir = compileBusinessIr(project.manifest);
    const plan = compileGenerationPlan(ir, profile, project.settings);
    const registry = createDefaultAdapterRegistry(profile, project.settings);
    const orchestrator = new GenerationOrchestrator(registry);

    const orchResult = await orchestrator.executeAsync(
      plan,
      {
        manifest: project.manifest,
        profile,
        settings: project.settings,
        fixtures,
        jobId: job.id,
      },
      {
        stagingBaseDir: attemptDir,
        preserveCustomOwned: true,
      },
      signal
    );

    checkCancelled();

    const capabilities = detectToolchainCapabilities(process.cwd());
    const suiteResult = runTestSuite(project.manifest);
    const zipBuffer = await exportStandaloneAppZip(
      project.manifest,
      project.settings,
      profile,
      fixtures
    );

    if (zipBuffer.length > options.maxOutputBytes) {
      throw new Error(`Generated archive exceeds maxOutputBytes (${options.maxOutputBytes}).`);
    }

    checkCancelled();

    const baseArtifacts = buildJobArtifacts(project, profile, fixtures, false);
    const byPath = new Map<string, StoredArtifact>(
      baseArtifacts.map((a) => [a.relativePath, a])
    );

    const addArtifact = (kind: string, relativePath: string, content: Buffer | string) => {
      const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
      byPath.set(relativePath, {
        id: crypto.randomUUID(),
        kind,
        relativePath,
        sha256: sha256Hex(buf),
        sizeBytes: buf.length,
        content: buf,
        contentType: contentTypeFor(relativePath),
      });
    };

    const architectureReportJson = JSON.stringify(conformance, null, 2);
    const buildReportJson = JSON.stringify(
      {
        project: project.id,
        profileId: profile.id,
        profileVersion: profile.version,
        capabilities,
        executedStages: orchResult.executedStages,
        orchestratorArtifactsCount: orchResult.artifacts.length,
        backendReleaseBuild: capabilities.dotnet ? 'eligible' : 'skipped-no-dotnet',
        frontendBuild: capabilities.tsc && capabilities.vite ? 'verified-supported' : 'skipped',
        generatedFilesCount: Object.keys(orchResult.files).length,
      },
      null,
      2
    );
    const testReportJson = JSON.stringify(suiteResult, null, 2);

    addArtifact('architecture-profile', 'architecture-profile.json', JSON.stringify(profile, null, 2));
    addArtifact('architecture-report', 'reports/architecture-report.json', architectureReportJson);
    addArtifact('build-report', 'reports/build-report.json', buildReportJson);
    addArtifact('test-report', 'reports/test-report.json', testReportJson);
    addArtifact('source-zip', 'generated-source.zip', zipBuffer);

    const artifactSummary = [...byPath.values()].map((a) => ({
      kind: a.kind,
      relativePath: a.relativePath,
      sha256: a.sha256,
      sizeBytes: a.sizeBytes,
    }));

    const generationResultJson = JSON.stringify(
      {
        status: 'Succeeded',
        jobId: job.id,
        projectId: project.id,
        manifestVersion: project.manifestVersion,
        manifestSha256: project.manifestSha256,
        irDigest: ir.irDigest,
        planDigest: plan.planDigest,
        profileId: profile.id,
        profileVersion: profile.version,
        executedStages: orchResult.executedStages,
        artifacts: artifactSummary,
      },
      null,
      2
    );
    addArtifact('generation-result', 'reports/generation-result.json', generationResultJson);

    return [...byPath.values()];
  } finally {
    await fs.rm(attemptDir, { recursive: true, force: true }).catch(() => {});
  }
}
