import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sha256Hex } from '../shared/hash.ts';
import type {
  ArchitectureProfile,
  BusinessManifest,
  FixtureFile,
  ProjectSettings,
} from './contracts.ts';
import { emitCsharpArtifacts, emitRunnableCsharpProjectFiles } from './emitters/csharp-emitter.ts';
import { emitElsaArtifacts } from './emitters/elsa-emitter.ts';
import { emitFrontendArtifacts, emitRunnableFrontendFiles } from './emitters/frontend-emitter.ts';
import { emitSeedSql, emitSqlDdl } from './emitters/sql-emitter.ts';
import { emitTestAndTraceArtifacts } from './emitters/tests-emitter.ts';
import { compileBusinessIr } from './ir-diff.ts';
import { buildAspireAppHostFiles, buildDeploymentScaffoldFiles } from './packager.ts';
import { checkConformance, compileGenerationPlan } from './planner.ts';
import { validateManifest } from './validator.ts';

export const ALLOWED_OSS_LICENSES = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);

export interface PlannedStageSpec {
  id: string;
  order: number;
  adapter: string;
  adapterVersion?: string;
  dependsOn: string[];
  ownership?: string;
  enabled?: boolean;
  declaredOutputs?: string[];
  inputs?: Record<string, unknown>;
}

export interface GenerationPlanSpec {
  schemaVersion: string;
  project: string;
  irDigest: string;
  planDigest: string;
  profileId: string;
  settings: ProjectSettings;
  stages: PlannedStageSpec[];
}

export interface GenerationStepContext {
  jobId: string;
  stage: PlannedStageSpec;
  stagingRoot: string;
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  sharedState: Map<string, unknown>;
}

export interface EmittedStageFile {
  relativePath: string;
  content: string;
  ownership: 'generated' | 'custom-owned' | 'scaffold' | 'report';
}

export interface GenerationStepResult {
  adapterId: string;
  adapterVersion: string;
  files: EmittedStageFile[];
  diagnostics?: string[];
  summary?: Record<string, unknown>;
}

export interface IGenerationAdapter {
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly license: string;
  readonly capabilities: ReadonlyArray<string>;
  executeAsync(context: GenerationStepContext, signal?: AbortSignal): Promise<GenerationStepResult>;
}

export interface CollectedArtifactDescriptor {
  relativePath: string;
  sha256: string;
  sizeBytes: number;
  ownership: EmittedStageFile['ownership'];
}

export interface GenerationDiffSummary {
  added: string[];
  modified: string[];
  unchanged: string[];
  removed: string[];
}

export interface GenerationExecutionResult {
  jobId: string;
  planDigest: string;
  executedStages: string[];
  artifacts: CollectedArtifactDescriptor[];
  diff: GenerationDiffSummary;
  files: Record<string, string>;
}

export class OrchestratorError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OrchestratorError';
    this.code = code;
  }
}

