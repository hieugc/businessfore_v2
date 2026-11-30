import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'fv_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'FvTestPassword123!';

const {
  buildImpactGraph,
  buildStandaloneAppFiles,
  emitCodeBundle,
  getImpact,
  indexTypeScriptSources,
} = await import('../../compiler.ts');
const { createControlApiApp } = await import('../../server.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const crmManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
const crmFixtures = JSON.parse(fs.readFileSync(path.join(root, 'business', 'fixtures', 'crm.json'), 'utf8'));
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

test('FE-01/FE-02/FE-04: Emitted AppShell, Router, PermissionActions & ApiClient compile cleanly and enforce deep-link returnUrl, RBAC, and single-flight 401 refresh', () => {
  const files = buildStandaloneAppFiles(crmManifest, settings, profile, crmFixtures);
  const tmpAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-fe01-fe04-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      if (!relPath.startsWith('frontend/')) continue;
      const full = path.join(tmpAppDir, relPath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }

    const frontendDir = path.join(tmpAppDir, 'frontend');
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(frontendDir, 'node_modules'), 'dir');

    const tscBin = path.join(root, 'node_modules', '.bin', 'tsc');
    const viteBin = path.join(root, 'node_modules', '.bin', 'vite');
    execFileSync(tscBin, ['--noEmit'], { cwd: frontendDir, stdio: 'pipe' });
    execFileSync(viteBin, ['build'], { cwd: frontendDir, stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(frontendDir, 'dist', 'index.html')));

    // Check FE-01 AppShell cold-start deep link source preserves returnUrl & mobile drawer close returns focus
    const appShellSrc = files['frontend/src/components/AppShell.tsx'];
    assert.ok(appShellSrc.includes('data-return-url={returnUrl}'));
    assert.ok(appShellSrc.includes('menuButtonRef.current?.focus()'));
    assert.ok(appShellSrc.includes('setNavOpen(false)'));

    // Execute emitted TypeScript/TSX modules under tsx to test buildRoutes, matchRoute, visibleResources, WorkflowActions & single-flight 401 refresh
    const script = `
      import assert from 'node:assert/strict';
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { crmResources } from './src/generated/crm.resources.ts';
      import { buildRoutes, matchRoute } from './src/components/AppShell.tsx';
      import { visibleResources, resourcePermissionsFor, WorkflowActions } from './src/components/PermissionActions.tsx';
      import { CrmApiClient } from './src/generated/crm.client.ts';
      import { LeadListPage, LeadDetailPage } from './src/generated/crm.pages.tsx';

      const routes = buildRoutes(crmResources);
      const deepLinkMatch = matchRoute(routes, '/lead/42');
      assert.ok(deepLinkMatch, 'Expected /lead/42 deep link to match Lead show route');
      assert.equal(deepLinkMatch.route.kind, 'show');
      assert.equal(deepLinkMatch.route.entityId, 'Lead');
      assert.equal(deepLinkMatch.params.id, '42');

      assert.throws(() => buildRoutes([crmResources[0], crmResources[0]]), /Route collision/i);

      const onlyDealCaps = [{ featureId: 'CRM_DEAL_LIST', action: 'List' }];
      const visibleForDealViewer = visibleResources(crmResources, onlyDealCaps);
      assert.equal(visibleForDealViewer.some((r) => r.entityId === 'Lead'), false);

      const leadRes = crmResources.find((r) => r.entityId === 'Lead');
      const leadListFeat = leadRes.permissions.find((p) => p.action === 'List' || p.action === 'Read');
      if (leadListFeat) {
        const visibleForLeadViewer = visibleResources(crmResources, [leadListFeat]);
        assert.equal(visibleForLeadViewer.some((r) => r.entityId === 'Lead'), true);
        const perms = resourcePermissionsFor(leadRes, [leadListFeat]);
        assert.equal(perms.canRead, true);
        assert.equal(perms.canEdit, false);
        assert.equal(perms.canCreate, false);

        const listHtml = renderToStaticMarkup(React.createElement(LeadListPage, { items: [], permissions: perms, onCreate: () => {} }));
        assert.equal(listHtml.includes('New Lead'), false, 'Viewer without Create must not render New Lead button');
        const detailHtml = renderToStaticMarkup(React.createElement(LeadDetailPage, { id: '42', record: { Id: '42' }, permissions: perms, onEdit: () => {} }));
        assert.equal(detailHtml.includes('Edit Lead'), false, 'Viewer without Update must not render Edit Lead button');
      }

      const wfHtml = renderToStaticMarkup(React.createElement(WorkflowActions, {
        entityId: 'Lead',
        recordId: '42',
        currentState: 'New',
        allowed: [
          { id: 'TR_QUALIFY', triggerId: 'CRM_LEAD_QUALIFY', fromStateId: 'New', toStateId: 'Qualified', label: 'Qualify Lead' },
          { id: 'TR_CONVERT', triggerId: 'CRM_LEAD_CONVERT', fromStateId: 'Qualified', toStateId: 'Converted', label: 'Convert Lead' },
        ],
        capabilities: [{ featureId: 'CRM_LEAD_QUALIFY', action: 'Execute' }],
        onSubmitTransition: async () => {},
      }));
      assert.ok(wfHtml.includes('Qualify Lead'));
      assert.equal(wfHtml.includes('Convert Lead'), false);

      let refreshCalls = 0;
      let fetchCalls = 0;
      globalThis.fetch = async (_url, init) => {
        fetchCalls += 1;
        const auth = new Headers(init?.headers).get('authorization');
        if (auth === 'Bearer expired-token') {
          return new Response(JSON.stringify({ title: 'Unauthorized', detail: 'Token expired' }), { status: 401 });
        }
        return new Response(JSON.stringify({ items: [], totalCount: 0, page: 1, pageSize: 20 }), { status: 200 });
      };
      const client = new CrmApiClient('', () => 'expired-token', {
        onUnauthorized: async () => {
          refreshCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return 'fresh-token';
        },
      });
      const firstMethod = Object.getOwnPropertyNames(CrmApiClient.prototype).find((m) => m !== 'constructor' && !['buildUrl', 'refreshTokenOnce', 'parseError', 'sendJson'].includes(m));
      await Promise.all([client[firstMethod]({ page: 1 }), client[firstMethod]({ page: 2 })]);
      assert.equal(refreshCalls, 1, 'Expected single-flight 401 refresh to execute once for concurrent requests');
      assert.ok(fetchCalls >= 3);
      console.log('RUNTIME_OK');
    `;
    const runRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      { cwd: frontendDir, encoding: 'utf8' }
    );
    assert.equal(runRes.status, 0, `stderr: ${runRes.stderr}\nstdout: ${runRes.stdout}`);
    assert.ok(runRes.stdout.includes('RUNTIME_OK'));
  } finally {
    fs.rmSync(tmpAppDir, { recursive: true, force: true });
  }
});

