import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'af_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'AfTestPassword123!';

const {
  OPERATOR_REGISTRY,
  buildFlowDraftFromPrompt,
  buildSourceTreePreview,
  checkConformance,
  emitCodeBundle,
  emitElsaArtifacts,
  exportStandaloneAppZip,
  simulateBusinessFlow,
  validateManifest,
} = await import('../../compiler.ts');

const { createControlApiApp } = await import('../../server.ts');

const crmManifest = JSON.parse(fs.readFileSync(path.resolve('business/projects/crm.json'), 'utf8'));
const crmFixtures = JSON.parse(fs.readFileSync(path.resolve('business/fixtures/crm.json'), 'utf8'));
const defaultSettings = {
  databaseProvider: 'PostgreSQL',
  buildConfiguration: 'Release',
  generateBackend: true,
  generateFrontend: true,
};

test('AF-01: OPERATOR_REGISTRY exposes 17 typed operators across 4 categories', () => {
  assert.equal(OPERATOR_REGISTRY.length, 17);
  const categories = new Set(OPERATOR_REGISTRY.map((o) => o.category));
  assert.deepEqual(
    Array.from(categories).sort(),
    ['Business Operations', 'Control Flow', 'Data Operations', 'Error Handling']
  );
  const switchMeta = OPERATOR_REGISTRY.find((o) => o.kind === 'switch');
  assert.equal(switchMeta?.elsaActivityType, 'Elsa.Switch');
  const tryMeta = OPERATOR_REGISTRY.find((o) => o.kind === 'tryCatch');
  assert.ok(tryMeta?.outputPorts.some((p) => p.branch === 'catch'));
});

test('AF-01/AF-02: validator and simulator execute switch, forEach, transform, notification, tryCatch, and subflow', () => {
  const subflow = {
    id: 'FLOW_SUB_AUDIT',
    name: 'AuditSubflow',
    entityId: 'Deal',
    nodes: [
      { id: 's_start', kind: 'start', label: 'Sub Start', x: 20, y: 20, config: { triggerMethod: 'POST', triggerPath: '/api/sub/audit', entityId: 'Deal' } },
      { id: 's_end', kind: 'end', label: 'Sub End', x: 240, y: 20, config: { statusCode: 200, outputExpression: '"Audited"' } },
    ],
    edges: [{ id: 'se1', fromNodeId: 's_start', toNodeId: 's_end', branch: 'default' }],
  };

  const mainFlow = {
    id: 'FLOW_RICH_ORDER',
    name: 'RichOrderProcess',
    entityId: 'Deal',
    nodes: [
      { id: 'n_start', kind: 'start', label: 'Start', x: 0, y: 0, config: { triggerMethod: 'POST', triggerPath: '/api/crm/rich-order', entityId: 'Deal' } },
      { id: 'n_trans', kind: 'transform', label: 'Map DTO', x: 200, y: 0, config: { varName: 'mapped', transformMapping: { tier: 'input.tier', source: '"Studio"' } } },
      { id: 'n_loop', kind: 'forEach', label: 'Loop Items', x: 400, y: 0, config: { collectionExpression: 'input.items', itemVarName: 'item', maxIterations: 10 } },
      { id: 'n_body', kind: 'execution', label: 'Compute Item', x: 400, y: 150, config: { executionKind: 'compute', target: 'Deal', assignResultTo: 'itemOut' } },
      { id: 'n_sub', kind: 'subflow', label: 'Run Audit', x: 600, y: 0, config: { subflowId: 'FLOW_SUB_AUDIT', assignResultTo: 'auditRes' } },
      { id: 'n_try', kind: 'tryCatch', label: 'Try Validate', x: 800, y: 0, config: { retryCount: 1 } },
      { id: 'n_val', kind: 'validation', label: 'Check Amount', x: 1000, y: 0, config: { leftOperand: 'input.amount', errorCode: 'BAD_AMOUNT', errorMessage: 'Amount must be >= 0' } },
      { id: 'n_switch', kind: 'switch', label: 'Route Tier', x: 1200, y: 0, config: { leftOperand: 'mapped.tier', switchCases: ['VIP', 'Standard'] } },
      { id: 'n_notif', kind: 'notification', label: 'Notify VIP', x: 1400, y: -60, config: { notificationChannel: 'email', recipientExpression: 'input.email', expression: '"VIP order"' } },
      { id: 'n_end_vip', kind: 'end', label: 'End VIP', x: 1600, y: -60, config: { statusCode: 200, outputExpression: '"VIP_OK"' } },
      { id: 'n_end_std', kind: 'end', label: 'End Standard', x: 1400, y: 80, config: { statusCode: 200, outputExpression: '"STD_OK"' } },
      { id: 'n_end_catch', kind: 'end', label: 'End Caught', x: 1000, y: 160, config: { statusCode: 422, outputExpression: 'lastError' } },
      { id: 'n_orphan', kind: 'variable', label: 'Orphan', x: 0, y: 300, config: { varName: 'x', varType: 'int', expression: '1' } },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n_start', toNodeId: 'n_trans', branch: 'default' },
      { id: 'e2', fromNodeId: 'n_trans', toNodeId: 'n_loop', branch: 'default' },
      { id: 'e3', fromNodeId: 'n_loop', toNodeId: 'n_body', branch: 'loop' },
      { id: 'e4', fromNodeId: 'n_loop', toNodeId: 'n_sub', branch: 'done' },
      { id: 'e5', fromNodeId: 'n_sub', toNodeId: 'n_try', branch: 'default' },
      { id: 'e6', fromNodeId: 'n_try', toNodeId: 'n_val', branch: 'default' },
      { id: 'e7', fromNodeId: 'n_try', toNodeId: 'n_end_catch', branch: 'catch' },
      { id: 'e8', fromNodeId: 'n_val', toNodeId: 'n_switch', branch: 'default' },
      { id: 'e9', fromNodeId: 'n_switch', toNodeId: 'n_notif', branch: 'case', caseValue: 'VIP' },
      { id: 'e10', fromNodeId: 'n_notif', toNodeId: 'n_end_vip', branch: 'default' },
      { id: 'e11', fromNodeId: 'n_switch', toNodeId: 'n_end_std', branch: 'default' },
    ],
  };

  const manifestWithRichFlows = {
    ...structuredClone(crmManifest),
    flows: [...(crmManifest.flows ?? []), subflow, mainFlow],
  };

  const validation = validateManifest(manifestWithRichFlows);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.ok(validation.warnings.some((w) => w.code === 'FLOW_UNREACHABLE_NODE' && w.path.includes('n_orphan')));

  // Happy path VIP
  const vipRes = simulateBusinessFlow(mainFlow, { amount: 500, tier: 'VIP', email: 'vip@acme.test', items: [1, 2] }, manifestWithRichFlows);
  assert.equal(vipRes.outcome, 'completed');
  assert.equal(vipRes.statusCode, 200);
  assert.equal(vipRes.output, 'VIP_OK');
  assert.ok(vipRes.visitedNodeIds.includes('n_body'));
  assert.ok(vipRes.visitedNodeIds.includes('n_notif'));

  // Try/Catch error path when amount < 0
  const errRes = simulateBusinessFlow(mainFlow, { amount: -10, tier: 'VIP', items: [] }, manifestWithRichFlows);
  assert.equal(errRes.statusCode, 422);
  assert.ok(errRes.visitedNodeIds.includes('n_end_catch'));
});