export function sanitizeProcessOutput(text: string): string {
  return text
    .replace(/gh[pousr]_[A-Za-z0-9_]{8,}/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/github_pat_[A-Za-z0-9_]{8,}/g, '[REDACTED_GITHUB_PAT]')
    .replace(/(password|secret|token|apikey|api_key|connectionstring)\s*[:=]\s*(['"]?)[^\s,'";]+\2/gi, '$1=$2[REDACTED]$2');
}

const ALLOWLISTED_COMMANDS: Record<string, { executable: string; defaultArgs?: string[] }> = {
  node: { executable: process.execPath },
  git: { executable: 'git' },
  python3: { executable: 'python3' },
  tsc: { executable: 'npx', defaultArgs: ['--no-install', 'tsc'] },
  vite: { executable: 'npx', defaultArgs: ['--no-install', 'vite'] },
  dotnet: { executable: 'dotnet' },
};

export interface ProcessRunOptions {
  allowedRoot?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
}

export interface ProcessRunResult {
  commandId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

export const ProcessRunner = {
  async runAsync(
    commandId: string,
    args: ReadonlyArray<string>,
    cwd: string,
    options: ProcessRunOptions = {}
  ): Promise<ProcessRunResult> {
    const spec = ALLOWLISTED_COMMANDS[commandId];
    if (!spec) {
      throw new OrchestratorError('DISALLOWED_COMMAND', `Command '${commandId}' is not in the ProcessRunner allowlist.`);
    }

    const resolvedCwd = path.resolve(cwd);
    if (options.allowedRoot) {
      const resolvedRoot = path.resolve(options.allowedRoot);
      const rel = path.relative(resolvedRoot, resolvedCwd);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new OrchestratorError(
          'CWD_ESCAPE_BLOCKED',
          `Working directory '${cwd}' escapes allowed workspace root '${options.allowedRoot}'.`
        );
      }
    }

    if (options.signal?.aborted) {
      throw new DOMException('ProcessRunner aborted before launch', 'AbortError');
    }

    const timeoutMs = options.timeoutMs ?? 30_000;
    const maxOutputBytes = options.maxOutputBytes ?? 256 * 1024;
    const fullArgs = [...(spec.defaultArgs ?? []), ...args];

    return new Promise<ProcessRunResult>((resolve, reject) => {
      const child = spawn(spec.executable, fullArgs, {
        cwd: resolvedCwd,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          ...(options.env ?? {}),
        },
      });

      let stdoutBuf = '';
      let stderrBuf = '';
      let totalBytes = 0;
      let truncated = false;
      let timedOut = false;
      let settled = false;

      const appendChunk = (chunk: Buffer, isErr: boolean) => {
        if (truncated) return;
        const remaining = maxOutputBytes - totalBytes;
        if (remaining <= 0) {
          truncated = true;
          return;
        }
        const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
        totalBytes += slice.length;
        if (chunk.length > remaining) truncated = true;
        const text = slice.toString('utf8');
        if (isErr) stderrBuf += text;
        else stdoutBuf += text;
      };

      child.stdout?.on('data', (d: Buffer) => appendChunk(d, false));
      child.stderr?.on('data', (d: Buffer) => appendChunk(d, true));

      const killChild = () => {
        if (!child.killed) {
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          setTimeout(() => {
            if (!child.killed) {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore
              }
            }
          }, 500).unref();
        }
      };

      const onAbort = () => {
        killChild();
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });

      const timer = setTimeout(() => {
        timedOut = true;
        killChild();
      }, timeoutMs);
      timer.unref();

      child.on('error', (err) => {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        if (options.signal?.aborted) {
          reject(new DOMException('Process aborted', 'AbortError'));
          return;
        }
        resolve({
          commandId,
          exitCode: code ?? -1,
          stdout: sanitizeProcessOutput(stdoutBuf),
          stderr: sanitizeProcessOutput(stderrBuf),
          truncated,
          timedOut,
        });
      });
    });
  },
};

export class GeneratorAdapterRegistry {
  private readonly adapters = new Map<string, IGenerationAdapter>();

  register(adapter: IGenerationAdapter): this {
    if (!ALLOWED_OSS_LICENSES.has(adapter.license)) {
      throw new OrchestratorError(
        'UNAPPROVED_ADAPTER_LICENSE',
        `Adapter '${adapter.adapterId}@${adapter.adapterVersion}' uses unapproved license '${adapter.license}'.`
      );
    }
    const key = `${adapter.adapterId}@${adapter.adapterVersion}`;
    if (this.adapters.has(key)) {
      throw new OrchestratorError('DUPLICATE_ADAPTER', `Adapter '${key}' is already registered.`);
    }
    this.adapters.set(key, adapter);
    return this;
  }

  resolve(adapterId: string, version = '1.0.0'): IGenerationAdapter {
    const key = `${adapterId}@${version}`;
    const found = this.adapters.get(key);
    if (!found) {
      throw new OrchestratorError(
        'MISSING_GENERATOR_ADAPTER',
        `Required generator adapter '${key}' is not registered or not approved.`
      );
    }
    return found;
  }

  list(): Array<{ adapterId: string; adapterVersion: string; license: string; capabilities: ReadonlyArray<string> }> {
    return [...this.adapters.values()]
      .map((a) => ({
        adapterId: a.adapterId,
        adapterVersion: a.adapterVersion,
        license: a.license,
        capabilities: a.capabilities,
      }))
      .sort((a, b) => `${a.adapterId}@${a.adapterVersion}`.localeCompare(`${b.adapterId}@${b.adapterVersion}`));
  }
}

