import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'mcp_test_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'McpTestPassword123!';

const {
  OPERATOR_REGISTRY,
  buildFlowDraftFromPrompt,
  emitCodeBundle,
  simulateBusinessFlow,
  validateManifest,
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

test('DF-01: Operators declare default I/O schemas and validator checks unbound variables & signature mismatches', () => {
  assert.equal(OPERATOR_REGISTRY.length, 17);
  for (const op of OPERATOR_REGISTRY) {
    assert.ok(Array.isArray(op.defaultInputSchema), `Missing defaultInputSchema for ${op.kind}`);
    assert.ok(Array.isArray(op.defaultOutputSchema), `Missing defaultOutputSchema for ${op.kind}`);
  }

  const invalidIoManifest = structuredClone(inventoryManifest);
  invalidIoManifest.flows = [
    {
      id: 'FLOW_BAD_IO',
      name: 'BadIoFlow',
      entityId: 'Product',
      nodes: [
        {
          id: 's1',
          kind: 'start',
          label: 'Start',
          x: 0,
          y: 0,
          config: { triggerMethod: 'GET', triggerPath: '/api/inventory/bad', entityId: 'Product' },
          outputSchema: [{ name: '', type: 'string' }],
        },
        {
          id: 'c1',
          kind: 'condition',
          label: 'Missing var',
          x: 200,
          y: 0,
          config: { leftOperand: 'undeclaredSignalVar', operator: '==', rightOperand: '1' },
        },
        {
          id: 'q1',
          kind: 'execution',
          label: 'Call Feature',
          x: 400,
          y: 0,
          config: { executionKind: 'call-feature', target: 'INV.Product.Create' },
          inputSchema: [{ name: 'id', type: 'uuid', source: 'undeclaredInputRef' }],
        },
        {
          id: 'e1',
          kind: 'end',
          label: 'End',
          x: 600,
          y: 0,
          config: { statusCode: 200, outputExpression: '"ok"' },
        },
      ],
      edges: [
        { id: 'ed1', fromNodeId: 's1', toNodeId: 'c1', branch: 'default' },
        { id: 'ed2', fromNodeId: 'c1', toNodeId: 'q1', branch: 'true' },
        { id: 'ed3', fromNodeId: 'q1', toNodeId: 'e1', branch: 'default' },
      ],
    },
  ];

  const validation = validateManifest(invalidIoManifest);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e.code === 'FLOW_INVALID_IO_FIELD'));
  assert.ok(validation.warnings.some((w) => w.code === 'FLOW_UNBOUND_VARIABLE'));
});

test('DF-01/DF-03: Prompt drafts Vietnamese List & Detail product flow and simulator returns PagedResult & 200/404 Detail', () => {
  const flow = buildFlowDraftFromPrompt('lấy danh sách product | xem chi tiết product', inventoryManifest);
  assert.equal(flow.entityId, 'Product');
  const startNode = flow.nodes.find((n) => n.kind === 'start');
  assert.equal(startNode?.config?.triggerMethod, 'GET');

  const candidateManifest = {
    ...structuredClone(inventoryManifest),
    flows: [flow],
  };
  const validation = validateManifest(candidateManifest);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));

  // Simulate List mode (empty id -> paginated fixture result)
  const listRes = simulateBusinessFlow(flow, { page: 1, pageSize: 1, search: '' }, candidateManifest, 0, inventoryFixtures);
  assert.equal(listRes.outcome, 'completed');
  assert.equal(listRes.statusCode, 200);
  assert.equal(typeof listRes.output, 'object');
  assert.ok(Array.isArray(listRes.output.items), 'Expected list output.items array');
  assert.equal(listRes.output.page, 1);
  assert.equal(listRes.output.pageSize, 1);

  // Simulate Detail Found mode (fixture id or Sku lookup)
  const sampleFixture = inventoryFixtures.fixtures.find((f) => f.entityId === 'Product')?.fields;
  const sampleKey = sampleFixture?.Id || sampleFixture?.Sku || '1';
  const foundRes = simulateBusinessFlow(flow, { id: sampleKey }, candidateManifest, 0, inventoryFixtures);
  assert.equal(foundRes.outcome, 'completed');
  assert.equal(foundRes.statusCode, 200);
  assert.ok(foundRes.output && typeof foundRes.output === 'object');

  // Simulate Detail Missing -> 404 Not Found branch
  const notFoundRes = simulateBusinessFlow(flow, { id: 'non-existent-9999' }, candidateManifest, 0, inventoryFixtures);
  assert.equal(notFoundRes.outcome, 'rejected');
  assert.equal(notFoundRes.statusCode, 404);
});

