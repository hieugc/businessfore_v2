import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'rbac_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'AdminPassword123!';

const { createControlApiApp } = await import('../../server.ts');

async function startTestServer(options) {
  const app = await createControlApiApp({ attachVite: false, ...options });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  return {
    app,
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      app.store?.close();
    },
  };
}

async function loginAs(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Expected login 200 for ${username}`);
  const data = await res.json();
  return { token: data.token, user: data.user };
}

test('RBAC permission matrix enforces Viewer, Editor, and Admin boundaries across routes', async () => {
  const instance = await startTestServer({ dbPath: ':memory:' });
  try {
    const admin = await loginAs(instance.baseUrl, 'rbac_admin', 'AdminPassword123!');
    const adminHeaders = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };

    // Admin creates a Viewer and an Editor
    const createViewerRes = await fetch(`${instance.baseUrl}/api/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ username: 'viewer_one', password: 'ViewerPassword123!', role: 'Viewer' }),
    });
    assert.equal(createViewerRes.status, 201);

    const createEditorRes = await fetch(`${instance.baseUrl}/api/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ username: 'editor_one', password: 'EditorPassword123!', role: 'Editor' }),
    });
    assert.equal(createEditorRes.status, 201);

    const viewer = await loginAs(instance.baseUrl, 'viewer_one', 'ViewerPassword123!');
    const editor = await loginAs(instance.baseUrl, 'editor_one', 'EditorPassword123!');
    const viewerHeaders = { Authorization: `Bearer ${viewer.token}`, 'Content-Type': 'application/json' };
    const editorHeaders = { Authorization: `Bearer ${editor.token}`, 'Content-Type': 'application/json' };

    // Viewer can read projects, manifests, codegen, jobs, simulate, mcp tools
    assert.equal((await fetch(`${instance.baseUrl}/api/projects`, { headers: viewerHeaders })).status, 200);
    assert.equal((await fetch(`${instance.baseUrl}/api/projects/crm/codegen`, { headers: viewerHeaders })).status, 200);
    assert.equal((await fetch(`${instance.baseUrl}/api/mcp/tools`, { headers: viewerHeaders })).status, 200);
    assert.equal((await fetch(`${instance.baseUrl}/api/projects/crm/simulate`, { method: 'POST', headers: viewerHeaders, body: '{}' })).status, 200);

    // Viewer is forbidden (403) on Editor mutations and Admin user management
    assert.equal(
      (await fetch(`${instance.baseUrl}/api/projects`, {
        method: 'POST',
        headers: viewerHeaders,
        body: JSON.stringify({ slug: 'blocked-app', name: 'Blocked App' }),
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${instance.baseUrl}/api/projects/crm/publication-preview`, {
        method: 'POST',
        headers: viewerHeaders,
        body: '{}',
      })).status,
      403
    );
    assert.equal((await fetch(`${instance.baseUrl}/api/users`, { headers: viewerHeaders })).status, 403);

    // Editor can create project and update settings, but is forbidden (403) on /api/users & /api/auth/register
    assert.equal(
      (await fetch(`${instance.baseUrl}/api/projects`, {
        method: 'POST',
        headers: editorHeaders,
        body: JSON.stringify({ slug: 'editor-app', name: 'Editor App' }),
      })).status,
      201
    );
    assert.equal((await fetch(`${instance.baseUrl}/api/users`, { headers: editorHeaders })).status, 403);
    assert.equal(
      (await fetch(`${instance.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: editorHeaders,
        body: JSON.stringify({ username: 'sneaky_admin', password: 'Password123!', role: 'Admin' }),
      })).status,
      403
    );

    // Admin has full user management access
    const usersListRes = await fetch(`${instance.baseUrl}/api/users`, { headers: adminHeaders });
    assert.equal(usersListRes.status, 200);
    const usersList = await usersListRes.json();
    assert.equal(usersList.length, 3);
  } finally {
    await instance.stop();
  }
});

test('SQLite persistence survives full server restart for users, manifests, revisions, jobs, and publications', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-sqlite-test-'));
  const dbPath = path.join(tempDir, 'studio-restart.db');
  const sharedJwtSecret = 'test-shared-jwt-secret-for-restart-continuity';

  try {
    // Boot #1: create user, project revision, generation job, and publish commit
    const boot1 = await startTestServer({ dbPath, jwtSecret: sharedJwtSecret });
    let createdJobId = '';
    let publishedSha = '';
    let createdProjectSlug = 'persisted-orders';

    try {
      const admin = await loginAs(boot1.baseUrl, 'rbac_admin', 'AdminPassword123!');
      const headers = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };

      // Create user
      const userRes = await fetch(`${boot1.baseUrl}/api/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: 'persisted_editor', password: 'PersistPass123!', role: 'Editor' }),
      });
      assert.equal(userRes.status, 201);

      // Create custom project
      const projRes = await fetch(`${boot1.baseUrl}/api/projects`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ slug: createdProjectSlug, name: 'Persisted Orders', description: 'SQLite durability check' }),
      });
      assert.equal(projRes.status, 201);

      // Update manifest -> rev #2
      const bundle1 = await (await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/manifest`, { headers })).json();
      const nextManifest = structuredClone(bundle1.manifest);
      nextManifest.entities[0].fields.push({ name: 'OrderCode', type: 'string', required: false });
      const putRes = await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/manifest`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ manifest: nextManifest, summary: 'Persist OrderCode column' }),
      });
      assert.equal(putRes.status, 200);

      const bundle2 = await (await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/manifest`, { headers })).json();

      // Create generation job
      const jobRes = await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/generation-jobs`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': 'persist-job-1' },
        body: JSON.stringify({ manifestVersion: bundle2.manifestVersion, manifestSha256: bundle2.manifestSha256 }),
      });
      assert.equal(jobRes.status, 202);
      const jobData = await jobRes.json();
      createdJobId = jobData.id;

      // Publish fast-forward commit
      const preview = await (
        await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/publication-preview`, {
          method: 'POST',
          headers,
          body: '{}',
        })
      ).json();
      const pushRes = await fetch(`${boot1.baseUrl}/api/projects/${createdProjectSlug}/publish`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expectedBaseSha: preview.remoteMainSha }),
      });
      assert.equal(pushRes.status, 201);
      publishedSha = (await pushRes.json()).remoteMainSha;
    } finally {
      await boot1.stop();
    }

    // Boot #2 against the SAME SQLite file: verify everything survived
    const boot2 = await startTestServer({ dbPath, jwtSecret: sharedJwtSecret });
    try {
      // Created editor can log in on boot #2
      const editorLogin = await loginAs(boot2.baseUrl, 'persisted_editor', 'PersistPass123!');
      assert.equal(editorLogin.user.role, 'Editor');
      const headers = { Authorization: `Bearer ${editorLogin.token}` };

      // Custom project and rev #2 manifest survived
      const bundleAfter = await (
        await fetch(`${boot2.baseUrl}/api/projects/${createdProjectSlug}/manifest`, { headers })
      ).json();
      assert.equal(bundleAfter.project.name, 'Persisted Orders');
      assert.ok(bundleAfter.manifest.entities[0].fields.some((f) => f.name === 'OrderCode'));
      assert.equal(bundleAfter.remoteMainSha, publishedSha);
      assert.equal(bundleAfter.publicationHistory.length, 1);

      const revsAfter = await (
        await fetch(`${boot2.baseUrl}/api/projects/${createdProjectSlug}/revisions`, { headers })
      ).json();
      assert.equal(revsAfter.length, 2);
      assert.equal(revsAfter[0].revisionNumber, 2);

      // Generation job and its downloadable artifact content survived
      const jobAfterRes = await fetch(`${boot2.baseUrl}/api/generation-jobs/${createdJobId}`, { headers });
      assert.equal(jobAfterRes.status, 200);
      const jobAfter = await jobAfterRes.json();
      assert.ok(jobAfter.artifactRefs.length >= 15);

      const ddlRef = jobAfter.artifactRefs.find((a) => a.kind === 'database-ddl');
      assert.ok(ddlRef);
      const ddlText = await (
        await fetch(`${boot2.baseUrl}/api/generation-jobs/${createdJobId}/artifacts/${ddlRef.id}/content`, { headers })
      ).text();
      assert.ok(ddlText.includes('"order_code"'));
    } finally {
      await boot2.stop();
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