test('AF-03: buildFlowDraftFromPrompt and emitElsaArtifacts produce valid flow & Elsa Workflows 3.x JSON', () => {
  const flow = buildFlowDraftFromPrompt(
    'Validate customer email, loop items, if amount >= 5000 transition state and send approval email, else save',
    crmManifest
  );
  assert.ok(flow.nodes.some((n) => n.kind === 'validation'));
  assert.ok(flow.nodes.some((n) => n.kind === 'forEach'));
  assert.ok(flow.nodes.some((n) => n.kind === 'condition'));
  assert.ok(flow.nodes.some((n) => n.kind === 'notification'));
  assert.ok(flow.edges.length >= 6);

  const candidateManifest = { ...structuredClone(crmManifest), flows: [...(crmManifest.flows ?? []), flow] };
  const val = validateManifest(candidateManifest);
  assert.equal(val.valid, true, JSON.stringify(val.errors));

  const elsa = emitElsaArtifacts(candidateManifest);
  const parsedElsa = JSON.parse(elsa.elsaDefinitionsJson);
  assert.equal(parsedElsa.schemaVersion, '3.0');
  assert.ok(parsedElsa.workflows.some((w) => w.id === flow.id && w.root.type === 'Elsa.Flowchart'));
  assert.ok(elsa.elsaActivitiesCs.includes('ValidateBusinessRuleActivity'));
});

