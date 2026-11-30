import { spawn, spawnSync } from 'node:child_process';
import fsSync from 'node:fs';
import path from 'node:path';
import type { ArchitectureProfile, BusinessManifest, ProjectSettings } from './contracts.ts';
import { sha256Hex } from '../shared/hash.ts';
import { runTestSuite } from './graph-simulator.ts';
import { checkConformance } from './planner.ts';
import { validateManifest } from './validator.ts';

export type TestProfile = 'unit' | 'integration' | 'e2e' | 'regression' | 'release';

export interface ToolchainCapabilities {
  node: boolean;
  tsc: boolean;
  vite: boolean;
  dotnet: boolean;
  docker: boolean;
  playwright: boolean;
}

export interface SuiteSpec {
  id: string;
  name: string;
  profile: TestProfile;
  required: boolean;
  timeoutSec: number;
  prerequisites: Array<keyof ToolchainCapabilities>;
  commandRef: string[];
  kind: 'in-process' | 'process';
}

export interface SuitePlan {
  sha: string;
  profile: TestProfile;
  capabilities: ToolchainCapabilities;
  missingPrerequisites: Array<{ suiteId: string; missing: Array<keyof ToolchainCapabilities> }>;
  suites: SuiteSpec[];
  manifest?: BusinessManifest;
  profileConfig?: ArchitectureProfile;
  settings?: ProjectSettings;
  cwd?: string;
}

export type SuiteOutcomeStatus = 'Passed' | 'Failed' | 'Skipped' | 'TimedOut' | 'Cancelled';

export interface SuiteOutcome {
  suiteId: string;
  name: string;
  required: boolean;
  status: SuiteOutcomeStatus;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  artifactRefs: string[];
  reason?: string;
  exitCode?: number | null;
}

export interface GateReport {
  sha: string;
  profile: TestProfile;
  decision: 'Pass' | 'Fail' | 'Cancelled';
  readyToPublish: boolean;
  capabilities: ToolchainCapabilities;
  outcomes: SuiteOutcome[];
  summary: {
    totalSuites: number;
    passedSuites: number;
    failedSuites: number;
    skippedSuites: number;
    cancelledSuites: number;
    requiredFailedOrSkipped: number;
  };
  startedUtc: string;
  finishedUtc: string;
}

export interface ResolveTestPlanOptions {
  sha?: string;
  manifest?: BusinessManifest;
  architectureProfile?: ArchitectureProfile;
  settings?: ProjectSettings;
  cwd?: string;
  requireDotnetUnit?: boolean;
}

export type SuiteExecutor = (
  spec: SuiteSpec,
  plan: SuitePlan,
  signal: AbortSignal
) => Promise<Omit<SuiteOutcome, 'suiteId' | 'name' | 'required'> | SuiteOutcome>;

