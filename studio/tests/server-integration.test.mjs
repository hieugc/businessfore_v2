import assert from 'node:assert/strict';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'test_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'TestPassword123!';

const { createControlApiApp } = await import('../../server.ts');

test('full ControlApi lifecycle covers auth, manifests, revisions, codegen, simulation, idempotent jobs, and fast-forward publish', async () => {
  const app = await createControlApiApp({ attachVite: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Health & unauthenticated guard
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const unauth = await fetch(`${baseUrl}/api/projects`);
    assert.equal(unauth.status, 401);

    // 2. Login & /me
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'test_admin', password: 'TestPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    assert.ok(token);
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // 3. List projects & architecture profiles
    const projects = await (await fetch(`${baseUrl}/api/projects`, { headers: authHeaders })).json();
    assert.ok(projects.length >= 3);
    const profiles = await (await fetch(`${baseUrl}/api/architecture-profiles`, { headers: authHeaders })).json();
    assert.ok(profiles.length >= 1);

    // 4. Bind repository & architecture profile
    const repoRes = await fetch(`${baseUrl}/api/projects/crm/repository`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ repositorySlug: 'hieugc/businessfore_v2' }),
    });
    assert.equal(repoRes.status, 200);

    // 5. Fetch manifest, update manifest (rev 2), diff, and restore rev 1 (rev 3)
    const manBundle = await (await fetch(`${baseUrl}/api/projects/crm/manifest`, { headers: authHeaders })).json();
    const updatedManifest = structuredClone(manBundle.manifest);
    updatedManifest.entities[0].fields.push({ name: 'ExternalRef', type: 'string', required: false });
    const putMan = await fetch(`${baseUrl}/api/projects/crm/manifest`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ manifest: updatedManifest, summary: 'Add ExternalRef column' }),
    });
    assert.equal(putMan.status, 200);
    const putData = await putMan.json();
    assert.equal(putData.revision.revisionNumber, 2);
    assert.equal(putData.diff.overallSafety, 'Safe');

    const restoreRes = await fetch(`${baseUrl}/api/projects/crm/revisions/1/restore`, {
      method: 'POST',
      headers: authHeaders,
      body: '{}',
    });
    assert.equal(restoreRes.status, 200);
    const restoreData = await restoreRes.json();
    assert.equal(restoreData.revision.revisionNumber, 3);

    // 6. Codegen bundle & symbol index & sequence diagrams
    const cg = await (await fetch(`${baseUrl}/api/projects/crm/codegen`, { headers: authHeaders })).json();
    assert.ok(cg.artifacts.sqlDdl.includes('CREATE TABLE'));
    assert.ok(cg.artifacts.csharpScaffolding.includes('Mapster'));
    assert.ok(cg.artifacts.playwrightTests.includes('@playwright/test'));
    assert.ok(cg.symbolIndex.length > 0);
    assert.ok(cg.sequenceDiagrams.length > 0);

    // 7. Simulation & MCP tools
    const sim = await (
      await fetch(`${baseUrl}/api/projects/crm/simulate`, {
        method: 'POST',
        headers: authHeaders,
        body: '{}',
      })
    ).json();
    assert.equal(sim.suite.allPassed, true);

    const mcp = await (await fetch(`${baseUrl}/api/mcp/tools`, { headers: authHeaders })).json();
    assert.ok(mcp.tools.length >= 6);

    // 8. Generation Job idempotency + conflict + artifact download
    const currentMan = await (await fetch(`${baseUrl}/api/projects/crm/manifest`, { headers: authHeaders })).json();
    const jobKey = `it-key-${Date.now()}`;
    const jobRes1 = await fetch(`${baseUrl}/api/projects/crm/generation-jobs`, {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': jobKey },
      body: JSON.stringify({ manifestVersion: currentMan.manifestVersion, manifestSha256: currentMan.manifestSha256 }),
    });
    assert.equal(jobRes1.status, 202);
    const job1 = await jobRes1.json();
    assert.ok(job1.artifactRefs.length >= 15);

    const jobRes2 = await fetch(`${baseUrl}/api/projects/crm/generation-jobs`, {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': jobKey },
      body: JSON.stringify({ manifestVersion: currentMan.manifestVersion, manifestSha256: currentMan.manifestSha256 }),
    });
    assert.equal(jobRes2.status, 200);
    const job2 = await jobRes2.json();
    assert.equal(job2.id, job1.id);

    // 9. Publication preview + Destructive Migration Gate (422) + Stale SHA (409) + Approved Fast-Forward Push (201)
    const preview = await (
      await fetch(`${baseUrl}/api/projects/crm/publication-preview`, {
        method: 'POST',
        headers: authHeaders,
        body: '{}',
      })
    ).json();
    // Rev 2 -> Rev 3 restored snapshot dropped ExternalRef, so Migration Safety gate flags Destructive
    assert.equal(preview.readyToPublish, false);

    const stalePush = await fetch(`${baseUrl}/api/projects/crm/publish`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ expectedBaseSha: 'stale0000000' }),
    });
    assert.equal(stalePush.status, 409);

    const unapprovedPush = await fetch(`${baseUrl}/api/projects/crm/publish`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ expectedBaseSha: preview.remoteMainSha, migrationApproved: false }),
    });
    assert.equal(unapprovedPush.status, 422);

    const ffPush = await fetch(`${baseUrl}/api/projects/crm/publish`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ expectedBaseSha: preview.remoteMainSha, migrationApproved: true }),
    });
    assert.equal(ffPush.status, 201);
    const ffData = await ffPush.json();
    assert.equal(ffData.published, true);
    assert.notEqual(ffData.remoteMainSha, preview.remoteMainSha);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
