import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'cli_mcp_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'CliMcpPassword123!';

const {
  buildStandaloneAppFiles,
  emitCodeBundle,
} = await import('../../compiler.ts');
const { createControlApiApp } = await import('../../server.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const inventoryManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'inventory.json'), 'utf8'));
const inventoryFixtures = JSON.parse(fs.readFileSync(path.join(root, 'business', 'fixtures', 'inventory.json'), 'utf8'));
const profile = JSON.parse(
  fs.readFileSync(
    path.join(root, 'business', 'architecture', 'profiles', 'modular-monolith-clean-ddd-vslice-1.0.0.json'),
    'utf8'
  )
);
const settings = {
  databaseProvider: 'PostgreSQL',
  buildConfiguration: 'Release',
  generateBackend: true,
  generateFrontend: true,
};

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('C-01: CLI projects create validates slug, creates manifest exclusively, and rejects duplicate slug', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-c01-create-'));
  try {
    const createRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'create', 'billing-app', '--name', 'Billing App', '--projects-dir', tmpDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(createRes.status, 0, `stderr: ${createRes.stderr}`);
    const createdJson = JSON.parse(createRes.stdout);
    assert.equal(createdJson.slug, 'billing-app');
    assert.ok(fs.existsSync(path.join(tmpDir, 'billing-app.json')));

    // Duplicate create with same slug must fail with conflict and not create a second file
    const dupRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'create', 'billing-app', '--projects-dir', tmpDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.notEqual(dupRes.status, 0);
    assert.equal(fs.readdirSync(tmpDir).length, 1);

    // Invalid slug must fail
    const badSlugRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'create', 'INVALID_SLUG!', '--projects-dir', tmpDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.notEqual(badSlugRes.status, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('C-01: CLI projects import analyzes source repo without mutating source bytes, supports preview and --apply', () => {
  const tmpProjectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-c01-proj-'));
  const tmpSourceRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-c01-src-'));
  try {
    const csFile = path.join(tmpSourceRepo, 'Order.cs');
    const tsFile = path.join(tmpSourceRepo, 'models.ts');
    fs.writeFileSync(
      csFile,
      `public class Order {\n  public Guid Id { get; set; }\n  public string OrderNumber { get; set; } = "";\n  public decimal TotalAmount { get; set; }\n}\n`,
      'utf8'
    );
    fs.writeFileSync(
      tsFile,
      `export interface Customer {\n  id: string;\n  email: string;\n  loyaltyPoints?: number;\n}\n`,
      'utf8'
    );
    const csHashBefore = sha256File(csFile);
    const tsHashBefore = sha256File(tsFile);

    // 1. Preview mode (no --apply): returns ImportPlan without writing to tmpProjectsDir
    const previewRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'import', tmpSourceRepo, '--slug', 'commerce-import', '--projects-dir', tmpProjectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(previewRes.status, 0, `stderr: ${previewRes.stderr}`);
    const plan = JSON.parse(previewRes.stdout);
    assert.equal(plan.applied, false);
    assert.equal(plan.targetSlug, 'commerce-import');
    assert.ok(plan.detected.some((d) => d.entityId === 'Order'));
    assert.ok(plan.detected.some((d) => d.entityId === 'Customer'));
    assert.equal(fs.existsSync(path.join(tmpProjectsDir, 'commerce-import.json')), false);

    // Source files untouched
    assert.equal(sha256File(csFile), csHashBefore);
    assert.equal(sha256File(tsFile), tsHashBefore);

    // 2. Apply mode: persists validated manifest
    const applyRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'import', tmpSourceRepo, '--slug', 'commerce-import', '--apply', '--projects-dir', tmpProjectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(applyRes.status, 0, `stderr: ${applyRes.stderr}`);
    const appliedPlan = JSON.parse(applyRes.stdout);
    assert.equal(appliedPlan.applied, true);
    assert.equal(fs.existsSync(path.join(tmpProjectsDir, 'commerce-import.json')), true);

    // 3. Re-applying duplicate slug must fail with conflict
    const conflictRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'projects', 'import', tmpSourceRepo, '--slug', 'commerce-import', '--apply', '--projects-dir', tmpProjectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.notEqual(conflictRes.status, 0);
    assert.equal(sha256File(csFile), csHashBefore);
    assert.equal(sha256File(tsFile), tsHashBefore);
  } finally {
    fs.rmSync(tmpProjectsDir, { recursive: true, force: true });
    fs.rmSync(tmpSourceRepo, { recursive: true, force: true });
  }
});

test('C-05: MCP create_job enforces idempotencyKey replay/conflict, get_job, describe_project, and RBAC', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const adminSession = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'cli_mcp_admin', password: 'CliMcpPassword123!' }),
    }).then((r) => r.json());

    await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({ username: 'cli_mcp_viewer', password: 'ViewerPassword123!', role: 'Viewer' }),
    });
    const viewerSession = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'cli_mcp_viewer', password: 'ViewerPassword123!' }),
    }).then((r) => r.json());

    // 1. Compact describe_project context
    const descRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'businessforge.describe_project', arguments: { projectId: 'inventory' } },
      }),
    }).then((r) => r.json());
    assert.equal(descRpc.result.isError, false);
    assert.equal(descRpc.result.structuredContent.projectId, 'inventory');
    assert.ok(Array.isArray(descRpc.result.structuredContent.entityIds));
    assert.ok(descRpc.result.structuredContent.irDigest);

    // 2. Viewer cannot call Editor-only create_job
    const deniedJobRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'businessforge.create_job', arguments: { projectId: 'inventory', idempotencyKey: 'mcp-key-1' } },
      }),
    }).then((r) => r.json());
    assert.equal(deniedJobRpc.error.code, -32001);

    // 3. First create_job creates a single job
    const job1Rpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'businessforge.create_job', arguments: { projectId: 'inventory', idempotencyKey: 'mcp-key-1' } },
      }),
    }).then((r) => r.json());
    assert.equal(job1Rpc.result.isError, false);
    assert.equal(job1Rpc.result.structuredContent.replayed, false);
    const createdJobId = job1Rpc.result.structuredContent.job.id;

    // 4. Duplicate create_job with same idempotencyKey replays the exact same job (no second job)
    const job2Rpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'businessforge.create_job', arguments: { projectId: 'inventory', idempotencyKey: 'mcp-key-1' } },
      }),
    }).then((r) => r.json());
    assert.equal(job2Rpc.result.structuredContent.replayed, true);
    assert.equal(job2Rpc.result.structuredContent.job.id, createdJobId);

    // 5. Same idempotencyKey with different project must return conflict (-32003)
    const conflictJobRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'businessforge.create_job', arguments: { projectId: 'crm', idempotencyKey: 'mcp-key-1' } },
      }),
    }).then((r) => r.json());
    assert.equal(conflictJobRpc.error.code, -32003);

    // 6. get_job retrieves job within workspace scope
    const getJobRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'businessforge.get_job', arguments: { jobId: createdJobId } },
      }),
    }).then((r) => r.json());
    assert.equal(getJobRpc.result.structuredContent.id, createdJobId);
    assert.ok(getJobRpc.result.structuredContent.artifactRefs.length > 0);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});

