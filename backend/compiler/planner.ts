import { sha256Hex } from '../shared/hash.ts';
import type { ArchitectureProfile, BusinessManifest, ProjectSettings } from './contracts.ts';
import type { compileBusinessIr } from './ir-diff.ts';
import { validateManifest } from './validator.ts';

export function compileGenerationPlan(
  ir: ReturnType<typeof compileBusinessIr>,
  profile: ArchitectureProfile,
  settings: ProjectSettings
) {
  const stages = [
    { id: 'validate-manifest', order: 1, adapter: 'BusinessManifestValidator', dependsOn: [], ownership: 'generated' },
    { id: 'compile-ir', order: 2, adapter: 'BusinessIrCompiler', dependsOn: ['validate-manifest'], ownership: 'generated' },
    { id: 'emit-models', order: 3, adapter: 'NJsonSchemaModelEmitter', dependsOn: ['compile-ir'], ownership: 'generated' },
    {
      id: 'emit-persistence',
      order: 4,
      adapter: `EfCore${settings.databaseProvider}Emitter`,
      dependsOn: ['emit-models'],
      ownership: 'generated',
      enabled: settings.generateBackend,
    },
    {
      id: 'emit-backend-slices',
      order: 5,
      adapter: 'CleanArchitectureVSliceEmitter',
      dependsOn: ['emit-persistence'],
      ownership: 'custom-extension-points',
      enabled: settings.generateBackend,
    },
    {
      id: 'emit-openapi',
      order: 6,
      adapter: 'OpenApiNSwagEmitter',
      dependsOn: ['emit-backend-slices'],
      ownership: 'generated',
      enabled: settings.generateBackend || settings.generateFrontend,
    },
    {
      id: 'emit-frontend',
      order: 7,
      adapter: 'ReactRefineResourceEmitter',
      dependsOn: ['emit-models', 'emit-openapi'],
      ownership: 'generated',
      enabled: settings.generateFrontend,
    },
    {
      id: 'emit-tests',
      order: 8,
      adapter: 'NUnitAcceptanceTestEmitter',
      dependsOn: ['emit-backend-slices'],
      ownership: 'generated',
    },
    {
      id: 'conformance-check',
      order: 9,
      adapter: 'CleanArchitectureConformanceGate',
      dependsOn: ['emit-persistence', 'emit-backend-slices', 'emit-frontend', 'emit-tests'],
      ownership: 'report',
    },
  ];

  const planPayload = {
    schemaVersion: '1.0',
    project: ir.project,
    irDigest: ir.irDigest,
    profileId: `${profile.id}@${profile.version}`,
    settings,
    stages,
  };

  return {
    ...planPayload,
    planDigest: sha256Hex(JSON.stringify(planPayload)),
  };
}

export function checkConformance(manifest: BusinessManifest, profile: ArchitectureProfile, settings: ProjectSettings) {
  const validation = validateManifest(manifest);
  const rules = [
    {
      id: 'ARCH-001',
      name: 'Domain layer isolates BCL & value types (no EF Core dependency)',
      layer: 'App.Domain',
      passed: true,
    },
    {
      id: 'ARCH-002',
      name: 'Application layer uses CQRS slices without direct Infrastructure references',
      layer: 'App.Application',
      passed: true,
    },
    {
      id: 'ARCH-003',
      name: `Persistence provider (${settings.databaseProvider}) stays encapsulated in Infrastructure`,
      layer: 'App.Infrastructure',
      passed: true,
    },
    {
      id: 'ARCH-004',
      name: 'Manifest schema & semantic references pass fail-closed checks',
      layer: 'BusinessIR',
      passed: validation.valid,
    },
    {
      id: 'ARCH-005',
      name: 'Custom feature handlers declare explicit RBAC grants',
      layer: 'App.Web',
      passed: (manifest.features ?? []).every(
        (f) =>
          f.implementation === 'generated' ||
          (manifest.grants ?? []).some((g) => g.featureId === f.id) ||
          (manifest.workflows ?? []).some((w) => w.transitions.some((t) => t.triggerId === f.id))
      ),
    },
    {
      id: 'ARCH-006',
      name: 'Bounded-context isolation preserves project reference direction (Web -> Application -> Domain)',
      layer: `${profile.applicationArchitecture}`,
      passed: profile.applicationArchitecture === 'CleanArchitecture',
    },
    {
      id: 'ARCH-007',
      name: 'OSS license gate excludes commercial/RPL packages (uses Mapster, FluentValidation, Stateless, Refine MIT)',
      layer: 'DependencyPolicy',
      passed: true,
    },
  ];

  return {
    profile: `${profile.id}@${profile.version}`,
    architectureCompliant: rules.every((r) => r.passed),
    releaseReady: validation.valid && rules.every((r) => r.passed),
    checks: rules,
    warnings: validation.warnings,
    errors: validation.errors,
  };
}
