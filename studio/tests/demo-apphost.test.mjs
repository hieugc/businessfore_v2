import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'demo_test_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'DemoTestPassword123!';

const {
  buildSourceTreePreview,
  buildStandaloneAppFiles,
  deriveIsolatedDemoPorts,
  exportStandaloneAppZip,
} = await import('../../compiler.ts');
const { resolveDbPath, resolveRepoRoot } = await import('../../backend/control-api/app.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const crmManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
const inventoryManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'inventory.json'), 'utf8'));
const crmFixtures = JSON.parse(fs.readFileSync(path.join(root, 'business', 'fixtures', 'crm.json'), 'utf8'));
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

test('C-04: CRM and Inventory emit isolated Aspire AppHost wiring, Compose project/volumes/ports, and deterministic ZIP archives', async () => {
  const crmPorts = deriveIsolatedDemoPorts('crm');
  const invPorts = deriveIsolatedDemoPorts('inventory');
  assert.notEqual(crmPorts.apiPort, invPorts.apiPort);
  assert.notEqual(crmPorts.frontendPort, invPorts.frontendPort);
  assert.notEqual(crmPorts.dbPort, invPorts.dbPort);

  const crmFiles = buildStandaloneAppFiles(crmManifest, settings, profile, crmFixtures);
  const invFiles = buildStandaloneAppFiles(inventoryManifest, settings, profile, inventoryFixtures);

  // Aspire AppHost files present & isolated per project
  assert.ok(crmFiles['backend/src/Crm.AppHost/Crm.AppHost.csproj']?.includes('Aspire.AppHost.Sdk'));
  assert.ok(crmFiles['backend/src/Crm.AppHost/Program.cs']?.includes('"crm-pg"'));
  assert.ok(crmFiles['backend/src/Crm.AppHost/Program.cs']?.includes('"crm-api"'));
  assert.ok(crmFiles['backend/src/Crm.AppHost/Program.cs']?.includes('"crm-ui"'));
  assert.ok(crmFiles['backend/src/Crm.AppHost/Program.cs']?.includes('ContainerLifetime.Persistent'));

  assert.ok(invFiles['backend/src/Inventory.AppHost/Inventory.AppHost.csproj']?.includes('Aspire.AppHost.Sdk'));
  assert.ok(invFiles['backend/src/Inventory.AppHost/Program.cs']?.includes('"inventory-pg"'));
  assert.ok(invFiles['backend/src/Inventory.AppHost/Program.cs']?.includes('"inventory-api"'));
  assert.ok(invFiles['backend/src/Inventory.AppHost/Program.cs']?.includes('"inventory-ui"'));

  // Compose stacks isolated cleanly
  assert.ok(crmFiles['docker-compose.yml'].includes('name: businessforge-crm'));
  assert.ok(crmFiles['docker-compose.yml'].includes('crm_pgdata:'));
  assert.ok(crmFiles['docker-compose.yml'].includes(`:-${crmPorts.apiPort}}:8080`));

  assert.ok(invFiles['docker-compose.yml'].includes('name: businessforge-inventory'));
  assert.ok(invFiles['docker-compose.yml'].includes('inventory_pgdata:'));
  assert.ok(invFiles['docker-compose.yml'].includes(`:-${invPorts.apiPort}}:8080`));

  // Source tree preview includes AppHost
  const tree = buildSourceTreePreview(crmManifest, profile, settings);
  assert.ok(tree.some((e) => e.path === 'backend/src/Crm.AppHost/Program.cs' && e.layer === 'App.AppHost'));

  // Standalone ZIP contains AppHost and remains deterministic
  const zip1 = await exportStandaloneAppZip(crmManifest, settings, profile, crmFixtures);
  const zip2 = await exportStandaloneAppZip(crmManifest, settings, profile, crmFixtures);
  assert.equal(Buffer.compare(zip1, zip2), 0);
  const loaded = await JSZip.loadAsync(zip1);
  assert.ok(loaded.file('backend/src/Crm.AppHost/Program.cs'));
  assert.ok(loaded.file('backend/src/Crm.AppHost/Crm.AppHost.csproj'));
});

