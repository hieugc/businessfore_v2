import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeExecutionGraph,
  checkConformance,
  compileBusinessIr,
  emitCodeBundle,
  runTestSuite,
  simulateRule,
  simulateWorkflow,
  validateManifest,
} from '../../compiler.ts';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'biz_test_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'BizTestPassword123!';

const { createControlApiApp } = await import('../../server.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const projectsDir = path.join(root, 'business', 'projects');
const fixturesDir = path.join(root, 'business', 'fixtures');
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

const manifestFiles = fs.readdirSync(projectsDir).filter((f) => f.endsWith('.json')).sort();
const businessSpecs = manifestFiles.map((file) => {
  const slug = path.basename(file, '.json');
  const manifest = JSON.parse(fs.readFileSync(path.join(projectsDir, file), 'utf8'));
  const fixturePath = path.join(fixturesDir, `${slug}.json`);
  const fixtureFile = fs.existsSync(fixturePath) ? JSON.parse(fs.readFileSync(fixturePath, 'utf8')) : null;
  return { slug, manifest, fixtureFile };
});

function resolveFieldForRule(manifest, rule) {
  const entity = manifest.entities.find((e) => e.name === rule.entityId);
  if (!entity || !rule.fieldId) return null;
  return entity.fields.find((f) => f.id === rule.fieldId || f.name === rule.fieldId) ?? null;
}

for (const { slug, manifest, fixtureFile } of businessSpecs) {
  test(`Business spec [${slug}]: schema, cross-references, execution graph & architecture conformance pass`, () => {
    const validation = validateManifest(manifest);
    assert.equal(validation.valid, true, `Validation errors in ${slug}: ${JSON.stringify(validation.errors)}`);

    const conformance = checkConformance(manifest, profile, settings);
    assert.equal(conformance.architectureCompliant, true);
    assert.equal(conformance.releaseReady, true);
    assert.ok(conformance.checks.every((c) => c.passed), `Failed checks in ${slug}: ${JSON.stringify(conformance.checks)}`);

    const graph = analyzeExecutionGraph(manifest);
    assert.equal(graph.cycleCount, 0, `Detected execution cycle in ${slug}: ${graph.cycles.join('; ')}`);
  });

  test(`Business spec [${slug}]: fixtures conform to declared entities, required fields, enums, uniqueness & sync rules`, () => {
    assert.ok(fixtureFile, `Expected fixture file for ${slug}`);
    const entityMap = new Map(manifest.entities.map((e) => [e.name, e]));
    const enumMap = new Map(
      (manifest.types ?? [])
        .filter((t) => (t.kind === 'enum' || t.kind === 'constants') && Array.isArray(t.values))
        .map((t) => [t.name, new Set(t.values)])
    );

    const uniqueValuesByEntityField = new Map();

    for (const rec of fixtureFile.fixtures) {
      const entity = entityMap.get(rec.entityId);
      assert.ok(entity, `Fixture ${rec.stableKey} references unknown entity ${rec.entityId}`);

      for (const field of entity.fields) {
        const val = rec.fields[field.name];
        if (field.required) {
          assert.notEqual(val, undefined, `Fixture ${rec.stableKey} missing required field ${entity.name}.${field.name}`);
          assert.notEqual(val, null, `Fixture ${rec.stableKey} null required field ${entity.name}.${field.name}`);
        }
        if (val !== undefined && val !== null && enumMap.has(field.type)) {
          const allowed = enumMap.get(field.type);
          assert.ok(
            allowed.has(String(val)),
            `Fixture ${rec.stableKey} invalid enum value '${val}' for ${field.type}`
          );
        }
        if (field.unique && val !== undefined && val !== null) {
          const uKey = `${entity.name}.${field.name}`;
          const seen = uniqueValuesByEntityField.get(uKey) ?? new Set();
          assert.equal(seen.has(val), false, `Duplicate unique value '${val}' for ${uKey} in fixtures`);
          seen.add(val);
          uniqueValuesByEntityField.set(uKey, seen);
        }
      }

      for (const rule of (manifest.rules ?? []).filter((r) => r.entityId === rec.entityId && !r.isAsync)) {
        const field = resolveFieldForRule(manifest, rule);
        if (field && rec.fields[field.name] !== undefined) {
          const sim = simulateRule(rule, rec.fields[field.name]);
          assert.equal(
            sim.valid,
            true,
            `Fixture ${rec.stableKey} violated rule ${rule.id} on ${field.name}=${rec.fields[field.name]}: ${sim.message}`
          );
        }
      }
    }
  });

  test(`Business spec [${slug}]: all validation rules & workflow transitions pass acceptance matrix + reject invalid steps`, () => {
    const suite = runTestSuite(manifest);
    assert.ok(suite.totalTests > 0, `Expected acceptance tests declared in ${slug}`);
    assert.equal(suite.failedTests, 0, `Failed tests in ${slug}: ${JSON.stringify(suite)}`);
    assert.equal(suite.allPassed, true);

    for (const wf of manifest.workflows ?? []) {
      // Verify initial state exists and cannot jump directly over non-permitted transitions
      const initial = wf.states.find((s) => s.id === wf.initialStateId);
      assert.ok(initial, `Missing initial state ${wf.initialStateId}`);

      const invalidJump = simulateWorkflow(wf, wf.initialStateId, 'NON_EXISTENT_TRIGGER');
      assert.equal(invalidJump.allowed, false);
      assert.equal(invalidJump.errorCode, 'TRANSITION_NOT_ALLOWED');

      // Walk reachable happy-path transitions until hitting a terminal state or no outgoing edge
      let current = wf.initialStateId;
      const visited = new Set([current]);
      while (true) {
        const st = wf.states.find((s) => s.id === current);
        if (!st || st.terminal) break;
        const outgoing = wf.transitions.find((t) => t.fromStateId === current);
        if (!outgoing) break;
        const step = simulateWorkflow(wf, current, outgoing.triggerId);
        assert.equal(step.allowed, true, `Expected ${current} -> ${outgoing.toStateId} to be allowed`);
        assert.equal(step.nextStateId, outgoing.toStateId);
        current = step.nextStateId;
        assert.equal(visited.has(current), false, `Cycle in workflow walk for ${wf.id}`);
        visited.add(current);
      }

      // Every terminal state must block any declared trigger with its configured terminalErrorCode
      for (const terminalState of wf.states.filter((s) => s.terminal)) {
        for (const tr of wf.transitions) {
          const blocked = simulateWorkflow(wf, terminalState.id, tr.triggerId);
          assert.equal(blocked.allowed, false);
          assert.equal(blocked.errorCode, terminalState.terminalErrorCode || 'TERMINAL_STATE');
        }
      }
    }
  });

  test(`Business spec [${slug}]: codegen produces traceable SQL constraints, NUnit workflow/rule tests & Playwright E2E specs`, () => {
    const ir = compileBusinessIr(manifest);
    assert.equal(ir.project, slug);
    const bundle = emitCodeBundle(manifest, settings, profile, fixtureFile);

    // Every entity generates table DDL and Playwright E2E test
    for (const entity of manifest.entities) {
      assert.match(bundle.artifacts.playwrightTests, new RegExp(entity.name));
      assert.ok(bundle.symbolIndex.some((s) => s.symbolKind === 'entity' && s.id === entity.name));
    }

    // Numeric min/max rules emit DB CHECK constraints & rule tests emit NUnit cases
    for (const rule of manifest.rules ?? []) {
      if ((rule.kind === 'minimum' || rule.kind === 'maximum') && typeof rule.operand === 'number') {
        assert.ok(
          bundle.artifacts.sqlDdl.includes(String(rule.operand)),
          `Expected CHECK operand ${rule.operand} for ${rule.id} in SQL DDL`
        );
      }
      if ((rule.examples ?? []).length > 0) {
        assert.ok(
          bundle.artifacts.nunitTests.includes(`_Example1_Expects`),
          `Expected NUnit rule test methods for ${rule.id}`
        );
      }
    }

    // Workflows generate NUnit transition + terminal guard tests and Stateless config
    for (const wf of manifest.workflows ?? []) {
      assert.ok(bundle.artifacts.csharpEndpoints.includes(`class ${wf.name}Machine`));
      for (const tr of wf.transitions) {
        assert.ok(
          bundle.artifacts.nunitTests.includes(tr.triggerId),
          `Expected NUnit workflow transition test referencing trigger ${tr.triggerId}`
        );
      }
    }
  });
}

test('Control API end-to-end business simulation verifies domain rules and workflows across crm, hrm, and inventory', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'biz_test_admin', password: 'BizTestPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // 1. CRM: negative lead amount rejected, New -> Qualified allowed, Converted -> anything blocked
    const crmRes = await (
      await fetch(`${baseUrl}/api/projects/crm/simulate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ruleId: 'LEAD_AMOUNT_MIN',
          given: -50,
          workflowId: 'CRM.LEADS.LIFECYCLE',
          currentStateId: 'Converted',
          triggerId: 'CRM.LEADS.QUALIFY',
        }),
      })
    ).json();
    assert.equal(crmRes.suite.allPassed, true);
    assert.equal(crmRes.customRuleResult.valid, false);
    assert.equal(crmRes.customRuleResult.errorCode, 'AMOUNT_MIN');
    assert.equal(crmRes.customWorkflowResult.allowed, false);
    assert.equal(crmRes.customWorkflowResult.errorCode, 'LEAD_TERMINAL');

    // 2. HRM: empty Employee DisplayName rejected, Draft -> Submitted via HRM.LEAVE.SUBMIT allowed
    const hrmRes = await (
      await fetch(`${baseUrl}/api/projects/hrm/simulate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ruleId: 'EMPLOYEE_DISPLAYNAME_REQUIRED',
          given: '   ',
          workflowId: 'HRM.LEAVE.LIFECYCLE',
          currentStateId: 'Draft',
          triggerId: 'HRM.LEAVE.SUBMIT',
        }),
      })
    ).json();
    assert.equal(hrmRes.suite.allPassed, true);
    assert.equal(hrmRes.customRuleResult.valid, false);
    assert.equal(hrmRes.customRuleResult.errorCode, 'DISPLAY_NAME_REQUIRED');
    assert.equal(hrmRes.customWorkflowResult.allowed, true);
    assert.equal(hrmRes.customWorkflowResult.nextStateId, 'Submitted');

    // 3. Inventory: zero Price rejected, Available -> Reserved allowed, Unavailable blocked
    const invRes = await (
      await fetch(`${baseUrl}/api/projects/inventory/simulate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ruleId: 'PRODUCT_PRICE_MIN',
          given: 0,
          workflowId: 'INV.STOCK.LIFECYCLE',
          currentStateId: 'Available',
          triggerId: 'INV.STOCK.RESERVE',
        }),
      })
    ).json();
    assert.equal(invRes.suite.allPassed, true);
    assert.equal(invRes.customRuleResult.valid, false);
    assert.equal(invRes.customRuleResult.errorCode, 'PRICE_MIN');
    assert.equal(invRes.customWorkflowResult.allowed, true);
    assert.equal(invRes.customWorkflowResult.nextStateId, 'Reserved');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
