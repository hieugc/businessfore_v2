import crypto from 'node:crypto';
import path from 'node:path';
import { emitCodeBundle, sha256Hex } from '../../compiler/index.ts';
import type { ArchitectureProfile, FixtureFile } from '../../compiler/contracts.ts';
import type { ProjectRecord, StoredArtifact } from '../domain/models.ts';

export function contentTypeFor(relativePath: string): string {
  const ext = path.extname(relativePath).toLowerCase();
  switch (ext) {
    case '.json':
      return 'application/json';
    case '.cs':
    case '.ts':
    case '.tsx':
    case '.sql':
      return 'text/plain; charset=utf-8';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

export function buildJobArtifacts(
  project: ProjectRecord,
  profile: ArchitectureProfile,
  fixtures: FixtureFile | null,
  fixedIds = false
): StoredArtifact[] {
  const bundle = emitCodeBundle(project.manifest, project.settings, profile, fixtures);

  const items: Array<{ idSeed: string; kind: string; relativePath: string; text: string }> = [
    { idSeed: '22222222-2222-2222-2222-222222222221', kind: 'manifest', relativePath: 'manifest.json', text: project.manifestContent },
    { idSeed: '22222222-2222-2222-2222-222222222222', kind: 'typescript-models', relativePath: `frontend/src/generated/${project.id}.generated.ts`, text: bundle.artifacts.typescriptModels },
    { idSeed: '22222222-2222-2222-2222-222222222223', kind: 'business-ir', relativePath: 'reports/business-ir.json', text: JSON.stringify(bundle.ir, null, 2) },
    { idSeed: '22222222-2222-2222-2222-222222222224', kind: 'generation-plan', relativePath: 'reports/generation-plan.json', text: bundle.artifacts.generationPlanJson },
    { idSeed: '22222222-2222-2222-2222-222222222225', kind: 'conformance-report', relativePath: 'reports/conformance-report.json', text: bundle.artifacts.conformanceReportJson },
    { idSeed: '22222222-2222-2222-2222-222222222226', kind: 'database-ddl', relativePath: `database/${project.id}.schema.sql`, text: bundle.artifacts.sqlDdl },
    { idSeed: '22222222-2222-2222-2222-222222222227', kind: 'seed-fixtures', relativePath: `database/${project.id}.seed.sql`, text: bundle.artifacts.seedSql },
    { idSeed: '22222222-2222-2222-2222-222222222228', kind: 'csharp-models', relativePath: `backend/src/App.Domain/${project.id}.g.cs`, text: bundle.artifacts.csharpModels },
    { idSeed: '22222222-2222-2222-2222-222222222229', kind: 'ef-dbcontext', relativePath: `backend/src/App.Infrastructure/${project.id}DbContext.g.cs`, text: bundle.artifacts.csharpDbContext },
    { idSeed: '22222222-2222-2222-2222-22222222222a', kind: 'csharp-endpoints', relativePath: `backend/src/App.Web/${project.id}Endpoints.g.cs`, text: bundle.artifacts.csharpEndpoints },
    { idSeed: '22222222-2222-2222-2222-22222222222e', kind: 'csharp-scaffolding', relativePath: `backend/${project.id}.slnx`, text: bundle.artifacts.csharpScaffolding },
    { idSeed: '22222222-2222-2222-2222-22222222222f', kind: 'csharp-extensions', relativePath: `backend/src/App.Application/${project.id}CustomExtensions.cs`, text: bundle.artifacts.csharpCustomExtensions },
    { idSeed: '22222222-2222-2222-2222-22222222222b', kind: 'openapi-spec', relativePath: 'contracts/openapi.json', text: bundle.artifacts.openApiJson },
    { idSeed: '22222222-2222-2222-2222-222222222230', kind: 'typescript-client', relativePath: `frontend/src/generated/${project.id}.client.ts`, text: bundle.artifacts.typescriptClient },
    { idSeed: '22222222-2222-2222-2222-22222222222c', kind: 'refine-resources', relativePath: `frontend/src/generated/${project.id}.resources.ts`, text: bundle.artifacts.refineResources },
    { idSeed: '22222222-2222-2222-2222-222222222231', kind: 'react-pages', relativePath: `frontend/src/generated/${project.id}.pages.tsx`, text: bundle.artifacts.reactPages },
    { idSeed: '22222222-2222-2222-2222-22222222222d', kind: 'nunit-tests', relativePath: `backend/tests/${project.id}AcceptanceTests.g.cs`, text: bundle.artifacts.nunitTests },
    { idSeed: '22222222-2222-2222-2222-222222222232', kind: 'playwright-tests', relativePath: `frontend/tests/${project.id}.e2e.spec.ts`, text: bundle.artifacts.playwrightTests },
    { idSeed: '22222222-2222-2222-2222-222222222233', kind: 'integration-tests', relativePath: `backend/tests/${project.id}IntegrationTests.g.cs`, text: bundle.artifacts.integrationTests },
    { idSeed: '22222222-2222-2222-2222-222222222234', kind: 'elsa-definitions', relativePath: `backend/workflows/${project.id}.elsa.json`, text: bundle.artifacts.elsaDefinitionsJson },
    { idSeed: '22222222-2222-2222-2222-222222222235', kind: 'elsa-activities', relativePath: `backend/src/App.Application/Workflows/ElsaActivities.g.cs`, text: bundle.artifacts.elsaActivitiesCs },
  ];

  return items.map((item) => {
    const buf = Buffer.from(item.text, 'utf8');
    return {
      id: fixedIds ? item.idSeed : crypto.randomUUID(),
      kind: item.kind,
      relativePath: item.relativePath,
      sha256: sha256Hex(buf),
      sizeBytes: buf.length,
      content: buf,
      contentType: contentTypeFor(item.relativePath),
    };
  });
}