export function assertSafeRelativeOutputPath(stagingRoot: string, relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/');
  if (
    !normalized ||
    path.isAbsolute(normalized) ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    normalized.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    throw new OrchestratorError('UNSAFE_OUTPUT_PATH', `Rejected unsafe output path '${relPath}'.`);
  }
  const resolvedRoot = path.resolve(stagingRoot);
  const resolvedTarget = path.resolve(resolvedRoot, normalized);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new OrchestratorError('PATH_TRAVERSAL_BLOCKED', `Output path '${relPath}' escapes staging workspace.`);
  }
  return resolvedTarget;
}

export const GenerationArtifactCollector = {
  async collect(
    stagingRoot: string,
    emitted: ReadonlyMap<string, EmittedStageFile>
  ): Promise<CollectedArtifactDescriptor[]> {
    const descriptors: CollectedArtifactDescriptor[] = [];
    const sortedPaths = [...emitted.keys()].sort((a, b) => a.localeCompare(b));

    for (const relPath of sortedPaths) {
      const file = emitted.get(relPath)!;
      const diskPath = assertSafeRelativeOutputPath(stagingRoot, relPath);
      const content = await fs.readFile(diskPath);
      descriptors.push({
        relativePath: relPath,
        sha256: sha256Hex(content),
        sizeBytes: content.byteLength,
        ownership: file.ownership,
      });
    }

    return descriptors;
  },
};

function topologicalSortStages(stages: ReadonlyArray<PlannedStageSpec>): PlannedStageSpec[] {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();

  for (const s of stages) {
    inDegree.set(s.id, 0);
    children.set(s.id, []);
  }
  for (const s of stages) {
    for (const dep of s.dependsOn ?? []) {
      if (!byId.has(dep)) {
        throw new OrchestratorError('MISSING_STAGE_DEPENDENCY', `Stage '${s.id}' depends on missing stage '${dep}'.`);
      }
      inDegree.set(s.id, (inDegree.get(s.id) ?? 0) + 1);
      children.get(dep)!.push(s.id);
    }
  }

  const ready = [...stages.filter((s) => (inDegree.get(s.id) ?? 0) === 0)].sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id)
  );
  const ordered: PlannedStageSpec[] = [];

  while (ready.length > 0) {
    const cur = ready.shift()!;
    ordered.push(cur);
    for (const childId of children.get(cur.id) ?? []) {
      const rem = (inDegree.get(childId) ?? 0) - 1;
      inDegree.set(childId, rem);
      if (rem === 0) {
        ready.push(byId.get(childId)!);
        ready.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
      }
    }
  }

  if (ordered.length !== stages.length) {
    throw new OrchestratorError('PLAN_DEPENDENCY_CYCLE', 'GenerationPlan contains a dependency cycle.');
  }
  return ordered;
}

export class GenerationOrchestrator {
  private readonly registry: GeneratorAdapterRegistry;

  constructor(registry: GeneratorAdapterRegistry) {
    this.registry = registry;
  }

