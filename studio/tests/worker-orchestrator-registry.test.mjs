import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AsyncPipelineEmitter,
  ExtensionBindingValidator,
  ExtensionValidationError,
  FeatureMethodRegistry,
  GenerationOrchestrator,
  GeneratorAdapterRegistry,
  ProcessRunner,
  compileBusinessIr,
  compileGenerationPlan,
  createDefaultAdapterRegistry,
  emitCodeBundle,
  executeAsyncPipelineStages,
  invokeExtensionAsync,
  validateManifest,
} from '../../compiler.ts';
import { DEFAULT_PROFILE, defaultSettings } from '../../backend/control-api/domain/models.ts';
import { createControlApiApp } from '../../backend/control-api/app.ts';
import { GenerationWorker } from '../../backend/control-api/workers/generation-worker.ts';

const DEFAULT_SETTINGS = defaultSettings();

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8'));
}

test('EX-01 & EX-06: FeatureMethodRegistry resolves shared EnsureLeadAssignable identically, fails Guid/string pre-emit, and enforces exclusive extension & validator abort', async () => {
  const crmManifest = readJson('business/projects/crm.json');
  const sharedFeature = {
    id: 'EnsureLeadAssignable',
    name: 'EnsureLeadAssignable',
    entityId: 'Lead',
    kind: 'query',
    implementation: 'custom',
    steps: ['CheckLeadAssignable'],
    input: [{ id: 'p-lead', name: 'leadId', typeRef: 'Guid', required: true }],
    output: { id: 'o-ok', name: 'assignable', typeRef: 'bool', required: true },
  };
  const consumerOne = {
    id: 'AssignLeadToRep',
    name: 'AssignLeadToRep',
    entityId: 'Lead',
    kind: 'action',
    implementation: 'generated',
    steps: ['EnsureLeadAssignable', 'SaveLead'],
    input: [{ id: 'p-lead', name: 'leadId', typeRef: 'Guid', required: true }],
  };
  const consumerTwo = {
    id: 'ReassignLeadTeam',
    name: 'ReassignLeadTeam',
    entityId: 'Lead',
    kind: 'action',
    implementation: 'generated',
    steps: ['EnsureLeadAssignable', 'SaveLead'],
    input: [{ id: 'p-lead', name: 'leadId', typeRef: 'Guid', required: true }],
  };

  const registry = FeatureMethodRegistry.Build([
    ...(crmManifest.features ?? []),
    sharedFeature,
    consumerOne,
    consumerTwo,
  ]);

  // Same ID resolved by two callers yields identical descriptor reference
  const descFromOne = registry.resolve('EnsureLeadAssignable', {
    params: [{ name: 'leadId', typeRef: 'Guid', required: true }],
    sourcePath: 'features.AssignLeadToRep',
  });
  const descFromTwo = registry.resolve('EnsureLeadAssignable', {
    params: [{ name: 'leadId', typeRef: 'uuid', required: true }],
    sourcePath: 'features.ReassignLeadTeam',
  });
  assert.equal(descFromOne, descFromTwo);
  assert.equal(descFromOne.handlerKey, 'custom:EnsureLeadAssignable@1.0.0');

  // Guid vs string signature mismatch fails both registry resolve and validateManifest pre-emit
  assert.throws(
    () =>
      registry.resolve('EnsureLeadAssignable', {
        params: [{ name: 'leadId', typeRef: 'string', required: true }],
        sourcePath: 'flows.test.nodes.n1',
      }),
    (err) => err.code === 'SIGNATURE_TYPE_MISMATCH'
  );

  // Singleton calling Scoped fails lifetime check
  assert.throws(
    () =>
      registry.resolve('EnsureLeadAssignable', {
        callerScope: 'Singleton',
        sourcePath: 'singleton.caller',
      }),
    (err) => err.code === 'LIFETIME_SCOPE_VIOLATION'
  );

  // Duplicate (id, version) registration fails cleanly
  assert.throws(
    () => FeatureMethodRegistry.Build([sharedFeature, sharedFeature]),
    (err) => err.code === 'DUPLICATE_CALLABLE_VERSION'
  );

  const badFlowManifest = {
    ...crmManifest,
    features: [...(crmManifest.features ?? []), sharedFeature],
    flows: [
      {
        id: 'assign-lead-flow',
        name: 'AssignLeadFlow',
        entityId: 'Lead',
        nodes: [
          { id: 'n-start', kind: 'start', label: 'Start', x: 0, y: 0 },
          {
            id: 'n-call',
            kind: 'execution',
            label: 'Call EnsureLeadAssignable',
            x: 100,
            y: 0,
            config: { executionKind: 'call-feature', target: 'EnsureLeadAssignable' },
            inputSchema: [{ name: 'leadId', type: 'string', required: true }],
          },
          { id: 'n-end', kind: 'end', label: 'End', x: 200, y: 0 },
        ],
        edges: [
          { id: 'e1', fromNodeId: 'n-start', toNodeId: 'n-call' },
          { id: 'e2', fromNodeId: 'n-call', toNodeId: 'n-end' },
        ],
      },
    ],
  };

  const preEmitValidation = validateManifest(badFlowManifest);
  assert.equal(preEmitValidation.valid, false);
  assert.ok(preEmitValidation.errors.some((e) => e.code === 'FLOW_SIGNATURE_MISMATCH'));

  // IR & C# extensions emission include FeatureMethodRegistry and duplicate-safe DI helper
  const ir = compileBusinessIr({
    ...crmManifest,
    features: [...(crmManifest.features ?? []), sharedFeature],
  });
  assert.ok(Array.isArray(ir.callableRegistry));
  assert.ok(ir.callableRegistry.some((c) => c.id === 'EnsureLeadAssignable'));

  const bundle = emitCodeBundle(
    { ...crmManifest, features: [...(crmManifest.features ?? []), sharedFeature] },
    DEFAULT_SETTINGS,
    DEFAULT_PROFILE,
    null
  );
  assert.ok(bundle.artifacts.csharpCustomExtensions.includes('BusinessForgeExtensionRegistry'));
  assert.ok(bundle.artifacts.csharpCustomExtensions.includes('AddEnsureLeadAssignableHandler<THandler>'));

  // EX-06: Exclusive slot rejects 2 registrations; validator failure yields 0 side effects
  const slot = {
    slotId: 'slot-ensure-lead',
    featureId: 'EnsureLeadAssignable',
    serviceKey: 'EnsureLeadAssignable',
    interfaceType: 'IEnsureLeadAssignableCustomHandler',
    inputType: 'Guid',
    outputType: 'bool',
    lifetime: 'Scoped',
    required: true,
    exclusive: true,
  };

  let sideEffects = 0;
  const regOne = {
    implementationId: 'ImplA',
    serviceKey: 'EnsureLeadAssignable',
    interfaceType: 'IEnsureLeadAssignableCustomHandler',
    inputType: 'uuid',
    outputType: 'bool',
    lifetime: 'Scoped',
    ownership: 'custom-owned',
    validate: async (id) => (id === 'blocked' ? { code: 'LEAD_LOCKED', message: 'Lead is locked' } : null),
    handler: async () => {
      sideEffects += 1;
      return true;
    },
  };
  const regTwo = { ...regOne, implementationId: 'ImplB' };

  assert.throws(
    () => ExtensionBindingValidator.resolve(slot, [regOne, regTwo]),
    (err) => err.code === 'DUPLICATE_EXCLUSIVE_EXTENSION'
  );

  const binding = ExtensionBindingValidator.resolve(slot, [regOne]);
  await assert.rejects(
    () =>
      invokeExtensionAsync(binding, 'blocked', {
        requestId: 'r1',
        workspaceId: 'w1',
        actorId: 'u1',
      }),
    (err) => err instanceof ExtensionValidationError && err.failure.code === 'LEAD_LOCKED'
  );
  assert.equal(sideEffects, 0, 'Validator failure must abort before side effects occur');

  const okOut = await invokeExtensionAsync(binding, '00000000-0000-0000-0000-000000000001', {
    requestId: 'r2',
    workspaceId: 'w1',
    actorId: 'u1',
  });
  assert.equal(okOut, true);
  assert.equal(sideEffects, 1);
});

