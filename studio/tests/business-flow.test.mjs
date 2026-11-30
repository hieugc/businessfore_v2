import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  compileBusinessIr,
  diffManifests,
  emitCodeBundle,
  simulateBusinessFlow,
  validateManifest,
} from '../../compiler.ts';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'flow_test_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'FlowTestPassword123!';

const { createControlApiApp } = await import('../../server.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const crmManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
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

test('Flow validation catches missing Start, missing End, dangling edge, and incomplete condition branches', () => {
  const broken = structuredClone(crmManifest);
  broken.flows = [
    {
      id: 'BROKEN_FLOW',
      name: 'BrokenFlow',
      nodes: [
        { id: 'n1', kind: 'condition', label: 'Check', x: 100, y: 100, config: { leftOperand: 'a', operator: '==', rightOperand: '1' } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n1', toNodeId: 'missing_node', branch: 'true' },
      ],
    },
  ];
  const res = validateManifest(broken);
  assert.equal(res.valid, false);
  const codes = new Set(res.errors.map((e) => e.code));
  assert.ok(codes.has('FLOW_START_COUNT'));
  assert.ok(codes.has('FLOW_MISSING_END'));
  assert.ok(codes.has('FLOW_DANGLING_EDGE'));
  assert.ok(res.warnings.some((w) => w.code === 'FLOW_INCOMPLETE_BRANCH'));
});

test('simulateBusinessFlow evaluates Variables, Validation guard, If/Else True & False branches, and detects cycles', () => {
  const flow = crmManifest.flows[0];
  assert.equal(flow.id, 'LEAD_QUALIFY_FLOW');

  const highValue = simulateBusinessFlow(flow, { amount: 1500 }, crmManifest);
  assert.equal(highValue.outcome, 'completed');
  assert.equal(highValue.statusCode, 200);
  assert.equal(highValue.output, 'High-Value Qualified');
  assert.ok(highValue.visitedNodeIds.includes('n_exec_hrm'));
  assert.equal(highValue.visitedNodeIds.includes('n_exec_save_std'), false);

  const stdLead = simulateBusinessFlow(flow, { amount: 250 }, crmManifest);
  assert.equal(stdLead.outcome, 'completed');
  assert.equal(stdLead.statusCode, 200);
  assert.equal(stdLead.output, 'Standard Lead Saved');
  assert.ok(stdLead.visitedNodeIds.includes('n_exec_save_std'));
  assert.equal(stdLead.visitedNodeIds.includes('n_exec_hrm'), false);

  const invalidLead = simulateBusinessFlow(flow, { amount: -10 }, crmManifest);
  assert.equal(invalidLead.outcome, 'rejected');
  assert.equal(invalidLead.statusCode, 422);
  assert.equal(invalidLead.output.errorCode, 'AMOUNT_MIN');

  // Arithmetic expression check + cycle guard
  const arithFlow = {
    id: 'ARITH_FLOW',
    name: 'ArithFlow',
    nodes: [
      { id: 's', kind: 'start', label: 'Start', x: 0, y: 0 },
      { id: 'v', kind: 'variable', label: 'Double', x: 100, y: 0, config: { varName: 'doubled', expression: 'input.qty * 2' } },
      { id: 'e', kind: 'end', label: 'End', x: 200, y: 0, config: { statusCode: 200, outputExpression: 'doubled' } },
    ],
    edges: [
      { id: 'e1', fromNodeId: 's', toNodeId: 'v', branch: 'default' },
      { id: 'e2', fromNodeId: 'v', toNodeId: 'e', branch: 'default' },
    ],
  };
  const arithRes = simulateBusinessFlow(arithFlow, { qty: 7 }, crmManifest);
  assert.equal(arithRes.output, 14);
  assert.equal(arithRes.finalVariables.doubled, 14);

  const cycleFlow = {
    id: 'CYCLE_FLOW',
    name: 'CycleFlow',
    nodes: [
      { id: 's', kind: 'start', label: 'Start', x: 0, y: 0 },
      { id: 'v', kind: 'variable', label: 'LoopVar', x: 100, y: 0, config: { varName: 'x', expression: '1' } },
    ],
    edges: [
      { id: 'e1', fromNodeId: 's', toNodeId: 'v' },
      { id: 'e2', fromNodeId: 'v', toNodeId: 'v' },
    ],
  };
  const cycleRes = simulateBusinessFlow(cycleFlow, {}, crmManifest);
  assert.equal(cycleRes.outcome, 'error');
  assert.equal(cycleRes.statusCode, 500);
});

test('emitCodeBundle & IR diff translate BusinessFlow diagrams into C#, OpenAPI, TypeScript client, NUnit tests, and Mermaid flowcharts', () => {
  const ir = compileBusinessIr(crmManifest);
  assert.equal(ir.flows.length, 1);

  const withoutFlow = structuredClone(crmManifest);
  withoutFlow.flows = [];
  const diff = diffManifests(withoutFlow, crmManifest);
  assert.ok(diff.changes.some((c) => c.category === 'flow' && c.target === 'LEAD_QUALIFY_FLOW' && c.kind === 'added'));

  const bundle = emitCodeBundle(crmManifest, settings, profile, null);
  assert.match(bundle.artifacts.csharpEndpoints, /class QualifyLeadFlowFlowHandler/);
  assert.match(bundle.artifacts.csharpEndpoints, /MapPost\("\/api\/leads\/evaluate"/);
  assert.match(bundle.artifacts.csharpEndpoints, /if \(Convert\.ToDecimal\(leadAmount\) >= 1000\)/);
  assert.match(bundle.artifacts.typescriptClient, /async runQualifyLeadFlowFlow\(/);
  const openApi = JSON.parse(bundle.artifacts.openApiJson);
  assert.ok(openApi.paths['/api/leads/evaluate']?.post);
  assert.match(bundle.artifacts.nunitTests, /Flow_QualifyLeadFlow_IfLeadAmount1000_TakesTrueBranch/);
  assert.match(bundle.artifacts.nunitTests, /Flow_QualifyLeadFlow_IfLeadAmount1000_TakesFalseBranch/);
  assert.ok(bundle.sequenceDiagrams.some((d) => d.featureId === 'LEAD_QUALIFY_FLOW' && d.mermaid.startsWith('flowchart TD')));
});

test('Control API persists visual flows in SQLite, returns generated C#/TS code, and simulates flow execution', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'flow_test_admin', password: 'FlowTestPassword123!' }),
    });
    const { token } = await loginRes.json();
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const manifestPayload = structuredClone(crmManifest);
    manifestPayload.flows.push({
      id: 'DISCOUNT_FLOW',
      name: 'ApplyDiscountFlow',
      entityId: 'Lead',
      nodes: [
        { id: 's', kind: 'start', label: 'Start', x: 40, y: 100, config: { triggerMethod: 'POST', triggerPath: '/api/leads/discount', entityId: 'Lead' } },
        { id: 'c', kind: 'condition', label: 'If vip', x: 260, y: 100, config: { leftOperand: 'input.tier', operator: '==', rightOperand: '"VIP"' } },
        { id: 'et', kind: 'end', label: 'End VIP', x: 500, y: 50, config: { statusCode: 200, outputExpression: '"20% Discount"' } },
        { id: 'ef', kind: 'end', label: 'End Regular', x: 500, y: 180, config: { statusCode: 200, outputExpression: '"5% Discount"' } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 's', toNodeId: 'c', branch: 'default' },
        { id: 'e2', fromNodeId: 'c', toNodeId: 'et', branch: 'true' },
        { id: 'e3', fromNodeId: 'c', toNodeId: 'ef', branch: 'false' },
      ],
    });

    const saveRes = await fetch(`${baseUrl}/api/projects/crm/manifest`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ manifest: manifestPayload, summary: 'Save visual Discount Flow diagram' }),
    });
    assert.equal(saveRes.status, 200);
    const savedBody = await saveRes.json();
    assert.equal(savedBody.manifest.flows.length, 2);

    const cgRes = await (await fetch(`${baseUrl}/api/projects/crm/codegen`, { headers })).json();
    assert.match(cgRes.artifacts.csharpEndpoints, /class ApplyDiscountFlowFlowHandler/);
    assert.match(cgRes.artifacts.typescriptClient, /async runApplyDiscountFlowFlow\(/);

    const simRes = await (
      await fetch(`${baseUrl}/api/projects/crm/simulate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ flowId: 'DISCOUNT_FLOW', flowInput: { tier: 'VIP' } }),
      })
    ).json();
    assert.equal(simRes.flowSimulationResult.statusCode, 200);
    assert.equal(simRes.flowSimulationResult.output, '20% Discount');
    assert.deepEqual(simRes.flowSimulationResult.visitedNodeIds, ['s', 'c', 'et']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