  async executeAsync(
    plan: GenerationPlanSpec,
    inputs: {
      manifest: BusinessManifest;
      profile: ArchitectureProfile;
      settings: ProjectSettings;
      fixtures: FixtureFile | null;
      jobId?: string;
    },
    workspaces: {
      stagingBaseDir: string;
      targetRoot?: string;
      preserveCustomOwned?: boolean;
    },
    signal?: AbortSignal
  ): Promise<GenerationExecutionResult> {
    if (signal?.aborted) {
      throw new DOMException('GenerationOrchestrator aborted before start', 'AbortError');
    }

    // 1. Validate full plan + exact adapter resolution before touching any filesystem path
    const orderedStages = topologicalSortStages(plan.stages).filter((s) => s.enabled !== false);
    const resolvedAdapters = new Map<string, IGenerationAdapter>();
    for (const stage of orderedStages) {
      const adapter = this.registry.resolve(stage.adapter, stage.adapterVersion ?? '1.0.0');
      resolvedAdapters.set(stage.id, adapter);
    }

    const jobId = inputs.jobId || crypto.randomUUID();
    const jobStagingRoot = path.join(path.resolve(workspaces.stagingBaseDir), `run-${jobId}`);
    await fs.mkdir(jobStagingRoot, { recursive: true });

    const sharedState = new Map<string, unknown>();
    const emittedFiles = new Map<string, EmittedStageFile>();
    const executedStages: string[] = [];

    try {
      // 2. Execute each stage strictly in topological order inside isolated staging root
      for (const stage of orderedStages) {
        if (signal?.aborted) {
          throw new DOMException(`Generation cancelled before stage '${stage.id}'`, 'AbortError');
        }
        const adapter = resolvedAdapters.get(stage.id)!;
        const result = await adapter.executeAsync(
          {
            jobId,
            stage,
            stagingRoot: jobStagingRoot,
            manifest: inputs.manifest,
            profile: inputs.profile,
            settings: inputs.settings,
            fixtures: inputs.fixtures,
            sharedState,
          },
          signal
        );

        const declaredSet = stage.declaredOutputs ? new Set(stage.declaredOutputs.map((p) => p.replace(/\\/g, '/'))) : null;

        for (const file of result.files) {
          const normalizedPath = file.relativePath.replace(/\\/g, '/');
          if (declaredSet && !declaredSet.has(normalizedPath)) {
            throw new OrchestratorError(
              'UNDECLARED_STAGE_OUTPUT',
              `Stage '${stage.id}' emitted undeclared file '${normalizedPath}'.`
            );
          }
          const fullPath = assertSafeRelativeOutputPath(jobStagingRoot, normalizedPath);
          await fs.mkdir(path.dirname(fullPath), { recursive: true });
          await fs.writeFile(fullPath, file.content, 'utf8');
          emittedFiles.set(normalizedPath, { ...file, relativePath: normalizedPath });
        }

        // Verify staging root contains no rogue/undeclared files created directly by an adapter
        const actualOnDisk: string[] = [];
        const walk = async (dir: string) => {
          const ents = await fs.readdir(dir, { withFileTypes: true });
          for (const ent of ents) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) await walk(p);
            else actualOnDisk.push(path.relative(jobStagingRoot, p).replace(/\\/g, '/'));
          }
        };
        await walk(jobStagingRoot);
        for (const rel of actualOnDisk) {
          if (!emittedFiles.has(rel)) {
            throw new OrchestratorError(
              'UNDECLARED_DISK_OUTPUT',
              `Adapter '${adapter.adapterId}' wrote undeclared file '${rel}' outside stage outputs.`
            );
          }
        }

        executedStages.push(stage.id);
      }

      if (signal?.aborted) {
        throw new DOMException('Generation cancelled before publish', 'AbortError');
      }

      const collected = await GenerationArtifactCollector.collect(jobStagingRoot, emittedFiles);
      const preserveCustom = workspaces.preserveCustomOwned !== false;
      const diff: GenerationDiffSummary = { added: [], modified: [], unchanged: [], removed: [] };
      const finalFileMap: Record<string, string> = {};