test('EX-03: AsyncPipelineEmitter partitions concurrent read fan-out before sequential save and aborts cleanly on cancellation', async () => {
  const crmManifest = readJson('business/projects/crm.json');
  const parallelFlow = {
    id: 'parallel-lead-check',
    name: 'ParallelLeadCheck',
    entityId: 'Lead',
    nodes: [
      { id: 'n-start', kind: 'start', label: 'Start', x: 0, y: 0 },
      { id: 'n-fork', kind: 'parallel', label: 'Fork Reads', x: 100, y: 0 },
      {
        id: 'n-read-a',
        kind: 'execution',
        label: 'Read Owner Quota',
        x: 220,
        y: -40,
        config: { executionKind: 'query', target: 'Lead', assignResultTo: 'quotaResult' },
      },
      {
        id: 'n-read-b',
        kind: 'execution',
        label: 'Read External Score',
        x: 220,
        y: 40,
        config: { executionKind: 'external-api', target: 'ScoreApi', assignResultTo: 'scoreResult' },
      },
      { id: 'n-merge', kind: 'merge', label: 'Join Reads', x: 340, y: 0 },
      {
        id: 'n-save',
        kind: 'execution',
        label: 'Save Lead',
        x: 460,
        y: 0,
        config: { executionKind: 'save', target: 'Lead' },
      },
      { id: 'n-end', kind: 'end', label: 'Done', x: 560, y: 0 },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n-start', toNodeId: 'n-fork' },
      { id: 'e2', fromNodeId: 'n-fork', toNodeId: 'n-read-a', branch: 'parallel' },
      { id: 'e3', fromNodeId: 'n-fork', toNodeId: 'n-read-b', branch: 'parallel' },
      { id: 'e4', fromNodeId: 'n-read-a', toNodeId: 'n-merge' },
      { id: 'e5', fromNodeId: 'n-read-b', toNodeId: 'n-merge' },
      { id: 'e6', fromNodeId: 'n-merge', toNodeId: 'n-save' },
      { id: 'e7', fromNodeId: 'n-save', toNodeId: 'n-end' },
    ],
  };

  const stages = AsyncPipelineEmitter.partition(parallelFlow);
  const parallelStage = stages.find((s) => s.mode === 'parallel');
  const saveStage = stages.find((s) => s.nodeIds.includes('n-save'));
  assert.ok(parallelStage);
  assert.deepEqual([...parallelStage.nodeIds].sort(), ['n-read-a', 'n-read-b']);
  assert.equal(saveStage?.mode, 'sequential');

  // Verify emitted C# contains Task.WhenAll, SemaphoreSlim, ConcurrentDictionary, and CancellationToken check
  const bundle = emitCodeBundle(
    { ...crmManifest, flows: [parallelFlow] },
    DEFAULT_SETTINGS,
    DEFAULT_PROFILE,
    null
  );
  assert.ok(bundle.artifacts.csharpEndpoints.includes('await Task.WhenAll'));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('ConcurrentDictionary<string, object?>'));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('ct.ThrowIfCancellationRequested()'));

  // Run overlapping reads where read-a resolves AFTER read-b, confirm deterministic nodeId mapping & wait before save
  let active = 0;
  let maxConcurrent = 0;
  let saveCalled = 0;
  const events = [];

  const runOk = await executeAsyncPipelineStages(stages, async (nodeId) => {
    if (nodeId === 'n-read-a' || nodeId === 'n-read-b') {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, nodeId === 'n-read-a' ? 35 : 5));
      events.push(`done:${nodeId}`);
      active -= 1;
      return `val:${nodeId}`;
    }
    if (nodeId === 'n-save') {
      saveCalled += 1;
      events.push('save');
      return 'saved';
    }
    return nodeId;
  });

  assert.equal(runOk.ok, true);
  assert.equal(maxConcurrent, 2, 'Two independent reads must execute overlapping concurrently');
  assert.equal(runOk.resultsByNodeId['n-read-a'], 'val:n-read-a');
  assert.equal(runOk.resultsByNodeId['n-read-b'], 'val:n-read-b');
  assert.equal(saveCalled, 1);
  // Save runs strictly after both reads even though n-read-b finished before n-read-a
  assert.equal(events[0], 'done:n-read-b');
  assert.equal(events[1], 'done:n-read-a');
  assert.equal(events[2], 'save');

  // Cancel during read branch -> save must NOT run
  let saveAfterCancel = 0;
  const ac = new AbortController();
  const runCancelled = await executeAsyncPipelineStages(
    stages,
    async (nodeId, sig) => {
      if (nodeId === 'n-read-b') {
        ac.abort();
        throw new DOMException('Cancelled branch', 'AbortError');
      }
      if (nodeId === 'n-read-a') {
        await new Promise((r) => setTimeout(r, 40));
        if (sig.aborted) throw new DOMException('Aborted', 'AbortError');
      }
      if (nodeId === 'n-save') {
        saveAfterCancel += 1;
      }
      return nodeId;
    },
    ac.signal
  );

  assert.equal(runCancelled.ok, false);
  assert.equal(saveAfterCancel, 0, 'Cancelled read branch must prevent downstream save');
});

