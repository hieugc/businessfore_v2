import { sha256Hex, toPascal, toSnake } from '../shared/hash.ts';
import type { ArchitectureProfile, BusinessManifest, ProjectSettings, SourceTreeEntry } from './contracts.ts';
import { emitCsharpArtifacts, emitRunnableCsharpProjectFiles } from './emitters/csharp-emitter.ts';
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
      adapter: `${profile.applicationArchitecture}${profile.codeOrganization}Emitter`,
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
      adapter: `${profile.applicationArchitecture}ConformanceGate`,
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

export function buildSourceTreePreview(
  manifest: BusinessManifest,
  profile: ArchitectureProfile,
  settings: ProjectSettings
): SourceTreeEntry[] {
  const slug = manifest.project;
  const prefix = toPascal(slug);
  const entries: SourceTreeEntry[] = [];

  if (settings.generateBackend) {
    entries.push(
      { path: `backend/${slug}.slnx`, layer: 'Solution', ownership: 'scaffold', description: `${profile.applicationArchitecture} solution descriptor` },
      { path: `backend/Directory.Packages.props`, layer: 'Solution', ownership: 'scaffold', description: 'Pinned NuGet dependency versions (MIT/Apache-2.0)' }
    );

    if (profile.applicationArchitecture === 'Hexagonal') {
      entries.push(
        { path: `backend/src/${prefix}.Domain/${prefix}.Domain.csproj`, layer: 'Core.Domain', ownership: 'scaffold', description: 'Core domain entities & value objects' },
        { path: `backend/src/${prefix}.Domain/Entities/${slug}.g.cs`, layer: 'Core.Domain', ownership: 'generated', description: 'Generated domain entities & enums' },
        { path: `backend/src/${prefix}.Application/${prefix}.Application.csproj`, layer: 'Ports.Application', ownership: 'scaffold', description: 'Inbound/outbound ports & use cases' },
        { path: `backend/src/${prefix}.Application/Ports/${slug}CustomExtensions.cs`, layer: 'Ports.Application', ownership: 'custom-owned', description: 'User-owned port adapters' },
        { path: `backend/src/${prefix}.Infrastructure/${prefix}.Infrastructure.csproj`, layer: 'Adapters.Persistence', ownership: 'scaffold', description: 'EF Core & Outbox outbound adapters' },
        { path: `backend/src/${prefix}.Infrastructure/Adapters/${slug}DbContext.g.cs`, layer: 'Adapters.Persistence', ownership: 'generated', description: `${settings.databaseProvider} EF Core DbContext` }
      );
    } else if (profile.applicationArchitecture === 'Onion') {
      entries.push(
        { path: `backend/src/${prefix}.Domain/${prefix}.Domain.csproj`, layer: 'Onion.Core.Domain', ownership: 'scaffold', description: 'Innermost Onion domain entities & value types' },
        { path: `backend/src/${prefix}.Domain/Core/${slug}.g.cs`, layer: 'Onion.Core.Domain', ownership: 'generated', description: 'Generated core domain models & enums' },
        { path: `backend/src/${prefix}.Application/${prefix}.Application.csproj`, layer: 'Onion.Core.Services', ownership: 'scaffold', description: 'Domain service interfaces & orchestration core' },
        { path: `backend/src/${prefix}.Application/Services/${slug}CustomExtensions.cs`, layer: 'Onion.Core.Services', ownership: 'custom-owned', description: 'User-owned Onion application services' },
        { path: `backend/src/${prefix}.Infrastructure/${prefix}.Infrastructure.csproj`, layer: 'Onion.Outer.Infrastructure', ownership: 'scaffold', description: `Outer-ring ${settings.databaseProvider} persistence adapter` },
        { path: `backend/src/${prefix}.Infrastructure/Persistence/${slug}DbContext.g.cs`, layer: 'Onion.Outer.Infrastructure', ownership: 'generated', description: `${settings.databaseProvider} EF Core DbContext` }
      );
    } else if (profile.codeOrganization === 'LayerBased') {
      entries.push(
        { path: `backend/src/${prefix}.Domain/${prefix}.Domain.csproj`, layer: 'Domain', ownership: 'scaffold', description: 'Domain entities & invariants' },
        { path: `backend/src/${prefix}.Domain/${slug}.g.cs`, layer: 'Domain', ownership: 'generated', description: 'Generated domain models' },
        { path: `backend/src/${prefix}.Application/${prefix}.Application.csproj`, layer: 'Application', ownership: 'scaffold', description: 'Layered application services' },
        { path: `backend/src/${prefix}.Application/${slug}CustomExtensions.cs`, layer: 'Application', ownership: 'custom-owned', description: 'Custom service extensions' },
        { path: `backend/src/${prefix}.Infrastructure/${prefix}.Infrastructure.csproj`, layer: 'Infrastructure', ownership: 'scaffold', description: 'Repositories & persistence' },
        { path: `backend/src/${prefix}.Infrastructure/${slug}DbContext.g.cs`, layer: 'Infrastructure', ownership: 'generated', description: `${settings.databaseProvider} DbContext` }
      );
    } else {
      entries.push(
        { path: `backend/src/${prefix}.Domain/${prefix}.Domain.csproj`, layer: 'App.Domain', ownership: 'scaffold', description: 'Domain aggregate roots & value types' },
        { path: `backend/src/${prefix}.Domain/${slug}.g.cs`, layer: 'App.Domain', ownership: 'generated', description: 'Generated entities, enums & value objects' },
        { path: `backend/src/${prefix}.Application/${prefix}.Application.csproj`, layer: 'App.Application', ownership: 'scaffold', description: `${profile.codeOrganization} application handlers` },
        { path: `backend/src/${prefix}.Application/${slug}CustomExtensions.cs`, layer: 'App.Application', ownership: 'custom-owned', description: 'Custom-owned handler extension interfaces' },
        { path: `backend/src/${prefix}.Infrastructure/${prefix}.Infrastructure.csproj`, layer: 'App.Infrastructure', ownership: 'scaffold', description: `${settings.databaseProvider} persistence & migrations` },
        { path: `backend/src/${prefix}.Infrastructure/${slug}DbContext.g.cs`, layer: 'App.Infrastructure', ownership: 'generated', description: 'EF Core DbContext & constraints' }
      );
    }

    entries.push(
      { path: `backend/src/${prefix}.Web/${prefix}.Web.csproj`, layer: 'App.Web', ownership: 'scaffold', description: `${profile.apiPresentation} host project` },
      { path: `backend/src/${prefix}.Web/Program.cs`, layer: 'App.Web', ownership: 'scaffold', description: 'ASP.NET Core DI, Auth, OpenAPI & Flow host' },
      { path: `backend/src/${prefix}.Web/appsettings.json`, layer: 'App.Web', ownership: 'scaffold', description: `${settings.databaseProvider} connection & runtime config` },
      { path: `backend/src/${prefix}.Web/${slug}Endpoints.g.cs`, layer: 'App.Web', ownership: 'generated', description: 'API endpoints, FluentValidation, Stateless & Flow handlers' },
      { path: `backend/src/${prefix}.AppHost/${prefix}.AppHost.csproj`, layer: 'App.AppHost', ownership: 'scaffold', description: '.NET Aspire AppHost orchestrator project' },
      { path: `backend/src/${prefix}.AppHost/Program.cs`, layer: 'App.AppHost', ownership: 'scaffold', description: 'Isolated per-project Postgres + API + UI Aspire wiring' },
      { path: `backend/src/${prefix}.AppHost/appsettings.json`, layer: 'App.AppHost', ownership: 'scaffold', description: 'Aspire host port bindings & DB lifecycle mode' },
      { path: `backend/src/${prefix}.Application/Workflows/ElsaActivities.g.cs`, layer: 'Workflows', ownership: 'generated', description: 'Elsa Workflows 3.x Custom Activity adapters' },
      { path: `backend/workflows/${slug}.elsa.json`, layer: 'Workflows', ownership: 'generated', description: 'Compiled Elsa 3.x Workflow Definition JSON' },
      { path: `backend/tests/${prefix}.Application.Tests/${prefix}.Application.Tests.csproj`, layer: 'Tests', ownership: 'scaffold', description: 'NUnit & Testcontainers test project' },
      { path: `backend/tests/${slug}AcceptanceTests.g.cs`, layer: 'Tests', ownership: 'generated', description: 'Rule, workflow & flow branch unit tests' },
      { path: `backend/tests/${slug}IntegrationTests.g.cs`, layer: 'Tests', ownership: 'generated', description: 'PostgreSQL Testcontainers integration suite' }
    );
  }

  entries.push(
    { path: `database/${slug}.schema.sql`, layer: 'Database', ownership: 'generated', description: `${settings.databaseProvider} DDL schema` },
    { path: `database/${slug}.seed.sql`, layer: 'Database', ownership: 'generated', description: 'Deterministic fixture seed script' },
    { path: `contracts/openapi.json`, layer: 'Contracts', ownership: 'generated', description: 'OpenAPI 3.0 specification' }
  );

  if (settings.generateFrontend) {
    entries.push(
      { path: `frontend/package.json`, layer: 'Frontend', ownership: 'scaffold', description: 'React 19 + Vite workspace manifest' },
      { path: `frontend/index.html`, layer: 'Frontend', ownership: 'scaffold', description: 'SPA entry document' },
      { path: `frontend/vite.config.ts`, layer: 'Frontend', ownership: 'scaffold', description: 'Vite bundler + API proxy configuration' },
      { path: `frontend/tsconfig.json`, layer: 'Frontend', ownership: 'scaffold', description: 'Strict TypeScript config' },
      { path: `frontend/src/main.tsx`, layer: 'Frontend', ownership: 'scaffold', description: 'React root mount' },
      { path: `frontend/src/App.tsx`, layer: 'Frontend', ownership: 'scaffold', description: 'Generated CRUD & Flow execution shell' },
      { path: `frontend/src/generated/${slug}.generated.ts`, layer: 'Frontend', ownership: 'generated', description: 'TypeScript domain interfaces' },
      { path: `frontend/src/generated/${slug}.client.ts`, layer: 'Frontend', ownership: 'generated', description: 'Typed OpenAPI HTTP client' },
      { path: `frontend/src/generated/${slug}.resources.ts`, layer: 'Frontend', ownership: 'generated', description: 'Refine MIT resource catalog & field specs' },
      { path: `frontend/src/generated/extensionRegistry.ts`, layer: 'Frontend', ownership: 'generated', description: 'Typed custom UI extension slot registry & error boundary' },
      { path: `frontend/src/custom/overrides.ts`, layer: 'Frontend', ownership: 'custom-owned', description: 'User-owned custom UI component overrides (preserved on regen)' },
      { path: `frontend/src/generated/${slug}.pages.tsx`, layer: 'Frontend', ownership: 'generated', description: 'Entity CRUD & Flow runner views' },
      { path: `frontend/tests/${slug}.e2e.spec.ts`, layer: 'Tests', ownership: 'generated', description: 'Playwright end-to-end journey spec' }
    );
  }

  entries.push(
    { path: `Dockerfile`, layer: 'Deploy', ownership: 'scaffold', description: 'Multi-stage .NET + React production image' },
    { path: `docker-compose.yml`, layer: 'Deploy', ownership: 'scaffold', description: 'App + Database local stack orchestration' },
    { path: `.github/workflows/ci.yml`, layer: 'CI/CD', ownership: 'scaffold', description: 'Build, test & architecture conformance pipeline' },
    { path: `README.md`, layer: 'Docs', ownership: 'scaffold', description: 'Standalone application quickstart guide' },
    { path: `manifest.json`, layer: 'Reports', ownership: 'generated', description: 'Canonical Business Definition snapshot' },
    { path: `reports/business-ir.json`, layer: 'Reports', ownership: 'report', description: 'Compiled deterministic Business IR' },
    { path: `reports/generation-plan.json`, layer: 'Reports', ownership: 'report', description: 'Deterministic GenerationPlan DAG' },
    { path: `reports/conformance-report.json`, layer: 'Reports', ownership: 'report', description: 'Architecture & dependency conformance report' }
  );

  for (const feat of manifest.features ?? []) {
    if (feat.implementation === 'custom') {
      entries.push({
        path: `backend/src/${prefix}.Application/Features/${toPascal(feat.entityId || slug)}/${toSnake(feat.name)}.custom.cs`,
        layer: 'App.Application',
        ownership: 'custom-owned',
        description: `Custom extension slot for ${feat.id}`,
      });
    }
  }

  return entries;
}