      if (workspaces.targetRoot) {
        const targetRoot = path.resolve(workspaces.targetRoot);
        await fs.mkdir(targetRoot, { recursive: true });

        // Compute deterministic diff against previous targetRoot cleanly without modifying target yet
        for (const desc of collected) {
          const targetPath = assertSafeRelativeOutputPath(targetRoot, desc.relativePath);
          const stagedContent = emittedFiles.get(desc.relativePath)!.content;
          if (fsSync.existsSync(targetPath)) {
            const existing = await fs.readFile(targetPath, 'utf8');
            if (desc.ownership === 'custom-owned' && preserveCustom) {
              finalFileMap[desc.relativePath] = existing;
              diff.unchanged.push(desc.relativePath);
            } else if (sha256Hex(existing) === desc.sha256) {
              finalFileMap[desc.relativePath] = stagedContent;
              diff.unchanged.push(desc.relativePath);
            } else {
              finalFileMap[desc.relativePath] = stagedContent;
              diff.modified.push(desc.relativePath);
            }
          } else {
            finalFileMap[desc.relativePath] = stagedContent;
            diff.added.push(desc.relativePath);
          }
        }

        // Atomic two-phase commit to targetRoot (backup existing modified files, rollback on failure)
        const backups = new Map<string, string | null>();
        try {
          for (const relPath of [...diff.added, ...diff.modified]) {
            const targetPath = assertSafeRelativeOutputPath(targetRoot, relPath);
            if (fsSync.existsSync(targetPath)) {
              backups.set(relPath, await fs.readFile(targetPath, 'utf8'));
            } else {
              backups.set(relPath, null);
            }
          }
          for (const relPath of [...diff.added, ...diff.modified]) {
            const targetPath = assertSafeRelativeOutputPath(targetRoot, relPath);
            await fs.mkdir(path.dirname(targetPath), { recursive: true });
            await fs.writeFile(targetPath, finalFileMap[relPath], 'utf8');
          }
        } catch (writeErr) {
          for (const [relPath, prev] of backups.entries()) {
            const targetPath = assertSafeRelativeOutputPath(targetRoot, relPath);
            if (prev === null) {
              await fs.rm(targetPath, { force: true }).catch(() => {});
            } else {
              await fs.writeFile(targetPath, prev, 'utf8').catch(() => {});
            }
          }
          throw writeErr;
        }
      } else {
        for (const [k, f] of emittedFiles.entries()) {
          finalFileMap[k] = f.content;
          diff.added.push(k);
        }
      }