test('AR-03: GenerationOrchestrator enforces DAG order, exact adapter/version, atomic rollback, ProcessRunner safety, and zero-diff determinism', async () => {
  const crmManifest = readJson('business/projects/crm.json');
  const ir = compileBusinessIr(crmManifest);
  const plan = compileGenerationPlan(ir, DEFAULT_PROFILE, DEFAULT_SETTINGS);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-ar03-'));
  const stagingBase = path.join(tmpRoot, 'staging');
  const targetDir = path.join(tmpRoot, 'target');

  try {
    const registry = createDefaultAdapterRegistry(DEFAULT_PROFILE, DEFAULT_SETTINGS);
    const orchestrator = new GenerationOrchestrator(registry);

    // 1. Real run writes full artifacts atomically and in topological order
    const run1 = await orchestrator.executeAsync(
      plan,
      {
        manifest: crmManifest,
        profile: DEFAULT_PROFILE,
        settings: DEFAULT_SETTINGS,
        fixtures: null,
        jobId: 'job-run-1',
      },
      { stagingBaseDir: stagingBase, targetRoot: targetDir }
    );
    assert.deepEqual(run1.executedStages, [
      'validate-manifest',
      'compile-ir',
      'emit-models',
      'emit-persistence',
      'emit-backend-slices',
      'emit-openapi',
      'emit-frontend',
      'emit-tests',
      'conformance-check',
    ]);
    assert.ok(run1.artifacts.length >= 10);
    assert.ok(run1.diff.added.length > 0);

    // Custom-owned edit survives rerun untouched (EX-06 / BE-07)
    const customRel = `backend/src/${crmManifest.project}CustomExtensions.cs`;
    const customDiskPath = path.join(targetDir, customRel);
    const customMarker = '// DEVELOPER CUSTOM IMPLEMENTATION KEPT';
    fs.appendFileSync(customDiskPath, `\n${customMarker}\n`, 'utf8');
    const customBefore = fs.readFileSync(customDiskPath, 'utf8');

    // 2. Identical rerun produces empty added/modified/removed diff & preserves custom-owned bytes
    const run2 = await orchestrator.executeAsync(
      plan,
      {
        manifest: crmManifest,
        profile: DEFAULT_PROFILE,
        settings: DEFAULT_SETTINGS,
        fixtures: null,
        jobId: 'job-run-2',
      },
      { stagingBaseDir: stagingBase, targetRoot: targetDir, preserveCustomOwned: true }
    );
    assert.deepEqual(run2.diff.added, []);
    assert.deepEqual(run2.diff.modified, []);
    assert.deepEqual(run2.diff.removed, []);
    assert.equal(run2.diff.unchanged.length, run1.artifacts.length);
    assert.equal(fs.readFileSync(customDiskPath, 'utf8'), customBefore);

    // 3. Missing adapter/version fails before touching target
    const badPlan = {
      ...plan,
      stages: [
        ...plan.stages.slice(0, 1),
        { id: 'bogus', order: 2, adapter: 'NonExistentAdapter', adapterVersion: '9.9.9', dependsOn: ['validate-manifest'] },
      ],
    };
    await assert.rejects(
      () =>
        orchestrator.executeAsync(
          badPlan,
          { manifest: crmManifest, profile: DEFAULT_PROFILE, settings: DEFAULT_SETTINGS, fixtures: null },
          { stagingBaseDir: stagingBase, targetRoot: targetDir }
        ),
      (err) => err.code === 'MISSING_GENERATOR_ADAPTER'
    );

    // 4. Adapter returning path traversal or failure leaves existing target untouched
    const traversalReg = new GeneratorAdapterRegistry().register({
      adapterId: 'BadPathAdapter',
      adapterVersion: '1.0.0',
      license: 'MIT',
      capabilities: ['bad'],
      async executeAsync() {
        return {
          adapterId: 'BadPathAdapter',
          adapterVersion: '1.0.0',
          files: [{ relativePath: '../outside.txt', content: 'pwned', ownership: 'generated' }],
        };
      },
    });
    const badPathOrch = new GenerationOrchestrator(traversalReg);
    await assert.rejects(
      () =>
        badPathOrch.executeAsync(
          {
            schemaVersion: '1.0',
            project: 'crm',
            irDigest: 'x',
            planDigest: 'y',
            profileId: 'p',
            settings: DEFAULT_SETTINGS,
            stages: [{ id: 's1', order: 1, adapter: 'BadPathAdapter', dependsOn: [] }],
          },
          { manifest: crmManifest, profile: DEFAULT_PROFILE, settings: DEFAULT_SETTINGS, fixtures: null },
          { stagingBaseDir: stagingBase, targetRoot: targetDir }
        ),
      (err) => err.code === 'UNSAFE_OUTPUT_PATH'
    );
    assert.equal(fs.existsSync(path.join(tmpRoot, 'outside.txt')), false);
    assert.equal(fs.readFileSync(customDiskPath, 'utf8'), customBefore);

    // 5. Disallowed commercial/RPL license rejected cleanly
    assert.throws(
      () =>
        new GeneratorAdapterRegistry().register({
          adapterId: 'CommercialTool',
          adapterVersion: '1.0.0',
          license: 'RPL-1.5',
          capabilities: [],
          async executeAsync() {
            return { adapterId: 'CommercialTool', adapterVersion: '1.0.0', files: [] };
          },
        }),
      (err) => err.code === 'UNAPPROVED_ADAPTER_LICENSE'
    );

    // 6. ProcessRunner passes metacharacters/spaces as literal argv (no shell execution) & redacts secrets
    const procRes = await ProcessRunner.runAsync(
      'node',
      ['-e', 'console.log(process.argv[1]); console.log("ghp_SecretToken1234567890 password=mysecret")', 'arg with spaces; echo PWNED && rm'],
      targetDir,
      { allowedRoot: tmpRoot }
    );
    assert.equal(procRes.exitCode, 0);
    assert.ok(procRes.stdout.includes('arg with spaces; echo PWNED && rm'));
    assert.ok(!procRes.stdout.includes('ghp_SecretToken1234567890'));
    assert.ok(!procRes.stdout.includes('mysecret'));
    assert.ok(procRes.stdout.includes('[REDACTED_GITHUB_TOKEN]'));
    assert.ok(procRes.stdout.includes('password=[REDACTED]'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('F-06: GenerationWorker enforces lease reclaim, stale worker fencing, bounded retry/safe diagnostics, trace spans, shutdown recovery & async HTTP queue', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const store = app.store;

  const loginRes = await fetch('http://127.0.0.1:0').catch(() => null); // unused placeholder check removed
  assert.equal(loginRes, null);

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Sign in as seeded admin to obtain auth token and project metadata
    const authRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'ChangeMe123!' }),
    });
    assert.equal(authRes.status, 200);
    const session = await authRes.json();
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${session.token}`,
    };
    const manifestBundle = await (await fetch(`${baseUrl}/api/projects/crm/manifest`, { headers })).json();

    // 1. Enqueue async job via HTTP control API -> 202 Pending
    const qRes = await fetch(`${baseUrl}/api/projects/crm/generation-jobs?async=true`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'async-worker-job-1' },
      body: JSON.stringify({
        manifestVersion: manifestBundle.manifestVersion,
        manifestSha256: manifestBundle.manifestSha256,
        async: true,
      }),
    });
    assert.equal(qRes.status, 202);
    const queuedJob = await qRes.json();
    assert.equal(queuedJob.status, 'Pending');
    assert.equal(queuedJob.attemptCount, 0);

    // Worker 1 claims job -> expires lease -> Worker 2 reclaims with attemptCount = 2 -> stale Worker 1 is fenced (409)
    const now = new Date('2026-11-30T02:00:00.000Z');
    const c1 = store.claimNextGenerationJob('worker-1', 5000, now);
    assert.equal(c1.claimed?.id, queuedJob.id);
    assert.equal(c1.claimed?.attemptCount, 1);

    const later = new Date('2026-11-30T02:01:00.000Z');
    const c2 = store.claimNextGenerationJob('worker-2', 5000, later);
    assert.equal(c2.claimed?.id, queuedJob.id);
    assert.equal(c2.claimed?.attemptCount, 2);

    assert.throws(
      () => store.completeGenerationJob(queuedJob.id, 'worker-1', 1, [{ id: 'a1', kind: 'manifest', relativePath: 'm.json', sha256: 'abc', sizeBytes: 2, content: Buffer.from('{}'), contentType: 'application/json' }]),
      (err) => err.statusCode === 409
    );

    // Finish job as worker-2 then test GET HTTP reflects Completed + artifacts
    const completed = await (async () => {
      const w2 = new GenerationWorker(store, { workerId: 'worker-2' });
      // Release by running complete through store cleanly first or testing failure recovery on a second job
      return store.completeGenerationJob(queuedJob.id, 'worker-2', 2, [
        {
          id: '11111111-1111-1111-1111-111111111111',
          kind: 'manifest',
          relativePath: 'manifest.json',
          sha256: manifestBundle.manifestSha256,
          sizeBytes: 2,
          content: Buffer.from('{}'),
          contentType: 'application/json',
        },
      ]);
    })();
    assert.equal(completed.status, 'Completed');

    const getRes = await fetch(`${baseUrl}/api/generation-jobs/${queuedJob.id}`, { headers });
    const getBody = await getRes.json();
    assert.equal(getBody.status, 'Completed');
    assert.ok(getBody.traceId);

    // 2. Bounded retry & secret-safe failure diagnostics + trace spans allowlist
    const secretLeakingText = 'SUPER_SECRET_CONN_STRING_XYZ_999';
    const failRes = await fetch(`${baseUrl}/api/projects/crm/generation-jobs`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'async-fail-job-2' },
      body: JSON.stringify({
        manifestVersion: manifestBundle.manifestVersion,
        manifestSha256: manifestBundle.manifestSha256,
        async: true,
      }),
    });
    const failingJob = await failRes.json();

    const capturedSpans = [];
    const failingWorker = new GenerationWorker(store, {
      workerId: 'failing-worker',
      leaseDurationMs: 5000,
      executor: async () => {
        throw new Error(`Database error with secret ${secretLeakingText}`);
      },
    });
    failingWorker.onSpan((s) => capturedSpans.push(s));

    // Attempt 1 -> Pending retry
    await failingWorker.processNext();
    const afterAttempt1 = store.getJobById(failingJob.id, session.user.workspaceId);
    assert.equal(afterAttempt1.status, 'Pending');
    assert.equal(afterAttempt1.attemptCount, 1);
    assert.ok(!JSON.stringify(afterAttempt1).includes(secretLeakingText));

    // Attempt 2 -> Pending retry
    await failingWorker.processNext();
    // Attempt 3 (maxAttempts=3) -> terminal Failed
    await failingWorker.processNext();
    const finalFailed = store.getJobById(failingJob.id, session.user.workspaceId);
    assert.equal(finalFailed.status, 'Failed');
    assert.equal(finalFailed.attemptCount, 3);
    assert.equal(finalFailed.failureCode, 'Error');
    assert.ok(!finalFailed.failureDetail.includes(secretLeakingText));

    // Verify trace spans contain only safe { jobId, workspaceId, attempt } and no secrets
    assert.equal(capturedSpans.length, 3);
    for (const sp of capturedSpans) {
      assert.equal(sp.activitySource, 'BusinessForge.GenerationWorker');
      assert.equal(sp.attributes.jobId, failingJob.id);
      assert.equal(sp.attributes.workspaceId, session.user.workspaceId);
      assert.ok(typeof sp.attributes.attempt === 'number');
      assert.ok(!JSON.stringify(sp).includes(secretLeakingText));
    }

    // 3. Graceful shutdown abort leaves job Running (not Failed) for subsequent reclaim
    const shutdownRes = await fetch(`${baseUrl}/api/projects/crm/generation-jobs`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'async-shutdown-job-3' },
      body: JSON.stringify({
        manifestVersion: manifestBundle.manifestVersion,
        manifestSha256: manifestBundle.manifestSha256,
        async: true,
      }),
    });
    const shutdownJob = await shutdownRes.json();
    const stopAc = new AbortController();

    const slowWorker = new GenerationWorker(store, {
      workerId: 'slow-worker',
      leaseDurationMs: 50,
      executor: async (_j, _p, _pr, _fx, sig) => {
        stopAc.abort();
        await new Promise((r) => setTimeout(r, 20));
        if (sig.aborted) throw new DOMException('Shutdown', 'AbortError');
        return [];
      },
    });
    await slowWorker.processNext(stopAc.signal);
    const duringShutdown = store.getJobById(shutdownJob.id, session.user.workspaceId);
    assert.equal(duringShutdown.status, 'Running', 'Shutdown abort must leave Running so expired lease can recover');

    // Wait for short 50ms lease expiry and let recovery worker complete it
    await new Promise((r) => setTimeout(r, 70));
    const recoveryWorker = new GenerationWorker(store, { workerId: 'recovery-worker' });
    await recoveryWorker.processNext();
    const recovered = store.getJobById(shutdownJob.id, session.user.workspaceId);
    assert.equal(recovered.status, 'Completed');
    assert.equal(recovered.attemptCount, 2);
    assert.ok(recovered.artifacts.length >= 15);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
