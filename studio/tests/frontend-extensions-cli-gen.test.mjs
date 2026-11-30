import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.BUSINESSFORGE_TEST_MODE = '1';
process.env.BOOTSTRAP_ADMIN_USERNAME = 'ext_cli_admin';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'ExtCliPassword123!';

const {
  GenerationOrchestrator,
  buildStandaloneAppFiles,
  compileBusinessIr,
  compileGenerationPlan,
  createDefaultAdapterRegistry,
  diffManifests,
  emitCodeBundle,
} = await import('../../compiler.ts');
const { createControlApiApp } = await import('../../server.ts');

const root = path.resolve(import.meta.dirname, '..', '..');
const crmManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
const hrmManifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'hrm.json'), 'utf8'));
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

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

test('FE-05 & FE-03: Custom UI extension registry preserves custom bytes on regen, catches removed/incompatible slots & boundary errors, encodes nullable FK as null, and builds cleanly with Vite', async () => {
  const files = buildStandaloneAppFiles(crmManifest, settings, profile, crmFixtures);
  assert.ok(files['frontend/src/generated/extensionRegistry.ts']);
  assert.ok(files['frontend/src/custom/overrides.ts']);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-fe05-fe03-'));
  const stagingBase = path.join(tmpRoot, 'staging');
  const appDir = path.join(tmpRoot, 'app');

  try {
    const ir1 = compileBusinessIr(crmManifest);
    const plan1 = compileGenerationPlan(ir1, profile, settings);
    const orch = new GenerationOrchestrator(createDefaultAdapterRegistry(profile, settings));

    await orch.executeAsync(
      plan1,
      { manifest: crmManifest, profile, settings, fixtures: crmFixtures },
      { stagingBaseDir: stagingBase, targetRoot: appDir, preserveCustomOwned: true }
    );

    const overridesPath = path.join(appDir, 'frontend/src/custom/overrides.ts');
    const customOverrideBody = [
      "// <businessforge-custom-owned> Safe custom override </businessforge-custom-owned>",
      "import React from 'react';",
      "import type { ExtensionOverrideEntry, ExtensionOverridesMap } from '../generated/extensionRegistry';",
      "function LeadToolbarBadge(props: Record<string, unknown>) {",
      "  return React.createElement('span', { 'data-custom-toolbar': 'crm-lead' }, `Custom Toolbar (${String(props.count ?? 0)})`);",
      "}",
      "export const customExtensionEntries: ExtensionOverrideEntry[] = [",
      "  { slotId: 'Lead.list-toolbar', propsVersion: 1, component: LeadToolbarBadge },",
      "];",
      "export const customExtensionOverrides: ExtensionOverridesMap = Object.fromEntries(",
      "  customExtensionEntries.map((entry) => [entry.slotId, entry])",
      ");",
    ].join('\n');
    fs.writeFileSync(overridesPath, customOverrideBody, 'utf8');
    const customHashBefore = sha256(fs.readFileSync(overridesPath, 'utf8'));

    // Regenerate after changing manifest display label/description -> custom overrides.ts stays byte-identical
    const relabeledManifest = {
      ...crmManifest,
      name: 'CRM Renamed Label',
      description: 'Updated description triggers regen',
    };
    const ir2 = compileBusinessIr(relabeledManifest);
    const plan2 = compileGenerationPlan(ir2, profile, settings);
    await orch.executeAsync(
      plan2,
      { manifest: relabeledManifest, profile, settings, fixtures: crmFixtures },
      { stagingBaseDir: stagingBase, targetRoot: appDir, preserveCustomOwned: true }
    );
    assert.equal(sha256(fs.readFileSync(overridesPath, 'utf8')), customHashBefore);

    // Symlink root node_modules into generated frontend and compile with strict tsc + Vite build
    const frontendDir = path.join(appDir, 'frontend');
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(frontendDir, 'node_modules'), 'dir');
    execFileSync(path.join(root, 'node_modules', '.bin', 'tsc'), ['--noEmit'], { cwd: frontendDir, stdio: 'pipe' });
    execFileSync(path.join(root, 'node_modules', '.bin', 'vite'), ['build'], { cwd: frontendDir, stdio: 'pipe' });

    // Runtime SSR + validation checks for FE-05 + FE-03
    const runtimeScript = `
      import assert from 'node:assert/strict';
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { LeadListPage } from './src/generated/crm.pages.tsx';
      import { buildFieldView, encodeWritableDraft, crmEntityFields } from './src/generated/crm.resources.ts';
      import { crmExtensionSlots, validateExtensions } from './src/generated/extensionRegistry.ts';
      import { customExtensionEntries, customExtensionOverrides } from './src/custom/overrides.ts';

      // Custom extension mounts inside LeadListPage
      const listHtml = renderToStaticMarkup(React.createElement(LeadListPage, {
        items: [],
        overrides: customExtensionOverrides,
      }));
      assert.ok(listHtml.includes('Custom Toolbar (0)'), 'Custom slot override should render inside LeadListPage');

      // Valid override check passes
      const okCheck = validateExtensions(customExtensionEntries, crmExtensionSlots);
      assert.equal(okCheck.valid, true);

      // Removing a used slot fails validation before deploy
      const remainingSlots = crmExtensionSlots.filter((s) => s.id !== 'Lead.list-toolbar');
      const missingSlotCheck = validateExtensions(customExtensionEntries, remainingSlots);
      assert.equal(missingSlotCheck.valid, false);
      assert.ok(missingSlotCheck.diagnostics.some((d) => d.code === 'MISSING_DECLARED_SLOT' && d.slotId === 'Lead.list-toolbar'));

      // Incompatible propsVersion fails validation
      const verMismatch = validateExtensions([{ ...customExtensionEntries[0], propsVersion: 99 }], crmExtensionSlots);
      assert.equal(verMismatch.valid, false);
      assert.ok(verMismatch.diagnostics.some((d) => d.code === 'INCOMPATIBLE_PROPS_VERSION'));

      // FE-03: buildFieldView & encodeWritableDraft nullable FK -> null
      const dealFields = crmEntityFields['Deal'] || crmEntityFields['Lead'] || [];
      const pkView = buildFieldView(dealFields[0], 'edit');
      assert.equal(pkView.readOnly, true);
      const nullableField = { id: 'LeadId', label: 'LeadId', kind: 'lookup', required: false, readOnly: false, nullable: true, targetEntity: 'Lead' };
      const dto = encodeWritableDraft({ LeadId: '', Email: 'a@example.com' }, [
        nullableField,
        { id: 'Email', label: 'Email', kind: 'string', required: true, readOnly: false, nullable: false },
      ]);
      assert.equal(dto.LeadId, null, 'Empty nullable FK must encode as null');
      assert.equal(dto.Email, 'a@example.com');
      console.log('FE05_FE03_OK');
    `;
    const runRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', runtimeScript],
      { cwd: frontendDir, encoding: 'utf8' }
    );
    assert.equal(runRes.status, 0, `stderr: ${runRes.stderr}\nstdout: ${runRes.stdout}`);
    assert.ok(runRes.stdout.includes('FE05_FE03_OK'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('C-02, BE-07 & C-03: CLI generate/diff/apply preserves custom files, aborts without partial writes on mid-flight conflict, isolates CRM/HRM, and builds paths with spaces', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-c02-c03-'));
  const projectsDir = path.join(tmpRoot, 'projects');
  const crmOut = path.join(tmpRoot, 'crm target');
  const hrmOut = path.join(tmpRoot, 'hrm-target');
  const changeSetPath = path.join(tmpRoot, 'crm.changeset.json');
  fs.mkdirSync(projectsDir, { recursive: true });
  fs.writeFileSync(path.join(projectsDir, 'crm.json'), JSON.stringify(crmManifest, null, 2));
  fs.writeFileSync(path.join(projectsDir, 'hrm.json'), JSON.stringify(hrmManifest, null, 2));

  try {
    // 1. CLI diff against fresh target MUST NOT write files into crmOut
    const diffFresh = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'diff', 'crm', '--out', crmOut, '--changeset', changeSetPath, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(diffFresh.status, 0, `stderr: ${diffFresh.stderr}`);
    const csSummary = JSON.parse(diffFresh.stdout);
    assert.ok(csSummary.counts.added > 10);
    assert.equal(fs.existsSync(crmOut), false, 'diff must never create or mutate target dir');
    assert.ok(fs.existsSync(changeSetPath));

    // 2. Apply changeset cleanly
    const applyRes1 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'apply', '--changeset', changeSetPath, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(applyRes1.status, 0, `stderr: ${applyRes1.stderr}`);
    const applied1 = JSON.parse(applyRes1.stdout);
    assert.equal(applied1.status, 'Applied');
    assert.ok(fs.existsSync(path.join(crmOut, 'contracts/openapi.json')));

    // 3. Repeating apply with unchanged state returns AlreadyApplied idempotently
    const applyRes2 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'apply', '--changeset', changeSetPath, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(applyRes2.status, 0, `stderr: ${applyRes2.stderr}`);
    assert.equal(JSON.parse(applyRes2.stdout).status, 'AlreadyApplied');

    // 4. Edit custom file + regenerate keeps custom bytes intact
    const customOverridePath = path.join(crmOut, 'frontend/src/custom/overrides.ts');
    fs.appendFileSync(customOverridePath, '\n// CUSTOM_KEEP_MARKER\n', 'utf8');
    const customSha = sha256(fs.readFileSync(customOverridePath, 'utf8'));

    const genRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'generate', 'crm', '--out', crmOut, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(genRes.status, 0, `stderr: ${genRes.stderr}`);
    assert.equal(sha256(fs.readFileSync(customOverridePath, 'utf8')), customSha);

    // 5. Modify manifest for diff -> then mutate both target custom file AND manifest between diff and apply -> MUST fail with conflict & 0 partial writes
    const updatedCrm = { ...crmManifest, name: 'CRM Changed For Diff' };
    fs.writeFileSync(path.join(projectsDir, 'crm.json'), JSON.stringify(updatedCrm, null, 2));

    const conflictCsPath = path.join(tmpRoot, 'crm.conflict.changeset.json');
    const diff2 = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'diff', 'crm', '--out', crmOut, '--changeset', conflictCsPath, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(diff2.status, 0, `stderr: ${diff2.stderr}`);

    // Snapshot generated OpenAPI contract before conflict
    const openApiPath = path.join(crmOut, 'contracts/openapi.json');
    const openApiBefore = fs.readFileSync(openApiPath, 'utf8');

    // Simulate external edits between diff and apply
    fs.appendFileSync(customOverridePath, '\n// CONCURRENT_CUSTOM_EDIT\n', 'utf8');
    fs.writeFileSync(path.join(projectsDir, 'crm.json'), JSON.stringify({ ...updatedCrm, description: 'Concurrent manifest edit' }, null, 2));

    const conflictApply = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'apply', '--changeset', conflictCsPath, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.notEqual(conflictApply.status, 0, 'Apply after mid-flight modification must fail non-zero');
    const stderrText = conflictApply.stderr;
    const conflictErr = JSON.parse(stderrText.slice(stderrText.indexOf('{')));
    assert.equal(conflictErr.code, 'APPLY_CONFLICT');
    assert.ok(conflictErr.conflicts.some((c) => c.includes('overrides.ts')));
    assert.ok(conflictErr.conflicts.some((c) => c.includes('manifest:crm.json')));
    assert.equal(fs.readFileSync(openApiPath, 'utf8'), openApiBefore, 'Conflict must leave existing generated files untouched (zero partial writes)');

    // 6. Generate HRM independently without touching CRM
    const hrmGen = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'generate', 'hrm', '--out', hrmOut, '--projects-dir', projectsDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(hrmGen.status, 0, `stderr: ${hrmGen.stderr}`);
    assert.ok(fs.existsSync(path.join(hrmOut, 'contracts/openapi.json')));
    assert.equal(fs.existsSync(path.join(hrmOut, 'frontend/src/generated/hrm.generated.ts')), true);
    assert.equal(fs.existsSync(path.join(hrmOut, 'frontend/src/generated/crm.generated.ts')), false);

    // 7. C-03: CLI build succeeds on directory path containing spaces
    const buildWithSpaceDir = path.join(tmpRoot, 'space build target');
    const buildRes = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'cli.ts', 'build', 'crm', '--out', buildWithSpaceDir],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(buildRes.status, 0, `stderr: ${buildRes.stderr}\nstdout: ${buildRes.stdout}`);
    const buildReport = JSON.parse(buildRes.stdout);
    assert.equal(buildReport.ok, true);
    assert.equal(buildReport.conformancePassed, true);
    assert.equal(buildReport.frontendBuild, 'passed');
    assert.ok(fs.existsSync(path.join(buildWithSpaceDir, 'frontend/dist/index.html')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('BE-06 & D-05: Emitted C# includes RequireAuthorization, workspace/owner scoping predicates & JWT setup; D-05 rejects 1-byte SQL digest mismatch on publish', async () => {
  // BE-06 C# emitter assertions
  const bundle = emitCodeBundle(crmManifest, settings, profile, crmFixtures);
  const endpoints = bundle.artifacts.csharpEndpoints;
  assert.ok(endpoints.includes('AddBusinessForgeAuthorization'));
  assert.ok(endpoints.includes('.RequireAuthorization("Policy_'));
  assert.ok(endpoints.includes('ApplyWorkspaceScope'));
  assert.ok(endpoints.includes('actorWorkspace = http.User.FindFirst("workspace_id")?.Value'));
  assert.ok(endpoints.includes('return Results.Forbid();'));

  const runnable = buildStandaloneAppFiles(crmManifest, settings, profile, crmFixtures);
  const programCs = runnable['backend/src/Crm.Web/Program.cs'];
  assert.ok(programCs.includes('AddJwtBearer()'));
  assert.ok(programCs.includes('AddBusinessForgeAuthorization()'));
  assert.ok(programCs.includes('app.UseAuthentication()'));

  // D-05 diff checksum + /publish 1-byte mismatch rejection
  const withNote = structuredClone(crmManifest);
  withNote.entities.find((e) => e.name === 'Lead').fields.push({ name: 'TempNote', type: 'string', required: false });
  const modifiedCrm = structuredClone(crmManifest);
  const diff = diffManifests(withNote, modifiedCrm);
  assert.equal(diff.overallSafety, 'Destructive');
  assert.ok(diff.upSqlSha256 && diff.upSqlSha256.length === 64);

  const alteredSql = diff.upSql.slice(0, -1) + (diff.upSql.endsWith(' ') ? ';' : ' ');
  assert.notEqual(sha256(alteredSql), diff.upSqlSha256);

  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const session = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'ext_cli_admin', password: 'ExtCliPassword123!' }),
    }).then((r) => r.json());
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${session.token}`,
    };

    // Rev +1: add TempNote, Rev +2: drop TempNote to trigger Destructive diff
    const put1 = await fetch(`${baseUrl}/api/projects/crm/manifest`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ manifest: withNote, summary: 'Add TempNote' }),
    });
    assert.equal(put1.status, 200);
    const putRes = await fetch(`${baseUrl}/api/projects/crm/manifest`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ manifest: modifiedCrm, summary: 'Drop TempNote' }),
    });
    assert.equal(putRes.status, 200);

    const preview = await fetch(`${baseUrl}/api/projects/crm/publication-preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(preview.migrationDiff.overallSafety, 'Destructive');
    assert.equal(preview.migrationDiff.canApply, false);
    assert.equal(preview.migrationDiff.upSqlSha256, diff.upSqlSha256);

    // Passing modified approvedSqlSha256 (even 1-byte difference) is rejected 422 MIGRATION_SQL_DIGEST_MISMATCH
    const tamperedPub = await fetch(`${baseUrl}/api/projects/crm/publish`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expectedBaseSha: preview.remoteMainSha,
        migrationApproved: true,
        approvedSqlSha256: sha256(alteredSql),
      }),
    });
    assert.equal(tamperedPub.status, 422);
    const tamperedBody = await tamperedPub.json();
    assert.equal(tamperedBody.code, 'MIGRATION_SQL_DIGEST_MISMATCH');

    // Exact approvedSqlSha256 succeeds
    const validPub = await fetch(`${baseUrl}/api/projects/crm/publish`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expectedBaseSha: preview.remoteMainSha,
        migrationApproved: true,
        approvedSqlSha256: preview.migrationDiff.upSqlSha256,
      }),
    });
    assert.equal(validPub.status, 201);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }
});
