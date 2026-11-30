import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeExecutionGraph,
  buildSourceTreePreview,
  buildStandaloneAppFiles,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  diffManifests,
  emitCodeBundle,
  runTestSuite,
  simulateRule,
  simulateWorkflow,
  validateManifest,
} from '../../compiler.ts';

const root = path.resolve(import.meta.dirname, '..', '..');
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

for (const slug of ['crm', 'hrm', 'inventory']) {
  test(`P1-P9/AR/EX compiler pipeline passes cleanly for ${slug}`, () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', `${slug}.json`), 'utf8'));
    const fixture = JSON.parse(fs.readFileSync(path.join(root, 'business', 'fixtures', `${slug}.json`), 'utf8'));

    const validation = validateManifest(manifest);
    assert.equal(validation.valid, true, JSON.stringify(validation.errors));

    const ir1 = compileBusinessIr(manifest);
    const ir2 = compileBusinessIr(manifest);
    assert.equal(ir1.irDigest, ir2.irDigest, 'IR digest must be deterministic');

    const plan1 = compileGenerationPlan(ir1, profile, settings);
    const plan2 = compileGenerationPlan(ir2, profile, settings);
    assert.equal(plan1.planDigest, plan2.planDigest, 'GenerationPlan digest must be byte-identical');
    assert.equal(plan1.stages.length, 9);

    const conf = checkConformance(manifest, profile, settings);
    assert.equal(conf.architectureCompliant, true);
    assert.ok(conf.checks.some((c) => c.id === 'ARCH-007' && c.passed));

    const graph = analyzeExecutionGraph(manifest);
    assert.equal(graph.cycleCount, 0);

    const suite = runTestSuite(manifest);
    assert.equal(suite.allPassed, true);

    const bundle = emitCodeBundle(manifest, settings, profile, fixture);
    assert.match(bundle.artifacts.csharpScaffolding, /Mapster/);
    assert.doesNotMatch(bundle.artifacts.csharpScaffolding, /<PackageReference Include="AutoMapper"/);
    assert.match(bundle.artifacts.csharpCustomExtensions, /businessforge-custom-owned/);
    assert.match(bundle.artifacts.playwrightTests, /@playwright\/test/);
    assert.match(bundle.artifacts.integrationTests, /Testcontainers\.PostgreSql/);
    assert.ok(bundle.symbolIndex.length >= manifest.entities.length);
  });
}

test('P2/D-03/D-05 diff detects safe vs destructive changes and emits rollback SQL', () => {
  const crm = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
  const removedEntity = structuredClone(crm);
  removedEntity.entities = removedEntity.entities.slice(1);
  const destructive = diffManifests(crm, removedEntity);
  assert.equal(destructive.overallSafety, 'Destructive');
  assert.match(destructive.upSql, /DROP TABLE/);

  const addedOptionalField = structuredClone(crm);
  addedOptionalField.entities[0].fields.push({ name: 'Notes', type: 'string', required: false });
  const safe = diffManifests(crm, addedOptionalField);
  assert.equal(safe.overallSafety, 'Safe');
  assert.match(safe.upSql, /ADD COLUMN/);
});

test('P7/B-05/B-07 rule and workflow simulation enforce domain invariants', () => {
  const crm = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
  if (crm.rules?.length) {
    const minRule = crm.rules.find((r) => r.kind === 'minimum');
    if (minRule) {
      assert.equal(simulateRule(minRule, (minRule.operand ?? 0) - 1).valid, false);
      assert.equal(simulateRule(minRule, minRule.operand ?? 0).valid, true);
    }
  }
  if (crm.workflows?.length) {
    const wf = crm.workflows[0];
    const terminal = wf.states.find((s) => s.terminal);
    if (terminal && wf.transitions.length) {
      const blocked = simulateWorkflow(wf, terminal.id, wf.transitions[0].triggerId);
      assert.equal(blocked.allowed, false);
    }
  }
});

test('AR/P2 all 6 architecture preset profiles including Onion emit matching source tree & pass structural conformance', () => {
  const crm = JSON.parse(fs.readFileSync(path.join(root, 'business', 'projects', 'crm.json'), 'utf8'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'business', 'fixtures', 'crm.json'), 'utf8'));
  const profilesDir = path.join(root, 'business', 'architecture', 'profiles');
  const profileFiles = fs.readdirSync(profilesDir).filter((f) => f.endsWith('.json'));
  assert.ok(profileFiles.includes('onion-architecture-ddd-1.0.0.json'), 'Onion Architecture preset must be present');
  assert.ok(profileFiles.length >= 6, `Expected at least 6 architecture presets, found ${profileFiles.length}`);

  for (const file of profileFiles) {
    const prof = JSON.parse(fs.readFileSync(path.join(profilesDir, file), 'utf8'));
    const conf = checkConformance(crm, prof, settings);
    assert.equal(conf.architectureCompliant, true, `${file} should pass conformance checks: ${JSON.stringify(conf.checks)}`);

    const previewPaths = new Set(buildSourceTreePreview(crm, prof, settings).map((e) => e.path));
    const generatedFiles = buildStandaloneAppFiles(crm, settings, prof, fixture);
    for (const p of previewPaths) {
      assert.ok(p in generatedFiles, `Source tree preview path ${p} missing in emitted files for ${prof.id}`);
    }
  }

  // Non-hardcoded ARCH checks detect invalid architecture/provider mismatch
  const badArchConf = checkConformance(crm, { ...profile, deploymentTopology: 'Microservices', integrationStyles: ['REST'] }, settings);
  assert.equal(badArchConf.checks.find((c) => c.id === 'ARCH-006')?.passed, false);

  const badProviderConf = checkConformance(crm, profile, { ...settings, databaseProvider: 'UnknownDb' });
  assert.equal(badProviderConf.checks.find((c) => c.id === 'ARCH-003')?.passed, false);
});