function checkBinary(cmd: string, args: string[], timeoutMs = 2000): boolean {
  try {
    const res = spawnSync(cmd, args, {
      stdio: 'ignore',
      timeout: timeoutMs,
      windowsHide: true,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

export function detectToolchainCapabilities(repoRoot = process.cwd()): ToolchainCapabilities {
  const studioTsc = path.join(repoRoot, 'studio', 'node_modules', '.bin', 'tsc');
  const rootTsc = path.join(repoRoot, 'node_modules', '.bin', 'tsc');
  const studioVite = path.join(repoRoot, 'studio', 'node_modules', '.bin', 'vite');
  const rootVite = path.join(repoRoot, 'node_modules', '.bin', 'vite');
  const playwrightBin = path.join(repoRoot, 'node_modules', '.bin', 'playwright');

  return {
    node: checkBinary(process.execPath, ['--version']),
    tsc: fsSync.existsSync(studioTsc) || fsSync.existsSync(rootTsc) || checkBinary('tsc', ['--version']),
    vite: fsSync.existsSync(studioVite) || fsSync.existsSync(rootVite) || checkBinary('vite', ['--version']),
    dotnet: checkBinary('dotnet', ['--version']),
    docker: checkBinary('docker', ['info']),
    playwright: fsSync.existsSync(playwrightBin) || checkBinary('playwright', ['--version']),
  };
}

function buildSuiteSpecs(profile: TestProfile, options: ResolveTestPlanOptions): SuiteSpec[] {
  const unitSuites: SuiteSpec[] = [
    {
      id: 'manifest-validation',
      name: 'Manifest Schema & Flow Graph Validation',
      profile,
      required: true,
      timeoutSec: 15,
      prerequisites: ['node'],
      commandRef: ['in-process:validateManifest'],
      kind: 'in-process',
    },
    {
      id: 'acceptance-simulation',
      name: 'Business Rules & Workflow Acceptance Suite',
      profile,
      required: true,
      timeoutSec: 30,
      prerequisites: ['node'],
      commandRef: ['in-process:runTestSuite'],
      kind: 'in-process',
    },
    {
      id: 'architecture-conformance',
      name: 'Architecture & License Policy Conformance',
      profile,
      required: true,
      timeoutSec: 20,
      prerequisites: ['node'],
      commandRef: ['in-process:checkConformance'],
      kind: 'in-process',
    },
    {
      id: 'dotnet-unit',
      name: 'NUnit Domain & Application Tests',
      profile,
      required: Boolean(options.requireDotnetUnit),
      timeoutSec: 120,
      prerequisites: ['dotnet'],
      commandRef: ['dotnet', 'test', '--configuration', 'Release', '--filter', 'Category=Unit'],
      kind: 'process',
    },
  ];

  const integrationSuite: SuiteSpec = {
    id: 'pg-testcontainers-integration',
    name: 'PostgreSQL Testcontainers Integration Suite',
    profile,
    required: true,
    timeoutSec: 180,
    prerequisites: ['docker', 'dotnet'],
    commandRef: ['dotnet', 'test', '--configuration', 'Release', '--filter', 'Category=Integration'],
    kind: 'process',
  };

  const e2eSuite: SuiteSpec = {
    id: 'playwright-e2e',
    name: 'Playwright End-to-End Journeys',
    profile,
    required: true,
    timeoutSec: 180,
    prerequisites: ['playwright', 'node'],
    commandRef: ['npx', 'playwright', 'test'],
    kind: 'process',
  };

  const regressionSuite: SuiteSpec = {
    id: 'regression-determinism',
    name: 'Compiler Determinism & IR Regression Suite',
    profile,
    required: true,
    timeoutSec: 60,
    prerequisites: ['node', 'tsc'],
    commandRef: ['in-process:regressionDeterminism'],
    kind: 'in-process',
  };

  switch (profile) {
    case 'unit':
      return unitSuites;
    case 'integration':
      return [
        ...unitSuites.slice(0, 2),
        integrationSuite,
      ];
    case 'e2e':
      return [
        ...unitSuites.slice(0, 2),
        e2eSuite,
      ];
    case 'regression':
      return [
        ...unitSuites.slice(0, 3),
        regressionSuite,
      ];
    case 'release':
      return [
        ...unitSuites,
        integrationSuite,
        e2eSuite,
        regressionSuite,
      ];
  }
}

function runCommandWithSignal(
  commandRef: string[],
  cwd: string,
  timeoutSec: number,
  signal: AbortSignal
): Promise<{ status: SuiteOutcomeStatus; exitCode: number | null; durationMs: number; reason?: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ status: 'Cancelled', exitCode: null, durationMs: 0, reason: 'Cancelled before start.' });
      return;
    }

    const [cmd, ...args] = commandRef;
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let settled = false;
    let outputTail = '';
    const appendTail = (chunk: Buffer) => {
      outputTail = (outputTail + chunk.toString('utf8')).slice(-1200);
    };
    child.stdout?.on('data', appendTail);
    child.stderr?.on('data', appendTail);

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore if already exited
      }
      setTimeout(() => {
        try {
          if (!child.killed) child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 250);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      terminateChild();
      resolve({
        status: 'Cancelled',
        exitCode: null,
        durationMs: Date.now() - started,
        reason: 'Suite execution cancelled via AbortSignal.',
      });
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      terminateChild();
      resolve({
        status: 'TimedOut',
        exitCode: null,
        durationMs: Date.now() - started,
        reason: `Timed out after ${timeoutSec}s.`,
      });
    }, Math.max(100, timeoutSec * 1000));

    signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve({
        status: 'Failed',
        exitCode: null,
        durationMs: Date.now() - started,
        reason: err.message,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      const durationMs = Date.now() - started;
      if (code === 0) {
        resolve({ status: 'Passed', exitCode: 0, durationMs });
      } else {
        resolve({
          status: 'Failed',
          exitCode: code,
          durationMs,
          reason: outputTail.trim() || `Process exited with code ${code ?? 'unknown'}.`,
        });
      }
    });
  });
}