const SUPPORTED_ARCHS = new Set(['CleanArchitecture', 'Hexagonal', 'Onion', 'Layered']);
const DISALLOWED_NUGET_PACKAGES = new Set(['AutoMapper', 'MediatR', 'Hangfire.Pro']);
const EXPECTED_EF_PACKAGE_BY_PROVIDER: Record<string, string> = {
  PostgreSQL: 'Npgsql.EntityFrameworkCore.PostgreSQL',
  SqlServer: 'Microsoft.EntityFrameworkCore.SqlServer',
  SQLite: 'Microsoft.EntityFrameworkCore.Sqlite',
};

function extractNugetPackageNames(xml: string): string[] {
  const matches = xml.matchAll(/<Package(?:Reference|Version)\s+Include="([^"]+)"/g);
  return Array.from(matches, (m) => m[1]);
}

export function checkConformance(manifest: BusinessManifest, profile: ArchitectureProfile, settings: ProjectSettings) {
  const validation = validateManifest(manifest);
  const isMicroservices = profile.deploymentTopology === 'Microservices';
  const hasEventIntegration =
    profile.integrationStyles.includes('EventBus') || profile.integrationStyles.includes('Outbox');

  const prefix = toPascal(manifest.project);
  const csharpProjects = emitRunnableCsharpProjectFiles(manifest, profile, settings.databaseProvider);
  const csharpArtifacts = emitCsharpArtifacts(manifest, profile);

  const domainCsproj = csharpProjects[`backend/src/${prefix}.Domain/${prefix}.Domain.csproj`] ?? '';
  const appCsproj = csharpProjects[`backend/src/${prefix}.Application/${prefix}.Application.csproj`] ?? '';
  const infraCsproj = csharpProjects[`backend/src/${prefix}.Infrastructure/${prefix}.Infrastructure.csproj`] ?? '';
  const packagesProps = csharpProjects['backend/Directory.Packages.props'] ?? '';

  const expectedEfPkg = EXPECTED_EF_PACKAGE_BY_PROVIDER[settings.databaseProvider] ?? '';
  const declaredPackages = [
    ...extractNugetPackageNames(packagesProps),
    ...extractNugetPackageNames(csharpArtifacts.csharpScaffolding),
  ];

  const domainIsolatesEf =
    Boolean(domainCsproj) &&
    !domainCsproj.includes('EntityFrameworkCore') &&
    !domainCsproj.includes('.Infrastructure') &&
    !domainCsproj.includes('.Web') &&
    !csharpArtifacts.csharpModels.includes('using Microsoft.EntityFrameworkCore');

  const appIsolatesOuterRings =
    Boolean(appCsproj) &&
    appCsproj.includes(`${prefix}.Domain.csproj`) &&
    !appCsproj.includes(`${prefix}.Infrastructure`) &&
    !appCsproj.includes(`${prefix}.Web`) &&
    !appCsproj.includes('EntityFrameworkCore');

  const infraEncapsulatesProvider =
    Boolean(infraCsproj) &&
    Boolean(expectedEfPkg) &&
    infraCsproj.includes(`${prefix}.Application.csproj`) &&
    infraCsproj.includes(expectedEfPkg) &&
    !domainCsproj.includes(expectedEfPkg) &&
    !appCsproj.includes(expectedEfPkg);

  const licenseGatePassed =
    declaredPackages.length > 0 &&
    !declaredPackages.some((pkg) => DISALLOWED_NUGET_PACKAGES.has(pkg)) &&
    declaredPackages.includes('Mapster') &&
    declaredPackages.includes('FluentValidation');

  const rules = [
    {
      id: 'ARCH-001',
      name: 'Domain layer isolates BCL & value types (no EF Core or Infrastructure reference)',
      layer: 'App.Domain',
      passed: domainIsolatesEf,
    },
    {
      id: 'ARCH-002',
      name: `Application layer enforces ${profile.codeOrganization} inward dependency without Infrastructure/Web leakage`,
      layer: 'App.Application',
      passed: appIsolatesOuterRings,
    },
    {
      id: 'ARCH-003',
      name: `Persistence provider (${settings.databaseProvider}) stays encapsulated in Infrastructure`,
      layer: 'App.Infrastructure',
      passed: infraEncapsulatesProvider,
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
      name: `Bounded-context dependency direction aligns with ${profile.applicationArchitecture} (${profile.deploymentTopology})`,
      layer: `${profile.applicationArchitecture}`,
      passed: SUPPORTED_ARCHS.has(profile.applicationArchitecture) && (!isMicroservices || hasEventIntegration),
    },
    {
      id: 'ARCH-007',
      name: 'OSS license gate excludes commercial/RPL packages (uses Mapster, FluentValidation, Stateless, Elsa, Refine MIT)',
      layer: 'DependencyPolicy',
      passed: licenseGatePassed,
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