      return {
        jobId,
        planDigest: plan.planDigest,
        executedStages,
        artifacts: collected,
        diff,
        files: finalFileMap,
      };
    } finally {
      await fs.rm(jobStagingRoot, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export function createDefaultAdapterRegistry(
  profile: ArchitectureProfile,
  settings: ProjectSettings
): GeneratorAdapterRegistry {
  const registry = new GeneratorAdapterRegistry();

  registry.register({
    adapterId: 'BusinessManifestValidator',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['validate-manifest'],
    async executeAsync(ctx) {
      const validation = validateManifest(ctx.manifest);
      if (!validation.valid) {
        throw new OrchestratorError(
          'MANIFEST_VALIDATION_FAILED',
          `Manifest invalid: ${validation.errors.map((e) => e.message).join('; ')}`
        );
      }
      ctx.sharedState.set('validation', validation);
      return { adapterId: 'BusinessManifestValidator', adapterVersion: '1.0.0', files: [] };
    },
  });

  registry.register({
    adapterId: 'BusinessIrCompiler',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['compile-ir'],
    async executeAsync(ctx) {
      const ir = compileBusinessIr(ctx.manifest);
      ctx.sharedState.set('ir', ir);
      return {
        adapterId: 'BusinessIrCompiler',
        adapterVersion: '1.0.0',
        files: [
          {
            relativePath: 'reports/business-ir.json',
            content: JSON.stringify(ir, null, 2),
            ownership: 'report',
          },
        ],
      };
    },
  });

  registry.register({
    adapterId: 'NJsonSchemaModelEmitter',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['emit-models'],
    async executeAsync(ctx) {
      const csharp = emitCsharpArtifacts(ctx.manifest, ctx.profile);
      const frontend = emitFrontendArtifacts(ctx.manifest);
      ctx.sharedState.set('csharp', csharp);
      ctx.sharedState.set('frontend', frontend);
      const files: EmittedStageFile[] = [];
      if (ctx.settings.generateBackend) {
        files.push({
          relativePath: `backend/src/${ctx.manifest.project}/Models.g.cs`,
          content: csharp.csharpModels,
          ownership: 'generated',
        });
      }
      if (ctx.settings.generateFrontend) {
        files.push({
          relativePath: `frontend/src/generated/${ctx.manifest.project}.generated.ts`,
          content: frontend.typescriptModels,
          ownership: 'generated',
        });
      }
      return { adapterId: 'NJsonSchemaModelEmitter', adapterVersion: '1.0.0', files };
    },
  });

  registry.register({
    adapterId: `EfCore${settings.databaseProvider}Emitter`,
    adapterVersion: '1.0.0',
    license: 'Apache-2.0',
    capabilities: ['emit-persistence'],
    async executeAsync(ctx) {
      const ir = (ctx.sharedState.get('ir') as ReturnType<typeof compileBusinessIr>) ?? compileBusinessIr(ctx.manifest);
      const csharp = (ctx.sharedState.get('csharp') as ReturnType<typeof emitCsharpArtifacts>) ?? emitCsharpArtifacts(ctx.manifest, ctx.profile);
      const sqlDdl = emitSqlDdl(ctx.manifest, ctx.settings, ir.irDigest);
      const seedSql = emitSeedSql(ctx.manifest, ctx.fixtures);
      ctx.sharedState.set('sqlDdl', sqlDdl);
      return {
        adapterId: `EfCore${ctx.settings.databaseProvider}Emitter`,
        adapterVersion: '1.0.0',
        files: [
          { relativePath: `database/${ctx.manifest.project}.schema.sql`, content: sqlDdl, ownership: 'generated' },
          { relativePath: `database/${ctx.manifest.project}.seed.sql`, content: seedSql, ownership: 'generated' },
          { relativePath: `backend/src/${ctx.manifest.project}DbContext.g.cs`, content: csharp.csharpDbContext, ownership: 'generated' },
        ],
      };
    },
  });

  registry.register({
    adapterId: `${profile.applicationArchitecture}${profile.codeOrganization}Emitter`,
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['emit-backend-slices'],
    async executeAsync(ctx) {
      const csharp = (ctx.sharedState.get('csharp') as ReturnType<typeof emitCsharpArtifacts>) ?? emitCsharpArtifacts(ctx.manifest, ctx.profile);
      const runnable = emitRunnableCsharpProjectFiles(ctx.manifest, ctx.profile, ctx.settings.databaseProvider);
      const appHost = buildAspireAppHostFiles(ctx.manifest, ctx.profile, ctx.settings);
      const elsa = emitElsaArtifacts(ctx.manifest);
      ctx.sharedState.set('elsa', elsa);
      const files: EmittedStageFile[] = [
        { relativePath: `backend/src/${ctx.manifest.project}Endpoints.g.cs`, content: csharp.csharpEndpoints, ownership: 'generated' },
        { relativePath: `backend/src/${ctx.manifest.project}CustomExtensions.cs`, content: csharp.csharpCustomExtensions, ownership: 'custom-owned' },
        { relativePath: `backend/workflows/${ctx.manifest.project}.elsa.json`, content: elsa.elsaDefinitionsJson, ownership: 'generated' },
        ...Object.entries(runnable).map(([relativePath, content]) => ({
          relativePath,
          content,
          ownership: 'scaffold' as const,
        })),
        ...Object.entries(appHost).map(([relativePath, content]) => ({
          relativePath,
          content,
          ownership: 'scaffold' as const,
        })),
      ];
      return {
        adapterId: `${ctx.profile.applicationArchitecture}${ctx.profile.codeOrganization}Emitter`,
        adapterVersion: '1.0.0',
        files,
      };
    },
  });

  registry.register({
    adapterId: 'OpenApiNSwagEmitter',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['emit-openapi'],
    async executeAsync(ctx) {
      const frontend = (ctx.sharedState.get('frontend') as ReturnType<typeof emitFrontendArtifacts>) ?? emitFrontendArtifacts(ctx.manifest);
      return {
        adapterId: 'OpenApiNSwagEmitter',
        adapterVersion: '1.0.0',
        files: [{ relativePath: 'contracts/openapi.json', content: frontend.openApiJson, ownership: 'generated' }],
      };
    },
  });

  registry.register({
    adapterId: 'ReactRefineResourceEmitter',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['emit-frontend'],
    async executeAsync(ctx) {
      const frontend = (ctx.sharedState.get('frontend') as ReturnType<typeof emitFrontendArtifacts>) ?? emitFrontendArtifacts(ctx.manifest);
      const runnableFrontend = emitRunnableFrontendFiles(ctx.manifest);
      ctx.sharedState.set('runnableFrontend', runnableFrontend);
      return {
        adapterId: 'ReactRefineResourceEmitter',
        adapterVersion: '1.0.0',
        files: [
          ...Object.entries(runnableFrontend).map(([relativePath, content]) => ({
            relativePath,
            content,
            ownership: 'scaffold' as const,
          })),
          { relativePath: `frontend/src/generated/${ctx.manifest.project}.client.ts`, content: frontend.typescriptClient, ownership: 'generated' },
          { relativePath: `frontend/src/generated/${ctx.manifest.project}.resources.ts`, content: frontend.refineResources, ownership: 'generated' },
          { relativePath: `frontend/src/generated/extensionRegistry.ts`, content: frontend.extensionRegistryTs, ownership: 'generated' },
          { relativePath: `frontend/src/custom/overrides.ts`, content: frontend.customOverridesTs, ownership: 'custom-owned' },
          { relativePath: `frontend/src/generated/${ctx.manifest.project}.pages.tsx`, content: frontend.reactPages, ownership: 'generated' },
        ],
      };
    },
  });

  registry.register({
    adapterId: 'NUnitAcceptanceTestEmitter',
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['emit-tests'],
    async executeAsync(ctx) {
      const sqlDdl = (ctx.sharedState.get('sqlDdl') as string) ?? emitSqlDdl(ctx.manifest, ctx.settings, '0');
      const csharp = (ctx.sharedState.get('csharp') as ReturnType<typeof emitCsharpArtifacts>) ?? emitCsharpArtifacts(ctx.manifest, ctx.profile);
      const frontend = (ctx.sharedState.get('frontend') as ReturnType<typeof emitFrontendArtifacts>) ?? emitFrontendArtifacts(ctx.manifest);
      const tests = emitTestAndTraceArtifacts(ctx.manifest, {
        sqlDdl,
        csharpModels: csharp.csharpModels,
        csharpDbContext: csharp.csharpDbContext,
        csharpEndpoints: csharp.csharpEndpoints,
        csharpCustomExtensions: csharp.csharpCustomExtensions,
        typescriptModels: frontend.typescriptModels,
        typescriptClient: frontend.typescriptClient,
        reactPages: frontend.reactPages,
      });
      return {
        adapterId: 'NUnitAcceptanceTestEmitter',
        adapterVersion: '1.0.0',
        files: [
          { relativePath: `backend/tests/${ctx.manifest.project}AcceptanceTests.g.cs`, content: tests.nunitTests, ownership: 'generated' },
          { relativePath: `backend/tests/${ctx.manifest.project}IntegrationTests.g.cs`, content: tests.integrationTests, ownership: 'generated' },
          { relativePath: `frontend/tests/${ctx.manifest.project}.e2e.spec.ts`, content: tests.playwrightTests, ownership: 'generated' },
        ],
      };
    },
  });

  registry.register({
    adapterId: `${profile.applicationArchitecture}ConformanceGate`,
    adapterVersion: '1.0.0',
    license: 'MIT',
    capabilities: ['conformance-check'],
    async executeAsync(ctx) {
      const report = checkConformance(ctx.manifest, ctx.profile, ctx.settings);
      const ir = (ctx.sharedState.get('ir') as ReturnType<typeof compileBusinessIr>) ?? compileBusinessIr(ctx.manifest);
      const plan = compileGenerationPlan(ir, ctx.profile, ctx.settings);
      const deployFiles = buildDeploymentScaffoldFiles(ctx.manifest, ctx.profile, ctx.settings, ir.irDigest, plan.planDigest);
      return {
        adapterId: `${ctx.profile.applicationArchitecture}ConformanceGate`,
        adapterVersion: '1.0.0',
        files: [
          ...Object.entries(deployFiles).map(([relativePath, content]) => ({
            relativePath,
            content,
            ownership: 'scaffold' as const,
          })),
          {
            relativePath: 'manifest.json',
            content: JSON.stringify(ctx.manifest, null, 2),
            ownership: 'generated' as const,
          },
          {
            relativePath: 'reports/generation-plan.json',
            content: JSON.stringify(plan, null, 2),
            ownership: 'report' as const,
          },
          {
            relativePath: 'reports/conformance-report.json',
            content: JSON.stringify(report, null, 2),
            ownership: 'report' as const,
          },
        ],
      };
    },
  });

  return registry;
}
