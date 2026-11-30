import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emitCodeBundle } from '../../compiler.ts';
import { createControlApiApp } from '../../backend/control-api/app.ts';
import { DEFAULT_PROFILE, defaultSettings } from '../../backend/control-api/domain/models.ts';
import { hashPassword } from '../../backend/control-api/infrastructure/auth-service.ts';
import { GenerationWorker } from '../../backend/control-api/workers/generation-worker.ts';

test('AR-05: BusinessApplicationGenerationExecutor produces full artifact bundle, isolates pinned snapshots, enforces profile idempotency conflicts, and cleans staging', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-ar05-'));
  const dbPath = path.join(tempRoot, 'control.db');
  const app = await createControlApiApp({
    attachVite: false,
    dbPath,
    jwtSecret: 'ar05-test-secret-key-minimum-32-chars!!',
  });
  const store = app.store;
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'ChangeMe123!' }),
    });
    assert.equal(loginRes.status, 200);
    const admin = await loginRes.json();
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${admin.token}`,
    };

    const crmBundle = await (await fetch(`${baseUrl}/api/projects/crm/manifest`, { headers })).json();
    const originalProfileId = crmBundle.profile.id;
    const profiles = await (await fetch(`${baseUrl}/api/architecture-profiles`, { headers })).json();
    const altProfile = profiles.find((p) => p.id !== originalProfileId) ?? profiles[1];
    assert.ok(altProfile && altProfile.id !== originalProfileId);

    // 1. Enqueue async CRM generation job
    const jobRes = await fetch(`${baseUrl}/api/projects/crm/generation-jobs?async=true`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'ar05-crm-job-1' },
      body: JSON.stringify({
        manifestVersion: crmBundle.manifestVersion,
        manifestSha256: crmBundle.manifestSha256,
        async: true,
      }),
    });
    assert.equal(jobRes.status, 202);
    const queued = await jobRes.json();
    assert.equal(queued.status, 'Pending');

    // Mutate project profile AFTER queueing to verify pinned snapshot isolation & idempotency 409 check
    const profRes = await fetch(`${baseUrl}/api/projects/crm/profile`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ profileId: altProfile.id }),
    });
    assert.equal(profRes.status, 200);

    // Reusing same Idempotency-Key after profile change MUST return 409 Conflict
    const conflictRes = await fetch(`${baseUrl}/api/projects/crm/generation-jobs?async=true`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'ar05-crm-job-1' },
      body: JSON.stringify({
        manifestVersion: crmBundle.manifestVersion,
        manifestSha256: crmBundle.manifestSha256,
        async: true,
      }),
    });
    assert.equal(conflictRes.status, 409);

    // 2. Worker executes queued job using PINNED profile snapshot
    const worker = new GenerationWorker(store, { workerId: 'ar05-worker-1' });
    const processed = await worker.processNext();
    assert.equal(processed.processed, true);
    assert.equal(processed.job?.status, 'Completed');

    const completedRes = await fetch(`${baseUrl}/api/generation-jobs/${queued.id}`, { headers });
    assert.equal(completedRes.status, 200);
    const completed = await completedRes.json();
    const relPaths = new Set(completed.artifactRefs.map((a) => a.relativePath));

    for (const reqPath of [
      'manifest.json',
      'architecture-profile.json',
      'reports/generation-plan.json',
      'generated-source.zip',
      'reports/build-report.json',
      'reports/architecture-report.json',
      'reports/test-report.json',
      'reports/generation-result.json',
    ]) {
      assert.ok(relPaths.has(reqPath), `Missing AR-05 artifact: ${reqPath}`);
    }

    // Verify pinned profile was used instead of post-queue mutation
    const profileArt = completed.artifactRefs.find((a) => a.relativePath === 'architecture-profile.json');
    const profileContent = await (
      await fetch(`${baseUrl}/api/generation-jobs/${queued.id}/artifacts/${profileArt.id}/content`, { headers })
    ).json();
    assert.equal(profileContent.id, originalProfileId);

    // Verify HRM and Inventory run without CRM-specific branches
    for (const slug of ['hrm', 'inventory']) {
      const pBundle = await (await fetch(`${baseUrl}/api/projects/${slug}/manifest`, { headers })).json();
      const pRes = await fetch(`${baseUrl}/api/projects/${slug}/generation-jobs`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': `ar05-${slug}-sync-1` },
        body: JSON.stringify({
          manifestVersion: pBundle.manifestVersion,
          manifestSha256: pBundle.manifestSha256,
        }),
      });
      assert.equal(pRes.status, 202);
      const pJob = await pRes.json();
      assert.equal(pJob.status, 'Completed');
      assert.ok(pJob.artifactRefs.some((a) => a.relativePath === 'generated-source.zip'));
    }

    // Verify cross-workspace access returns 404
    store.insertUser({
      id: crypto.randomUUID(),
      userName: 'ws2_viewer',
      normalizedUserName: 'WS2_VIEWER',
      passwordHash: hashPassword('ViewerPass123!'),
      workspaceId: 'workspace-isolated-b',
      role: 'Viewer',
      createdAt: new Date().toISOString(),
      isActive: true,
    });
    const ws2Login = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'ws2_viewer', password: 'ViewerPass123!' }),
      })
    ).json();
    const crossWsJob = await fetch(`${baseUrl}/api/generation-jobs/${queued.id}`, {
      headers: { authorization: `Bearer ${ws2Login.token}` },
    });
    assert.equal(crossWsJob.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BE-02..BE-05, EX-04/EX-05 & T-02/T-04: C# and test emitters produce FluentValidation, TransitionService, PUT/DELETE, Outbox, Resilient HTTP & real NUnit assertions', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const store = app.store;
  try {
    const crm = store.getProject(store.listProjects('default')[0] ? 'default' : 'workspace-default', 'crm') ??
      Array.from(store.db.prepare("SELECT workspace_id, id FROM projects WHERE id = 'crm'").all()).map((r) => store.getProject(r.workspace_id, r.id))[0];
    assert.ok(crm);

    // Add PUT/DELETE feature & external-api / background flow steps to verify full emission
    const enriched = structuredClone(crm.manifest);
    enriched.features.push(
      {
        id: 'update-lead',
        name: 'UpdateLead',
        entityId: 'Lead',
        steps: ['authorize', 'validate', 'save'],
        api: { method: 'PUT', path: '/api/leads/{id}', operationId: 'updateLead' },
      },
      {
        id: 'delete-lead',
        name: 'DeleteLead',
        entityId: 'Lead',
        steps: ['authorize', 'save'],
        api: { method: 'DELETE', path: '/api/leads/{id}', operationId: 'deleteLead' },
      }
    );
    enriched.grants.push(
      { id: 'g-upd', featureId: 'update-lead', roleId: 'Editor', scopeKind: 'workspace' },
      { id: 'g-del', featureId: 'delete-lead', roleId: 'Admin', scopeKind: 'workspace' }
    );
    enriched.flows.push({
      id: 'crm-outbox-sync',
      name: 'CrmOutboxSync',
      entityId: 'Lead',
      nodes: [
        { id: 'n_start', kind: 'start', label: 'Start', x: 0, y: 0, config: { triggerMethod: 'POST', triggerPath: '/api/flows/outbox-sync' } },
        { id: 'n_bg', kind: 'execution', label: 'Enqueue Sync', x: 100, y: 0, config: { executionKind: 'background', target: 'SyncLeadJob' } },
        { id: 'n_ext', kind: 'execution', label: 'Call ERP', x: 200, y: 0, config: { executionKind: 'external-api', target: 'ErpClient' } },
        { id: 'n_wf', kind: 'stateTransition', label: 'Qualify Lead', x: 300, y: 0, config: { workflowId: enriched.workflows[0].id, triggerId: enriched.workflows[0].transitions[0].triggerId } },
        { id: 'n_end', kind: 'end', label: 'Done', x: 400, y: 0, config: { statusCode: 200 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_start', toNodeId: 'n_bg', branch: 'default' },
        { id: 'e2', fromNodeId: 'n_bg', toNodeId: 'n_ext', branch: 'default' },
        { id: 'e3', fromNodeId: 'n_ext', toNodeId: 'n_wf', branch: 'default' },
        { id: 'e4', fromNodeId: 'n_wf', toNodeId: 'n_end', branch: 'default' },
      ],
    });

    const bundle = emitCodeBundle(
      enriched,
      defaultSettings(),
      DEFAULT_PROFILE,
      store.fixturesByProject.get('crm') ?? null
    );
    const cs = bundle.artifacts.csharpEndpoints;
    const models = bundle.artifacts.csharpModels;
    const dbCtx = bundle.artifacts.csharpDbContext;
    const nunit = bundle.artifacts.nunitTests;
    const integration = bundle.artifacts.integrationTests;
    const e2e = bundle.artifacts.playwrightTests;

    // BE-04: FluentValidation & DB constraint mapping
    assert.match(cs, /AbstractValidator<Lead>/);
    assert.match(cs, /WithErrorCode\(/);
    assert.match(cs, /IsUniqueConstraintViolation/);
    assert.match(cs, /UNIQUE_CONSTRAINT_VIOLATION/);
    assert.match(cs, /return ruleId switch/);

    // BE-02 & BE-03: Full PUT/DELETE & CustomHandler DI resolution
    assert.match(cs, /app\.MapMethods\("\/api\/leads\/\{id\}", new\[\] \{ "PUT" \}/);
    assert.match(cs, /app\.MapDelete\("\/api\/leads\/\{id\}"/);
    assert.match(cs, /sp\.GetService<I.*CustomHandler>\(\)/);
    assert.match(cs, /AddBusinessForgeServices/);

    // BE-05: Workflow TransitionService with terminal state & concurrency checks
    assert.match(cs, /TransitionService/);
    assert.match(cs, /BeginTransactionAsync/);
    assert.match(cs, /CONCURRENCY_CONFLICT/);
    assert.match(cs, /INVALID_TRANSITION/);

    // EX-04 & EX-05: Outbox job dispatcher + Resilient external HTTP client
    assert.match(models, /class DomainOutboxJob/);
    assert.match(dbCtx, /DbSet<DomainOutboxJob>/);
    assert.match(cs, /class ScheduledJobDispatcher/);
    assert.match(cs, /class DomainJobWorkerService\(.*\) : BackgroundService/);
    assert.match(cs, /AddStandardResilienceHandler\(\)/);
    assert.match(cs, /class ResilientExternalApiClient/);
    assert.match(cs, /requires an idempotency contract/);

    // T-02, T-04, T-06: Real NUnit assertions (no Assert.Pass stubs), Integration outbox test, Playwright journeys
    assert.ok(!nunit.includes('Assert.Pass()'), 'NUnit acceptance tests must use real validator/machine assertions');
    assert.match(nunit, /new .*Validator\(\)/);
    assert.match(nunit, /Machine\(\)\.Configure/);
    assert.ok(!integration.includes('Assert.Pass()'), 'Integration tests must exercise outbox idempotency');
    assert.match(integration, /ScheduledJobDispatcher/);
    assert.match(e2e, /returnUrl/);
    assert.match(e2e, /create-/);
  } finally {
    store.close();
  }
});