test('FE-03/DF-05: Emitter generates EditForm with 409 conflict preservation and standalone frontend compiles & builds via Vite', () => {
  const bundle = emitCodeBundle(inventoryManifest, settings, profile, inventoryFixtures);
  assert.ok(bundle.artifacts.reactPages.includes('ProductEditForm'));
  assert.ok(bundle.artifacts.reactPages.includes('409'));

  const files = buildStandaloneAppFiles(inventoryManifest, settings, profile, inventoryFixtures);
  const tmpAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-df05-frontend-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      if (!relPath.startsWith('frontend/')) continue;
      const full = path.join(tmpAppDir, relPath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }

    const frontendDir = path.join(tmpAppDir, 'frontend');
    // Symlink root node_modules so tsc & vite run cleanly offline
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(frontendDir, 'node_modules'), 'dir');

    const tscBin = path.join(root, 'node_modules', '.bin', 'tsc');
    const viteBin = path.join(root, 'node_modules', '.bin', 'vite');

    execFileSync(tscBin, ['--noEmit'], { cwd: frontendDir, stdio: 'pipe' });
    execFileSync(viteBin, ['build'], { cwd: frontendDir, stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(frontendDir, 'dist', 'index.html')));
  } finally {
    fs.rmSync(tmpAppDir, { recursive: true, force: true });
  }
});