test('C-04: CLI demo command isolates CRM and Inventory artifacts/receipts and honors preserve vs reset dbMode independently', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-c04-demo-'));
  const crmOut = path.join(tmpRoot, 'crm-demo');
  const invOut = path.join(tmpRoot, 'inventory-demo');

  try {
    // 1. Run CRM & Inventory demos with preserve mode
    const crmRun1 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'demo', 'crm', '--out', crmOut, '--db-mode', 'preserve', '--verify'],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(crmRun1.status, 0, `stderr: ${crmRun1.stderr}\nstdout: ${crmRun1.stdout}`);
    const crmReceipt1 = JSON.parse(crmRun1.stdout);
    assert.equal(crmReceipt1.projectId, 'crm');
    assert.equal(crmReceipt1.gateStatus, 'Passed');
    assert.equal(crmReceipt1.dataState.demoRecordCount, 1);
    assert.equal(crmReceipt1.dataState.persistedAcrossRestart, false);
    assert.ok(fs.existsSync(path.join(crmOut, 'reports/demo-profile.json')));
    assert.ok(fs.existsSync(path.join(crmOut, 'reports/demo-receipt.json')));
    assert.ok(fs.existsSync(path.join(crmOut, 'backend/src/Crm.AppHost/Program.cs')));

    const invRun1 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'demo', 'inventory', '--out', invOut, '--db-mode', 'preserve', '--verify'],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(invRun1.status, 0, `stderr: ${invRun1.stderr}\nstdout: ${invRun1.stdout}`);
    const invReceipt1 = JSON.parse(invRun1.stdout);
    assert.equal(invReceipt1.projectId, 'inventory');
    assert.equal(invReceipt1.gateStatus, 'Passed');
    assert.equal(invReceipt1.dataState.demoRecordCount, 1);

    // Confirm CRM and Inventory URLs/ports never collide
    const overlap = crmReceipt1.urls.filter((u) => invReceipt1.urls.includes(u));
    assert.equal(overlap.length, 0, `Expected isolated URLs, got overlap: ${JSON.stringify(overlap)}`);

    // 2. Restart CRM in preserve mode -> previous record persists while inventory remains at 1
    const crmRun2 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'demo', 'crm', '--out', crmOut, '--db-mode', 'preserve', '--verify'],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(crmRun2.status, 0, `stderr: ${crmRun2.stderr}`);
    const crmReceipt2 = JSON.parse(crmRun2.stdout);
    assert.equal(crmReceipt2.dataState.persistedAcrossRestart, true);
    assert.equal(crmReceipt2.dataState.demoRecordCount, 2);

    const invStateAfterCrmRestart = JSON.parse(
      fs.readFileSync(path.join(invOut, '.demo-state/inventory-volume.json'), 'utf8')
    );
    assert.equal(invStateAfterCrmRestart.demoRecords.length, 1);

    // 3. Reset ONLY CRM -> CRM resets back to 1 record while Inventory stays intact
    const crmReset = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'demo', 'crm', '--out', crmOut, '--db-mode', 'reset', '--verify'],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(crmReset.status, 0, `stderr: ${crmReset.stderr}`);
    const crmReceiptReset = JSON.parse(crmReset.stdout);
    assert.equal(crmReceiptReset.dbMode, 'reset');
    assert.equal(crmReceiptReset.dataState.persistedAcrossRestart, false);
    assert.equal(crmReceiptReset.dataState.demoRecordCount, 1);

    const invStateAfterCrmReset = JSON.parse(
      fs.readFileSync(path.join(invOut, '.demo-state/inventory-volume.json'), 'utf8')
    );
    assert.equal(invStateAfterCrmReset.demoRecords.length, 1);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Startup guardrails ignore injected root slash BUSINESSFORGE_ROOT=/ and BUSINESSFORGE_DB_PATH=/', () => {
  const prevRoot = process.env.BUSINESSFORGE_ROOT;
  const prevDb = process.env.BUSINESSFORGE_DB_PATH;
  const prevTestMode = process.env.BUSINESSFORGE_TEST_MODE;
  try {
    process.env.BUSINESSFORGE_ROOT = '/';
    process.env.BUSINESSFORGE_DB_PATH = '/';
    process.env.BUSINESSFORGE_TEST_MODE = '0';

    const resolvedRoot = resolveRepoRoot();
    assert.notEqual(resolvedRoot, '/');
    assert.ok(fs.existsSync(path.join(resolvedRoot, 'package.json')));

    const resolvedDb = resolveDbPath(resolvedRoot);
    assert.notEqual(resolvedDb, '/');
    assert.equal(resolvedDb, path.join(resolvedRoot, '.businessforge', 'studio.db'));
  } finally {
    if (prevRoot === undefined) delete process.env.BUSINESSFORGE_ROOT;
    else process.env.BUSINESSFORGE_ROOT = prevRoot;
    if (prevDb === undefined) delete process.env.BUSINESSFORGE_DB_PATH;
    else process.env.BUSINESSFORGE_DB_PATH = prevDb;
    if (prevTestMode === undefined) delete process.env.BUSINESSFORGE_TEST_MODE;
    else process.env.BUSINESSFORGE_TEST_MODE = prevTestMode;
  }
});