test('V-02: TypeScript Compiler API AST indexer separates same-named components by module, resolves import aliases, and attaches spans + sha', () => {
  const sha = 'abc123def456';
  const virtualFiles = {
    'src/features/a/Card.tsx': 'export function Card({ title }: { title: string }) {\n  return <div>{title}</div>;\n}\n',
    'src/features/b/Card.tsx': 'export function Card({ count }: { count: number }) {\n  return <span>{count}</span>;\n}\n',
    'src/App.tsx': "import { Card as ACard } from './features/a/Card';\nimport { Card as BCard } from './features/b/Card';\nexport function App() {\n  return <><ACard title=\"hi\" /><BCard count={1} /></>;\n}\n",
  };
  const indexed = indexTypeScriptSources(virtualFiles, sha);
  const cardSymbols = indexed.symbols.filter((s) => s.exportName === 'Card');
  assert.equal(cardSymbols.length, 2, 'Two components with the same name in different modules must stay distinct');
  assert.notEqual(cardSymbols[0].id, cardSymbols[1].id);
  assert.equal(cardSymbols[0].sha, sha);
  assert.ok(cardSymbols[0].span.startLine >= 1);

  const aliasEdges = indexed.edges.filter((e) => e.kind === 'imports' && e.localAlias);
  assert.ok(aliasEdges.some((e) => e.importedName === 'Card' && e.localAlias === 'ACard' && e.to.includes('features/a/Card.tsx#Card')));
  assert.ok(aliasEdges.some((e) => e.importedName === 'Card' && e.localAlias === 'BCard' && e.to.includes('features/b/Card.tsx#Card')));

  const bundle = emitCodeBundle(crmManifest, settings, profile, crmFixtures, sha);
  assert.equal(bundle.tsIndex.sha, sha);
  assert.ok(bundle.tsIndex.symbols.length > 0);
  const leadSym = bundle.symbolIndex.find((s) => s.id === 'Lead');
  const reactTarget = leadSym?.targets.find((t) => t.artifact === 'react-pages');
  assert.ok(reactTarget?.span?.startLine >= 1);
  assert.equal(reactTarget?.sha, sha);
});

