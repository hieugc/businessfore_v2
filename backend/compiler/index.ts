export * from '../shared/hash.ts';
export * from './contracts.ts';
export * from './validator.ts';
export * from './ir-diff.ts';
export * from './planner.ts';
export * from './graph-simulator.ts';
export * from './operator-registry.ts';
export * from './ts-indexer.ts';
export * from './impact-analyzer.ts';
export * from './feature-registry.ts';
export * from './extension-registry.ts';
export * from './async-pipeline.ts';
export * from './orchestrator.ts';
export * from './emitters/elsa-emitter.ts';
export * from './packager.ts';
export * from './test-profile-runner.ts';

import type { ArchitectureProfile, BusinessManifest, FixtureFile, ProjectSettings } from './contracts.ts';
import { compileBusinessIr } from './ir-diff.ts';
import { buildImpactGraph } from './impact-analyzer.ts';
import { buildSourceTreePreview, checkConformance, compileGenerationPlan } from './planner.ts';
import { emitCsharpArtifacts } from './emitters/csharp-emitter.ts';
import { emitElsaArtifacts } from './emitters/elsa-emitter.ts';
import { emitFrontendArtifacts, emitRunnableFrontendFiles } from './emitters/frontend-emitter.ts';
import { emitSeedSql, emitSqlDdl } from './emitters/sql-emitter.ts';
import { emitTestAndTraceArtifacts } from './emitters/tests-emitter.ts';

export function emitCodeBundle(
  manifest: BusinessManifest,
  settings: ProjectSettings,
  profile: ArchitectureProfile,
  fixtures: FixtureFile | null,
  revisionSha?: string
) {
  const ir = compileBusinessIr(manifest);
  const effectiveSha = revisionSha || ir.irDigest;
  const plan = compileGenerationPlan(ir, profile, settings);
  const conformance = checkConformance(manifest, profile, settings);
  const sourceTree = buildSourceTreePreview(manifest, profile, settings);

  const sqlDdl = emitSqlDdl(manifest, settings, ir.irDigest);
  const seedSql = emitSeedSql(manifest, fixtures);
  const csharp = emitCsharpArtifacts(manifest, profile);
  const elsa = emitElsaArtifacts(manifest);
  const frontend = emitFrontendArtifacts(manifest);
  const runnableFrontendFiles = emitRunnableFrontendFiles(manifest);
  const testsAndTrace = emitTestAndTraceArtifacts(manifest, {
    sqlDdl,
    csharpModels: csharp.csharpModels,
    csharpDbContext: csharp.csharpDbContext,
    csharpEndpoints: csharp.csharpEndpoints,
    csharpCustomExtensions: csharp.csharpCustomExtensions,
    typescriptModels: frontend.typescriptModels,
    typescriptClient: frontend.typescriptClient,
    typescriptResources: frontend.refineResources,
    reactPages: frontend.reactPages,
    runnableFrontendFiles,
    revisionSha: effectiveSha,
  });
  const impactGraph = buildImpactGraph(
    manifest,
    testsAndTrace.symbolIndex,
    testsAndTrace.resourceMaps,
    effectiveSha
  );

  return {
    ir,
    plan,
    conformance,
    sourceTree,
    symbolIndex: testsAndTrace.symbolIndex,
    tsIndex: testsAndTrace.tsIndex,
    resourceMaps: testsAndTrace.resourceMaps,
    impactGraph,
    sequenceDiagrams: testsAndTrace.sequenceDiagrams,
    artifacts: {
      sqlDdl,
      seedSql,
      csharpModels: csharp.csharpModels,
      csharpDbContext: csharp.csharpDbContext,
      csharpEndpoints: csharp.csharpEndpoints,
      csharpScaffolding: csharp.csharpScaffolding,
      csharpCustomExtensions: csharp.csharpCustomExtensions,
      elsaDefinitionsJson: elsa.elsaDefinitionsJson,
      elsaActivitiesCs: elsa.elsaActivitiesCs,
      openApiJson: frontend.openApiJson,
      typescriptModels: frontend.typescriptModels,
      typescriptClient: frontend.typescriptClient,
      refineResources: frontend.refineResources,
      extensionRegistryTs: frontend.extensionRegistryTs,
      customOverridesTs: frontend.customOverridesTs,
      reactPages: frontend.reactPages,
      nunitTests: testsAndTrace.nunitTests,
      playwrightTests: testsAndTrace.playwrightTests,
      integrationTests: testsAndTrace.integrationTests,
      generationPlanJson: JSON.stringify(plan, null, 2),
      conformanceReportJson: JSON.stringify(conformance, null, 2),
    },
  };
}