test('DF-04/DF-05: C# emitter, OpenAPI, TypeScript ApiClient, and React List/Detail pages compile clean GET & EF Core code', () => {
  const flow = buildFlowDraftFromPrompt('lấy danh sách product | xem chi tiết product', inventoryManifest);
  const manifestWithListDetail = {
    ...structuredClone(inventoryManifest),
    flows: [flow],
  };

  const bundle = emitCodeBundle(manifestWithListDetail, settings, profile, inventoryFixtures);

  // DF-04 checks: HttpContext query/route helper & EF Core relationship / pagination
  assert.ok(bundle.artifacts.csharpEndpoints.includes('ExtractFlowInputAsync'));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('app.MapGet('));
  assert.ok(!bundle.artifacts.csharpEndpoints.includes('app.MapGet("/api/inventory/product", async ([FromBody]'));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('.AsNoTracking()'));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('.Skip('));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('.Take('));
  assert.ok(bundle.artifacts.csharpEndpoints.includes('FirstOrDefaultAsync'));
  assert.ok(bundle.artifacts.csharpDbContext.includes('HasOne<Product>()'));

  // DF-05 checks: OpenAPI schemas/parameters, ApiClient buildUrl, interactive React List/Detail pages
  const openApi = JSON.parse(bundle.artifacts.openApiJson);
  assert.ok(openApi.components?.schemas?.Product);
  assert.ok(openApi.components?.schemas?.PagedResult);
  const listDetailPath = openApi.paths['/api/inventory/product']?.get;
  assert.ok(Array.isArray(listDetailPath?.parameters));
  assert.ok(listDetailPath.parameters.some((p) => p.name === 'page' && p.in === 'query'));

  assert.ok(bundle.artifacts.typescriptClient.includes('buildUrl('));
  assert.ok(bundle.artifacts.typescriptClient.includes('URLSearchParams'));
  assert.ok(bundle.artifacts.reactPages.includes('ProductListPage'));
  assert.ok(bundle.artifacts.reactPages.includes('ProductDetailPage'));
  assert.ok(bundle.artifacts.reactPages.includes('ProductCreateForm'));
});

test('C-05: Real MCP HTTP JSON-RPC 2.0 endpoint enforces RBAC, workspace scope, and dispatches tools & resources', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0);
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Login admin (Editor)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'mcp_test_admin', password: 'McpTestPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const adminSession = await loginRes.json();

    // Create Viewer user
    const createViewerRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminSession.token}`,
      },
      body: JSON.stringify({ username: 'mcp_viewer', password: 'ViewerPassword123!', role: 'Viewer' }),
    });
    assert.equal(createViewerRes.status, 201);

    const viewerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'mcp_viewer', password: 'ViewerPassword123!' }),
    });
    assert.equal(viewerLoginRes.status, 200);
    const viewerSession = await viewerLoginRes.json();

    // 1. Discovery endpoint
    const toolsRes = await fetch(`${baseUrl}/api/mcp/tools`, {
      headers: { authorization: `Bearer ${viewerSession.token}` },
    });
    assert.equal(toolsRes.status, 200);
    const toolsDoc = await toolsRes.json();
    assert.equal(toolsDoc.protocolVersion, '2024-11-05');
    assert.ok(toolsDoc.tools.length >= 10);
    assert.ok(Array.isArray(toolsDoc.resources) && toolsDoc.resources.length >= 3);

    // 2. initialize + tools/list + resources/read via POST /api/mcp
    const initRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    }).then((r) => r.json());
    assert.equal(initRpc.result.protocolVersion, '2024-11-05');

    // 3. tools/call -> draft_flow & persist, then simulate_flow
    const draftRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'businessforge.draft_flow',
          arguments: { projectId: 'inventory', prompt: 'lấy danh sách product | xem chi tiết', persist: true },
        },
      }),
    }).then((r) => r.json());
    assert.equal(draftRpc.result.isError, false);
    assert.equal(draftRpc.result.structuredContent.persisted, true);
    const draftedFlowId = draftRpc.result.structuredContent.flows[0].id;

    const simRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'businessforge.simulate_flow',
          arguments: { projectId: 'inventory', flowId: draftedFlowId, input: { page: 1, pageSize: 2 } },
        },
      }),
    }).then((r) => r.json());
    assert.equal(simRpc.result.structuredContent.statusCode, 200);
    assert.ok(Array.isArray(simRpc.result.structuredContent.output.items));

    // 4. Viewer calling Editor-only tool must fail with -32001
    const deniedRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'businessforge.draft_flow',
          arguments: { projectId: 'inventory', prompt: 'create item', persist: true },
        },
      }),
    }).then((r) => r.json());
    assert.equal(deniedRpc.error.code, -32001);

    // 5. Non-existent project must return -32002
    const missingRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'businessforge.get_manifest',
          arguments: { projectId: 'out-of-scope-project' },
        },
      }),
    }).then((r) => r.json());
    assert.equal(missingRpc.error.code, -32002);

    // 6. resources/read
    const resourceRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${viewerSession.token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'resources/read',
        params: { uri: 'businessforge://projects/inventory/ir' },
      }),
    }).then((r) => r.json());
    assert.ok(resourceRpc.result.contents[0].text.includes('irDigest'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('C-05: CLI mcp --stdio executes JSON-RPC 2.0 handshake and tools/call over stdio', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'cli.ts', 'mcp', '--stdio'], {
    cwd: root,
    env: { ...process.env, BUSINESSFORGE_TEST_MODE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const lines = [];
  let stderrText = '';
  child.stderr.on('data', (chunk) => {
    stderrText += chunk.toString('utf8');
  });

  const done = new Promise((resolve, reject) => {
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const split = buffer.split('\n');
      buffer = split.pop() ?? '';
      for (const l of split) {
        if (l.trim()) lines.push(JSON.parse(l));
        if (lines.length >= 2) resolve();
      }
    });
    child.on('error', reject);
    setTimeout(() => reject(new Error(`MCP stdio timeout. stderr=${stderrText}`)), 10000);
  });

  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'initialize', params: {} })}\n`);
  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'businessforge.validate_manifest', arguments: { projectId: 'crm' } },
    })}\n`
  );
  child.stdin.end();

  await done;
  child.kill();

  assert.equal(lines[0].id, 10);
  assert.equal(lines[0].result.protocolVersion, '2024-11-05');
  assert.equal(lines[1].id, 11);
  assert.equal(lines[1].result.structuredContent.valid, true);
});