test('V-05: Impact analysis returns multiple feature paths for shared rule, terminates on cycles, and /source-at handles historical SHAs and stale paths', async () => {
  const sharedRuleManifest = {
    schemaVersion: '1.0',
    project: 'impact-demo',
    entities: [
      { name: 'Order', fields: [{ name: 'Id', type: 'uuid', required: true }, { name: 'Amount', type: 'decimal', required: true }] },
      { name: 'Invoice', fields: [{ name: 'Id', type: 'uuid', required: true }, { name: 'OrderId', type: 'uuid', required: true }] },
    ],
    relationships: [
      { name: 'OrderToInvoice', from: 'Order', to: 'Invoice', cardinality: 'oneToMany', foreignKey: 'OrderId' },
      { name: 'InvoiceToOrder', from: 'Invoice', to: 'Order', cardinality: 'manyToOne', foreignKey: 'OrderId' },
    ],
    features: [
      { id: 'ORD_CREATE', name: 'CreateOrder', entityId: 'Order', kind: 'command', implementation: 'generated', steps: ['validate', 'save'], api: { method: 'POST', path: '/api/orders' } },
      { id: 'ORD_UPDATE', name: 'UpdateOrder', entityId: 'Order', kind: 'command', implementation: 'generated', steps: ['validate', 'save'], api: { method: 'PUT', path: '/api/orders/{id}' } },
    ],
    rules: [
      { id: 'RULE_MIN_AMT', entityId: 'Order', fieldId: 'Amount', kind: 'minimum', operand: 1, errorCode: 'MIN_AMT', message: 'Amount > 0' },
    ],
  };

  const graph = buildImpactGraph(sharedRuleManifest, [], [], 'sha-v1');
  const ruleImpact = getImpact(graph, 'rule:RULE_MIN_AMT', 'sha-v1');
  const impactedIds = ruleImpact.items.map((i) => i.nodeId);
  assert.ok(impactedIds.includes('feature:ORD_CREATE'), 'Expected shared rule to trace to ORD_CREATE');
  assert.ok(impactedIds.includes('feature:ORD_UPDATE'), 'Expected shared rule to trace to ORD_UPDATE');

  // Cycle check on Order <-> Invoice must terminate cleanly
  const cycleImpact = getImpact(graph, 'entity:Order', 'sha-v1');
  assert.ok(cycleImpact.items.some((i) => i.nodeId === 'entity:Invoice'));

  // Control API /impact and /source-at endpoints
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'fv_admin', password: 'FvTestPassword123!' }),
    }).then((r) => r.json());

    const impactRes = await fetch(`${baseUrl}/api/projects/crm/impact?nodeId=entity:Lead`, {
      headers: { authorization: `Bearer ${loginRes.token}` },
    });
    assert.equal(impactRes.status, 200);
    const impactBody = await impactRes.json();
    assert.equal(impactBody.rootId, 'entity:Lead');
    assert.ok(impactBody.items.length > 0);

    // Get initial revision digest, then update manifest to add a new entity so we can test historical vs stale source lookup
    const revsBefore = await fetch(`${baseUrl}/api/projects/crm/revisions`, {
      headers: { authorization: `Bearer ${loginRes.token}` },
    }).then((r) => r.json());
    const rev1Digest = revsBefore[0].digest;

    const updatedCrm = structuredClone(crmManifest);
    updatedCrm.entities.push({
      name: 'AuditNote',
      fields: [{ name: 'Id', type: 'uuid', required: true }, { name: 'Body', type: 'string', required: true }],
    });
    const saveRes = await fetch(`${baseUrl}/api/projects/crm/manifest`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${loginRes.token}` },
      body: JSON.stringify({ manifest: updatedCrm, summary: 'Add AuditNote' }),
    });
    assert.equal(saveRes.status, 200);

    // Existing file at Rev 1 returns historical snapshot (does NOT include AuditNote)
    const rev1SourceRes = await fetch(
      `${baseUrl}/api/projects/crm/source-at?sha=${encodeURIComponent(rev1Digest)}&file=${encodeURIComponent('database/crm.schema.sql')}`,
      { headers: { authorization: `Bearer ${loginRes.token}` } }
    );
    assert.equal(rev1SourceRes.status, 200);
    const rev1Source = await rev1SourceRes.json();
    assert.equal(rev1Source.available, true);
    assert.equal(rev1Source.content.includes('audit_note'), false);

    // Current snapshot includes AuditNote
    const currentSourceRes = await fetch(
      `${baseUrl}/api/projects/crm/source-at?sha=current&file=${encodeURIComponent('database/crm.schema.sql')}`,
      { headers: { authorization: `Bearer ${loginRes.token}` } }
    );
    const currentSource = await currentSourceRes.json();
    assert.equal(currentSource.available, true);
    assert.equal(currentSource.content.includes('audit_note'), true);

    // Non-existent file at Rev 1 reports stale/unavailable cleanly
    const missingFileRes = await fetch(
      `${baseUrl}/api/projects/crm/source-at?sha=${encodeURIComponent(rev1Digest)}&file=${encodeURIComponent('backend/does-not-exist.cs')}`,
      { headers: { authorization: `Bearer ${loginRes.token}` } }
    );
    const missingFile = await missingFileRes.json();
    assert.equal(missingFile.available, false);
    assert.equal(missingFile.stale, true);

    // Path traversal is rejected with 400
    const badPathRes = await fetch(
      `${baseUrl}/api/projects/crm/source-at?sha=current&file=${encodeURIComponent('../../package.json')}`,
      { headers: { authorization: `Bearer ${loginRes.token}` } }
    );
    assert.equal(badPathRes.status, 400);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