test('AF-04/AF-05: all 5 architecture profiles pass conformance and produce tailored SourceTree previews & deterministic ZIP', async () => {
  const profileDir = path.resolve('business/architecture/profiles');
  const files = fs.readdirSync(profileDir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 5, `Expected >= 5 profiles, found ${files.length}`);

  for (const file of files) {
    const profile = JSON.parse(fs.readFileSync(path.join(profileDir, file), 'utf8'));
    const conformance = checkConformance(crmManifest, profile, defaultSettings);
    assert.equal(conformance.architectureCompliant, true, `Conformance failed for ${file}: ${JSON.stringify(conformance)}`);

    const tree = buildSourceTreePreview(crmManifest, profile, defaultSettings);
    assert.ok(tree.some((e) => e.ownership === 'custom-owned'));
    assert.ok(tree.some((e) => e.path.endsWith('Dockerfile')));
    assert.ok(tree.some((e) => e.path.includes('.elsa.json')));
  }

  const defaultProfile = JSON.parse(fs.readFileSync(path.join(profileDir, 'modular-monolith-clean-ddd-vslice-1.0.0.json'), 'utf8'));
  const bundle = emitCodeBundle(crmManifest, defaultSettings, defaultProfile, crmFixtures);
  assert.ok(bundle.sourceTree.length >= 20);
  assert.ok(bundle.artifacts.elsaDefinitionsJson.includes('Elsa.Flowchart'));

  const zipBuf1 = await exportStandaloneAppZip(crmManifest, defaultSettings, defaultProfile, crmFixtures);
  const zipBuf2 = await exportStandaloneAppZip(crmManifest, defaultSettings, defaultProfile, crmFixtures);
  assert.equal(Buffer.compare(zipBuf1, zipBuf2), 0, 'Standalone ZIP export must be deterministic across identical inputs');

  const zip = await JSZip.loadAsync(zipBuf1);
  assert.ok(zip.file('Dockerfile'));
  assert.ok(zip.file('docker-compose.yml'));
  assert.ok(zip.file('.github/workflows/ci.yml'));
  assert.ok(zip.file('README.md'));
  assert.ok(zip.file('backend/Directory.Packages.props'));
  assert.ok(zip.file('backend/src/Crm.Web/Program.cs'));
  assert.ok(zip.file('backend/src/Crm.Web/Crm.Web.csproj'));
  assert.ok(zip.file('backend/workflows/crm.elsa.json'));
  assert.ok(zip.file('frontend/package.json'));
  assert.ok(zip.file('frontend/src/App.tsx'));
  assert.ok(zip.file('database/crm.schema.sql'));
});

test('AF-06: Control API exposes operators, NL flow draft, source tree, and authenticated standalone ZIP export', async () => {
  const app = await createControlApiApp({ attachVite: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'af_admin', password: 'AfTestPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const opsRes = await fetch(`${baseUrl}/api/compiler/operators`, { headers: authHeaders });
    assert.equal(opsRes.status, 200);
    const opsJson = await opsRes.json();
    assert.equal(opsJson.operators.length, 17);

    const treeRes = await fetch(`${baseUrl}/api/projects/crm/source-tree`, { headers: authHeaders });
    assert.equal(treeRes.status, 200);
    const treeJson = await treeRes.json();
    assert.ok(treeJson.entries.some((e) => e.path === 'frontend/package.json'));

    const draftRes = await fetch(`${baseUrl}/api/projects/crm/flows/draft`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ prompt: 'Validate email and if amount >= 2500 send email alert else save Lead' }),
    });
    assert.equal(draftRes.status, 200);
    const draftJson = await draftRes.json();
    assert.equal(draftJson.validation.valid, true);
    assert.ok(draftJson.flow.nodes.length >= 5);

    const pkgUnauth = await fetch(`${baseUrl}/api/projects/crm/package-preview`);
    assert.equal(pkgUnauth.status, 401);

    const pkgRes = await fetch(`${baseUrl}/api/projects/crm/package-preview`, { headers: authHeaders });
    assert.equal(pkgRes.status, 200);
    const pkgJson = await pkgRes.json();
    assert.equal(pkgJson.validation.valid, true);
    assert.equal(pkgJson.conformance.architectureCompliant, true);
    assert.ok(pkgJson.totalFiles >= 20);
    assert.ok(pkgJson.categoryCounts.backend >= 5);
    assert.ok(pkgJson.categoryCounts.frontend >= 5);
    assert.ok(pkgJson.categoryCounts.infra >= 3);
    assert.ok(pkgJson.files.some((f) => f.path === 'Dockerfile' && f.category === 'infra'));
    assert.ok(pkgJson.files.some((f) => f.path === 'backend/workflows/crm.elsa.json' && f.category === 'workflows'));

    const zipRes = await fetch(`${baseUrl}/api/projects/crm/export.zip`, { headers: authHeaders });
    assert.equal(zipRes.status, 200);
    assert.equal(zipRes.headers.get('content-type'), 'application/zip');
    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    const loadedZip = await JSZip.loadAsync(zipBytes);
    assert.ok(loadedZip.file('backend/src/Crm.Web/Program.cs'));
    assert.ok(loadedZip.file('frontend/src/App.tsx'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