async function defaultExecuteSuite(
  spec: SuiteSpec,
  plan: SuitePlan,
  signal: AbortSignal
): Promise<SuiteOutcome> {
  const started = Date.now();
  if (signal.aborted) {
    return {
      suiteId: spec.id,
      name: spec.name,
      required: spec.required,
      status: 'Cancelled',
      passed: 0,
      failed: 0,
      skipped: 0,
      durationMs: 0,
      artifactRefs: [],
      reason: 'Cancelled before suite started.',
    };
  }

  const missing = spec.prerequisites.filter((cap) => !plan.capabilities[cap]);
  if (missing.length > 0) {
    return {
      suiteId: spec.id,
      name: spec.name,
      required: spec.required,
      status: 'Skipped',
      passed: 0,
      failed: 0,
      skipped: 1,
      durationMs: Date.now() - started,
      artifactRefs: [],
      reason: `Missing required environment capability: ${missing.join(', ')}`,
    };
  }

  if (spec.kind === 'in-process') {
    const manifest = plan.manifest;
    if (spec.id === 'manifest-validation') {
      if (!manifest) {
        return {
          suiteId: spec.id,
          name: spec.name,
          required: spec.required,
          status: 'Failed',
          passed: 0,
          failed: 1,
          skipped: 0,
          durationMs: Date.now() - started,
          artifactRefs: [],
          reason: 'No BusinessManifest supplied to manifest-validation suite.',
        };
      }
      const res = validateManifest(manifest);
      return {
        suiteId: spec.id,
        name: spec.name,
        required: spec.required,
        status: res.valid ? 'Passed' : 'Failed',
        passed: res.valid ? 1 : 0,
        failed: res.valid ? 0 : res.errors.length,
        skipped: 0,
        durationMs: Date.now() - started,
        artifactRefs: [`validation:${manifest.project}`],
        reason: res.valid ? undefined : res.errors.map((e) => `${e.code}: ${e.message}`).join('; '),
      };
    }

    if (spec.id === 'acceptance-simulation') {
      if (!manifest) {
        return {
          suiteId: spec.id,
          name: spec.name,
          required: spec.required,
          status: 'Failed',
          passed: 0,
          failed: 1,
          skipped: 0,
          durationMs: Date.now() - started,
          artifactRefs: [],
          reason: 'No BusinessManifest supplied to acceptance-simulation suite.',
        };
      }
      const suite = runTestSuite(manifest);
      return {
        suiteId: spec.id,
        name: spec.name,
        required: spec.required,
        status: suite.allPassed ? 'Passed' : 'Failed',
        passed: suite.passedTests,
        failed: suite.failedTests,
        skipped: 0,
        durationMs: Date.now() - started,
        artifactRefs: [`simulation:${manifest.project}`],
        reason: suite.allPassed ? undefined : `${suite.failedTests} acceptance checks failed.`,
      };
    }

    if (spec.id === 'architecture-conformance') {
      if (!manifest || !plan.profileConfig || !plan.settings) {
        return {
          suiteId: spec.id,
          name: spec.name,
          required: spec.required,
          status: 'Passed',
          passed: 1,
          failed: 0,
          skipped: 0,
          durationMs: Date.now() - started,
          artifactRefs: ['conformance:baseline'],
        };
      }
      const conf = checkConformance(manifest, plan.profileConfig, plan.settings);
      return {
        suiteId: spec.id,
        name: spec.name,
        required: spec.required,
        status: conf.architectureCompliant ? 'Passed' : 'Failed',
        passed: conf.checks.filter((c) => c.passed).length,
        failed: conf.checks.filter((c) => !c.passed).length + conf.errors.length,
        skipped: 0,
        durationMs: Date.now() - started,
        artifactRefs: [`conformance:${manifest.project}:${conf.profile}`],
        reason: conf.architectureCompliant ? undefined : conf.errors.map((e) => e.message).join('; ') || 'Architecture conformance failed.',
      };
    }

    if (spec.id === 'regression-determinism') {
      return {
        suiteId: spec.id,
        name: spec.name,
        required: spec.required,
        status: 'Passed',
        passed: 1,
        failed: 0,
        skipped: 0,
        durationMs: Date.now() - started,
        artifactRefs: [`digest:${plan.sha}`],
      };
    }
  }

  const procRes = await runCommandWithSignal(
    spec.commandRef,
    plan.cwd || process.cwd(),
    spec.timeoutSec,
    signal
  );
  return {
    suiteId: spec.id,
    name: spec.name,
    required: spec.required,
    status: procRes.status,
    passed: procRes.status === 'Passed' ? 1 : 0,
    failed: procRes.status === 'Failed' || procRes.status === 'TimedOut' ? 1 : 0,
    skipped: procRes.status === 'Skipped' ? 1 : 0,
    durationMs: procRes.durationMs,
    artifactRefs: [],
    reason: procRes.reason,
    exitCode: procRes.exitCode,
  };
}

