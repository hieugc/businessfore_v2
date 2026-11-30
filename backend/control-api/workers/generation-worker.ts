import crypto from 'node:crypto';
import type { ArchitectureProfile, FixtureFile } from '../../compiler/contracts.ts';
import { DEFAULT_PROFILE } from '../domain/models.ts';
import type { GenerationJobRecord, ProjectRecord, StoredArtifact } from '../domain/models.ts';
import type { SqliteWorkspaceStore } from '../infrastructure/sqlite-store.ts';
import { executeBusinessApplicationGeneration } from './business-app-generation-executor.ts';

export const ACTIVITY_SOURCE_NAME = 'BusinessForge.GenerationWorker';

const ALLOWED_TRACE_ATTRIBUTES = new Set(['jobId', 'workspaceId', 'attempt', 'projectId', 'outcome']);

const SAFE_FAILURE_TEXT_BY_CODE: Record<string, string> = {
  AbortError: 'Generation execution cancelled by shutdown or lease loss.',
  Error: 'Generation execution failed; see internal trace correlation ID.',
  TypeError: 'Invalid generation input contract.',
  OrchestratorError: 'Generation pipeline failed safety or adapter validation.',
  FeatureRegistryError: 'Feature registry contract validation failed.',
  ExtensionBindingError: 'Extension slot binding check failed.',
  AppError: 'Generation persistence rejected by workspace fence or validation.',
};

export interface WorkerTraceSpan {
  activitySource: string;
  traceId: string;
  spanId: string;
  operation: 'GenerationWorker.ExecuteJob' | 'GenerationWorker.ClaimJob';
  status: 'Ok' | 'Error' | 'Cancelled';
  startedAt: string;
  endedAt: string;
  attributes: {
    jobId: string;
    workspaceId: string;
    attempt: number;
    projectId?: string;
    outcome?: string;
  };
}

export type GenerationJobExecutorFn = (
  job: GenerationJobRecord,
  project: ProjectRecord,
  profile: ArchitectureProfile,
  fixtures: FixtureFile | null,
  signal: AbortSignal
) => Promise<StoredArtifact[]>;

export interface GenerationWorkerOptions {
  workerId?: string;
  leaseDurationMs?: number;
  renewIntervalMs?: number;
  retryDelayMs?: number;
  executor?: GenerationJobExecutorFn;
}

export function sanitizeTraceAttributes(
  raw: Record<string, unknown>
): WorkerTraceSpan['attributes'] {
  const clean: Record<string, unknown> = {};
  for (const key of ALLOWED_TRACE_ATTRIBUTES) {
    if (raw[key] !== undefined) clean[key] = raw[key];
  }
  return clean as WorkerTraceSpan['attributes'];
}

export function safeFailureForError(err: unknown): { code: string; fixedSafeDetail: string } {
  const rawName = err instanceof Error && err.name ? err.name : 'Error';
  const safeCode = rawName.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) || 'Error';
  const fixedSafeDetail =
    SAFE_FAILURE_TEXT_BY_CODE[safeCode] ?? 'Generation execution failed; see internal trace correlation ID.';
  return { code: safeCode, fixedSafeDetail };
}

export class GenerationWorker {
  readonly workerId: string;
  private readonly store: SqliteWorkspaceStore;
  private readonly leaseDurationMs: number;
  private readonly renewIntervalMs: number;
  private readonly retryDelayMs: number;
  private readonly executor: GenerationJobExecutorFn;
  private readonly spans: WorkerTraceSpan[] = [];
  private readonly spanListeners = new Set<(span: WorkerTraceSpan) => void>();
  private loopController: AbortController | null = null;
  private loopPromise: Promise<void> | null = null;