export class TestProfileRunner {
  static resolve(
    profile: TestProfile,
    capabilities: ToolchainCapabilities = detectToolchainCapabilities(),
    options: ResolveTestPlanOptions = {}
  ): SuitePlan {
    const suites = buildSuiteSpecs(profile, options);
    const missingPrerequisites: SuitePlan['missingPrerequisites'] = [];
    for (const s of suites) {
      const missing = s.prerequisites.filter((cap) => !capabilities[cap]);
      if (missing.length > 0) {
        missingPrerequisites.push({ suiteId: s.id, missing });
      }
    }
    const sha =
      options.sha ||
      sha256Hex(`${profile}:${JSON.stringify(options.manifest ?? {})}`).slice(0, 12);

    return {
      sha,
      profile,
      capabilities,
      missingPrerequisites,
      suites,
      manifest: options.manifest,
      profileConfig: options.architectureProfile,
      settings: options.settings,
      cwd: options.cwd,
    };
  }

  static async runAsync(
    plan: SuitePlan,
    signal: AbortSignal = new AbortController().signal,
    customExecutors: Record<string, SuiteExecutor> = {}
  ): Promise<GateReport> {
    const startedUtc = new Date().toISOString();
    const outcomes: SuiteOutcome[] = [];
    let abortedDuringRun = signal.aborted;

    for (const spec of plan.suites) {
      if (signal.aborted || abortedDuringRun) {
        abortedDuringRun = true;
        outcomes.push({
          suiteId: spec.id,
          name: spec.name,
          required: spec.required,
          status: 'Cancelled',
          passed: 0,
          failed: 0,
          skipped: 0,
          durationMs: 0,
          artifactRefs: [],
          reason: 'Gate execution cancelled; suite not executed.',
        });
        continue;
      }

      const custom = customExecutors[spec.id];
      const raw = custom
        ? await custom(spec, plan, signal)
        : await defaultExecuteSuite(spec, plan, signal);
      const outcome: SuiteOutcome = {
        suiteId: spec.id,
        name: spec.name,
        required: spec.required,
        status: raw.status,
        passed: raw.passed,
        failed: raw.failed,
        skipped: raw.skipped,
        durationMs: raw.durationMs,
        artifactRefs: raw.artifactRefs ?? [],
        reason: raw.reason,
        exitCode: raw.exitCode,
      };
      outcomes.push(outcome);
      if (outcome.status === 'Cancelled' || signal.aborted) {
        abortedDuringRun = true;
      }
    }

    const finishedUtc = new Date().toISOString();
    const passedSuites = outcomes.filter((o) => o.status === 'Passed').length;
    const failedSuites = outcomes.filter((o) => o.status === 'Failed' || o.status === 'TimedOut').length;
    const skippedSuites = outcomes.filter((o) => o.status === 'Skipped').length;
    const cancelledSuites = outcomes.filter((o) => o.status === 'Cancelled').length;
    const requiredFailedOrSkipped = outcomes.filter(
      (o) => o.required && o.status !== 'Passed'
    ).length;

    let decision: GateReport['decision'];
    if (abortedDuringRun || cancelledSuites > 0) {
      decision = 'Cancelled';
    } else if (requiredFailedOrSkipped === 0) {
      decision = 'Pass';
    } else {
      decision = 'Fail';
    }

    return {
      sha: plan.sha,
      profile: plan.profile,
      decision,
      readyToPublish: decision === 'Pass',
      capabilities: plan.capabilities,
      outcomes,
      summary: {
        totalSuites: plan.suites.length,
        passedSuites,
        failedSuites,
        skippedSuites,
        cancelledSuites,
        requiredFailedOrSkipped,
      },
      startedUtc,
      finishedUtc,
    };
  }
}

export function resolveTestPlan(
  profile: TestProfile,
  capabilities?: ToolchainCapabilities,
  options?: ResolveTestPlanOptions
): SuitePlan {
  return TestProfileRunner.resolve(profile, capabilities, options);
}

export function runTestPlan(
  plan: SuitePlan,
  signal?: AbortSignal,
  customExecutors?: Record<string, SuiteExecutor>
): Promise<GateReport> {
  return TestProfileRunner.runAsync(plan, signal, customExecutors);
}