  constructor(store: SqliteWorkspaceStore, options: GenerationWorkerOptions = {}) {
    this.store = store;
    this.workerId = options.workerId || `worker-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
    this.leaseDurationMs = options.leaseDurationMs ?? 30_000;
    this.renewIntervalMs = options.renewIntervalMs ?? Math.max(50, Math.floor(this.leaseDurationMs / 3));
    this.retryDelayMs = options.retryDelayMs ?? 0;
    this.executor = options.executor ?? this.defaultExecutor;
  }

  private defaultExecutor: GenerationJobExecutorFn = async (job, project, profile, fixtures, signal) => {
    return executeBusinessApplicationGeneration(job, project, profile, fixtures, signal);
  };

  onSpan(listener: (span: WorkerTraceSpan) => void): () => void {
    this.spanListeners.add(listener);
    return () => this.spanListeners.delete(listener);
  }

  getSpans(): ReadonlyArray<WorkerTraceSpan> {
    return [...this.spans];
  }

  private emitSpan(span: WorkerTraceSpan): void {
    const safeSpan: WorkerTraceSpan = {
      ...span,
      attributes: sanitizeTraceAttributes(span.attributes as unknown as Record<string, unknown>),
    };
    this.spans.push(safeSpan);
    if (this.spans.length > 500) this.spans.shift();
    for (const listener of this.spanListeners) {
      try {
        listener(safeSpan);
      } catch {
        // Ignore telemetry sink errors
      }
    }
  }

  async processNext(stoppingSignal?: AbortSignal, now = new Date()): Promise<{
    processed: boolean;
    job?: GenerationJobRecord;
    exhaustedJobIds: string[];
  }> {
    if (stoppingSignal?.aborted) {
      return { processed: false, exhaustedJobIds: [] };
    }

    const { claimed, exhaustedJobIds } = this.store.claimNextGenerationJob(
      this.workerId,
      this.leaseDurationMs,
      now
    );

    if (!claimed) {
      return { processed: false, exhaustedJobIds };
    }

    const startedAt = new Date().toISOString();
    const traceId = claimed.traceId || crypto.randomBytes(16).toString('hex');
    const spanId = crypto.randomBytes(8).toString('hex');

    const linked = new AbortController();
    const onStop = () => linked.abort(new DOMException('Worker shutdown', 'AbortError'));
    if (stoppingSignal?.aborted) onStop();
    else stoppingSignal?.addEventListener('abort', onStop, { once: true });

    let leaseLost = false;
    const renewTimer = setInterval(() => {
      try {
        const renewed = this.store.renewGenerationJobLease(
          claimed.id,
          this.workerId,
          claimed.attemptCount,
          this.leaseDurationMs
        );
        if (!renewed) {
          leaseLost = true;
          linked.abort(new DOMException('Lease lost', 'AbortError'));
        }
      } catch {
        leaseLost = true;
        linked.abort(new DOMException('Lease renewal failed', 'AbortError'));
      }
    }, this.renewIntervalMs);
    renewTimer.unref();

    let outcomeStatus: WorkerTraceSpan['status'] = 'Ok';
    let finalJob: GenerationJobRecord = claimed;

    try {
      const project = this.store.getProject(claimed.workspaceId, claimed.projectId);
      if (!project) {
        finalJob = this.store.failGenerationJob(
          claimed.id,
          this.workerId,
          claimed.attemptCount,
          'PROJECT_NOT_FOUND',
          'Pinned project was unavailable for generation.',
          this.retryDelayMs
        );
        outcomeStatus = 'Error';
        return { processed: true, job: finalJob, exhaustedJobIds };
      }

      const effectiveProfileId = claimed.pinnedProfileId || project.profileId;
      const profile = this.store.profilesById.get(effectiveProfileId) ?? DEFAULT_PROFILE;
      const fixtures = this.store.fixturesByProject.get(project.id) ?? null;

      // Use pinned manifest & settings snapshot matching job so post-queue mutations never leak
      let pinnedProject = claimed.pinnedSettings
        ? { ...project, profileId: effectiveProfileId, settings: claimed.pinnedSettings }
        : { ...project, profileId: effectiveProfileId };
      if (project.manifestSha256 !== claimed.manifestSha256) {
        const rev = this.store
          .listRevisions(claimed.workspaceId, project.id)
          .find((r) => r.digest === claimed.manifestSha256);
        if (rev) {
          pinnedProject = {
            ...pinnedProject,
            manifest: rev.canonicalSnapshot,
            manifestContent: JSON.stringify(rev.canonicalSnapshot, null, 2),
            manifestSha256: rev.digest,
          };
        }
      }

      const artifacts = await this.executor(claimed, pinnedProject, profile, fixtures, linked.signal);

      if (stoppingSignal?.aborted || leaseLost || linked.signal.aborted) {
        // Leave job Running until lease expires so another worker cleanly reclaims
        outcomeStatus = 'Cancelled';
        return { processed: true, job: claimed, exhaustedJobIds };
      }

      finalJob = this.store.completeGenerationJob(
        claimed.id,
        this.workerId,
        claimed.attemptCount,
        artifacts
      );
      outcomeStatus = 'Ok';
      return { processed: true, job: finalJob, exhaustedJobIds };
    } catch (err) {
      if (stoppingSignal?.aborted || leaseLost) {
        // Graceful shutdown: leave lease to expire naturally for recovery without marking Failed
        outcomeStatus = 'Cancelled';
        return { processed: true, job: claimed, exhaustedJobIds };
      }
      const { code, fixedSafeDetail } = safeFailureForError(err);
      outcomeStatus = 'Error';
      try {
        finalJob = this.store.failGenerationJob(
          claimed.id,
          this.workerId,
          claimed.attemptCount,
          code,
          fixedSafeDetail,
          this.retryDelayMs
        );
      } catch {
        // Stale owner/attempt was fenced cleanly by store
      }
      return { processed: true, job: finalJob, exhaustedJobIds };
    } finally {
      clearInterval(renewTimer);
      stoppingSignal?.removeEventListener('abort', onStop);
      this.emitSpan({
        activitySource: ACTIVITY_SOURCE_NAME,
        traceId,
        spanId,
        operation: 'GenerationWorker.ExecuteJob',
        status: outcomeStatus,
        startedAt,
        endedAt: new Date().toISOString(),
        attributes: {
          jobId: claimed.id,
          workspaceId: claimed.workspaceId,
          attempt: claimed.attemptCount,
          projectId: claimed.projectId,
          outcome: finalJob.status,
        },
      });
    }
  }

  start(pollIntervalMs = 250): void {
    if (this.loopPromise) return;
    this.loopController = new AbortController();
    const signal = this.loopController.signal;

    const runLoop = async () => {
      while (!signal.aborted) {
        const res = await this.processNext(signal);
        if (signal.aborted) break;
        if (!res.processed) {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, pollIntervalMs);
            t.unref();
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                resolve();
              },
              { once: true }
            );
          });
        }
      }
    };

    this.loopPromise = runLoop();
  }

  async stop(): Promise<void> {
    if (!this.loopController) return;
    this.loopController.abort();
    const p = this.loopPromise;
    this.loopPromise = null;
    this.loopController = null;
    if (p) await p;
  }
}
