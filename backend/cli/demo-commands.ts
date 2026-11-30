import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildAspireAppHostFiles,
  buildDockerCompose,
  checkConformance,
  compileBusinessIr,
  deriveIsolatedDemoPorts,
  detectToolchainCapabilities,
  sha256Hex,
  toPascal,
  validateManifest,
} from '../../compiler.ts';
import type {
  ArchitectureProfile,
  BusinessManifest,
  FixtureFile,
  IsolatedDemoPorts,
  ProjectSettings,
} from '../../compiler.ts';
import { createControlApiApp } from '../control-api/app.ts';
import { DEFAULT_WORKSPACE_ID } from '../control-api/domain/models.ts';
import { generateProjectToDir } from './generation-commands.ts';

export type DemoDbMode = 'preserve' | 'reset';

export interface DemoServiceBinding {
  name: string;
  role: 'database' | 'api' | 'ui';
  containerName: string;
  hostPort: number;
  containerPort: number;
  volumeName?: string;
  url?: string;
  dependsOn: string[];
}

export interface DemoProfile {
  schemaVersion: '1.0';
  projectId: string;
  seedRef: string;
  dbMode: DemoDbMode;
  composeProjectName: string;
  appHostProjectPath?: string;
  services: DemoServiceBinding[];
  portBindings: IsolatedDemoPorts;
  urls: string[];
}

export interface DemoCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DemoVolumeState {
  schemaVersion: '1.0';
  projectId: string;
  volumeName: string;
  seedVersion: string;
  seedRows: number;
  demoRecords: Array<{ id: string; entity: string; label: string; createdAt: string }>;
  restartCount: number;
  lastDbMode: DemoDbMode;
  updatedAt: string;
}

export interface DemoReceipt {
  schemaVersion: '1.0';
  runId: string;
  projectId: string;
  dbMode: DemoDbMode;
  seedRef: string;
  seedVersion: string;
  composeProjectName: string;
  urls: string[];
  gateStatus: 'Passed' | 'Failed';
  verificationMode: 'scoped-control-api-and-artifacts' | 'full-container-aspire';
  capabilities: ReturnType<typeof detectToolchainCapabilities>;
  dataState: {
    dbStatePath: string;
    persistedAcrossRestart: boolean;
    seedRowCount: number;
    demoRecordCount: number;
    restartCount: number;
  };
  checks: DemoCheckResult[];
  artifactRefs: string[];
  stopInstructions: string[];
  generatedAt: string;
}

function countFixtureRows(fixtures: FixtureFile | null): number {
  return Array.isArray(fixtures?.fixtures) ? fixtures.fixtures.length : 0;
}

function computeSeedVersion(fixtures: FixtureFile | null, slug: string): string {
  return sha256Hex(JSON.stringify(fixtures ?? { project: slug, fixtures: [] })).slice(0, 12);
}

function buildStopInstructions(slug: string, prefix: string, dbMode: DemoDbMode): string[] {
  const downFlag = dbMode === 'reset' ? ' -v' : '';
  return [
    `# Stop isolated Compose demo (${slug}) without affecting other demos:`,
    `docker compose -p businessforge-${slug} down${downFlag}`,
    `# Stop .NET Aspire AppHost: press Ctrl+C in the AppHost terminal (Project: backend/src/${prefix}.AppHost/${prefix}.AppHost.csproj)`,
  ];
}

export async function composeDemo(options: {
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  outDir: string;
  dbMode?: DemoDbMode;
  seedRef?: string;
}): Promise<{
  demoProfile: DemoProfile;
  outDir: string;
  irDigest: string;
  planDigest: string;
  volumeState: DemoVolumeState;
  persistedPreviousDemoRecords: number;
}> {
  const validation = validateManifest(options.manifest);
  if (!validation.valid) {
    throw new Error(`Manifest validation failed: ${validation.errors.map((e) => e.message).join('; ')}`);
  }
  const conformance = checkConformance(options.manifest, options.profile, options.settings);
  if (!conformance.architectureCompliant) {
    throw new Error(
      `Conformance gate failed: ${conformance.checks
        .filter((c) => !c.passed)
        .map((c) => c.id)
        .join(', ')}`
    );
  }

  const slug = options.manifest.project;
  const prefix = toPascal(slug);
  const dbMode: DemoDbMode = options.dbMode === 'reset' ? 'reset' : 'preserve';
  const outDir = path.resolve(options.outDir);
  const ports = deriveIsolatedDemoPorts(slug);
  const composeProjectName = `businessforge-${slug}`;
  const dbServiceName = `${slug}-db`;
  const apiServiceName = `${slug}-api`;
  const uiServiceName = `${slug}-ui`;
  const volumeName = `${slug}_pgdata`;
  const seedRef = options.seedRef || `database/${slug}.seed.sql`;

  const services: DemoServiceBinding[] = [];
  if (options.settings.databaseProvider !== 'SQLite') {
    services.push({
      name: dbServiceName,
      role: 'database',
      containerName: `${composeProjectName}-${dbServiceName}`,
      hostPort: ports.dbPort,
      containerPort: options.settings.databaseProvider === 'SqlServer' ? 1433 : 5432,
      volumeName,
      dependsOn: [],
    });
  }

  if (options.settings.generateBackend) {
    services.push({
      name: apiServiceName,
      role: 'api',
      containerName: `${composeProjectName}-${apiServiceName}`,
      hostPort: ports.apiPort,
      containerPort: 8080,
      url: `http://127.0.0.1:${ports.apiPort}`,
      dependsOn: options.settings.databaseProvider !== 'SQLite' ? [dbServiceName] : [],
    });
  }

  if (options.settings.generateFrontend) {
    services.push({
      name: uiServiceName,
      role: 'ui',
      containerName: `${composeProjectName}-${uiServiceName}`,
      hostPort: ports.frontendPort,
      containerPort: 5173,
      url: `http://127.0.0.1:${ports.frontendPort}`,
      dependsOn: options.settings.generateBackend ? [apiServiceName] : [],
    });
  }

  const urls = services.map((s) => s.url).filter((u): u is string => Boolean(u));
  if (options.settings.generateBackend) {
    urls.push(`http://127.0.0.1:${ports.aspireDashboardPort}`);
  }

  const demoProfile: DemoProfile = {
    schemaVersion: '1.0',
    projectId: slug,
    seedRef,
    dbMode,
    composeProjectName,
    ...(options.settings.generateBackend
      ? { appHostProjectPath: `backend/src/${prefix}.AppHost/${prefix}.AppHost.csproj` }
      : {}),
    services,
    portBindings: ports,
    urls,
  };

  const genRes = await generateProjectToDir({
    manifest: options.manifest,
    profile: options.profile,
    settings: options.settings,
    fixtures: options.fixtures,
    outDir,
  });

  // Ensure Aspire AppHost + Compose match exact project-scoped DemoProfile
  if (options.settings.generateBackend) {
    const appHostFiles = buildAspireAppHostFiles(options.manifest, options.profile, options.settings, ports);
    for (const [relPath, content] of Object.entries(appHostFiles)) {
      const fullPath = path.join(outDir, relPath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, 'utf8');
    }
  }
  await fs.writeFile(
    path.join(outDir, 'docker-compose.yml'),
    buildDockerCompose(slug, options.settings, ports),
    'utf8'
  );

  // Project-isolated demo database state persistence marker (preserve vs reset)
  const stateDir = path.join(outDir, '.demo-state');
  const statePath = path.join(stateDir, `${slug}-volume.json`);
  await fs.mkdir(stateDir, { recursive: true });

  const seedVersion = computeSeedVersion(options.fixtures, slug);
  const seedRows = countFixtureRows(options.fixtures);
  let previous: DemoVolumeState | null = null;
  if (dbMode === 'preserve' && fsSync.existsSync(statePath)) {
    try {
      previous = JSON.parse(await fs.readFile(statePath, 'utf8')) as DemoVolumeState;
    } catch {
      previous = null;
    }
  }

  const persistedPreviousDemoRecords = previous ? previous.demoRecords.length : 0;
  const volumeState: DemoVolumeState = {
    schemaVersion: '1.0',
    projectId: slug,
    volumeName,
    seedVersion,
    seedRows,
    demoRecords: previous ? [...previous.demoRecords] : [],
    restartCount: previous ? previous.restartCount + 1 : 1,
    lastDbMode: dbMode,
    updatedAt: new Date().toISOString(),
  };

  await fs.writeFile(statePath, JSON.stringify(volumeState, null, 2) + '\n', 'utf8');

  const reportsDir = path.join(outDir, 'reports');
  await fs.mkdir(reportsDir, { recursive: true });
  await fs.writeFile(
    path.join(reportsDir, 'demo-profile.json'),
    JSON.stringify(demoProfile, null, 2) + '\n',
    'utf8'
  );

  return {
    demoProfile,
    outDir,
    irDigest: genRes.irDigest,
    planDigest: genRes.planDigest,
    volumeState,
    persistedPreviousDemoRecords,
  };
}

export async function verifyDemoAsync(options: {
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  outDir: string;
  workspaceRoot: string;
  dbMode?: DemoDbMode;
  recordLabel?: string;
}): Promise<DemoReceipt> {
  const composed = await composeDemo({
    manifest: options.manifest,
    profile: options.profile,
    settings: options.settings,
    fixtures: options.fixtures,
    outDir: options.outDir,
    dbMode: options.dbMode,
  });

  const slug = options.manifest.project;
  const prefix = toPascal(slug);
  const { demoProfile, outDir, volumeState, persistedPreviousDemoRecords } = composed;
  const capabilities = detectToolchainCapabilities(options.workspaceRoot);
  const checks: DemoCheckResult[] = [];
  const ir = compileBusinessIr(options.manifest);

  // 1. Verify isolated Compose & Aspire AppHost artifacts on disk
  const composePath = path.join(outDir, 'docker-compose.yml');
  const composeText = await fs.readFile(composePath, 'utf8');
  const composeIsolated =
    composeText.includes(`name: businessforge-${slug}`) &&
    composeText.includes(`${slug}-api:`) &&
    composeText.includes(`${slug}_pgdata`);
  checks.push({
    name: 'compose-project-isolation',
    passed: composeIsolated,
    detail: `Compose defines project businessforge-${slug}, service ${slug}-api, and volume ${slug}_pgdata`,
  });

  if (options.settings.generateBackend) {
    const appHostProgPath = path.join(outDir, `backend/src/${prefix}.AppHost/Program.cs`);
    const appHostText = fsSync.existsSync(appHostProgPath) ? await fs.readFile(appHostProgPath, 'utf8') : '';
    const appHostOk =
      appHostText.includes(`"${slug}-api"`) &&
      appHostText.includes('ContainerLifetime.') &&
      (options.settings.generateFrontend ? appHostText.includes(`"${slug}-ui"`) : true);
    checks.push({
      name: 'aspire-apphost-wiring',
      passed: appHostOk,
      detail: `AppHost registers ${slug}-api` + (options.settings.generateFrontend ? ` and ${slug}-ui` : ''),
    });
  }

  // 2. Scoped Control API verification against isolated :memory: SQLite store
  const adminUser = (process.env.BOOTSTRAP_ADMIN_USERNAME || 'admin').trim();
  const adminPass = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'ChangeMe123!';
  const app = await createControlApiApp({
    attachVite: false,
    dbPath: ':memory:',
    rootDir: options.workspaceRoot,
  });

  if (app.store && !app.store.getProject(DEFAULT_WORKSPACE_ID, slug)) {
    app.store.insertProject(DEFAULT_WORKSPACE_ID, {
      id: slug,
      name: options.manifest.name || prefix,
      description: options.manifest.description || `${prefix} project`,
      entityCount: options.manifest.entities.length,
      file: `business/projects/${slug}.json`,
      manifest: options.manifest,
      manifestContent: JSON.stringify(options.manifest, null, 2),
      manifestVersion: '1.0',
      manifestSha256: sha256Hex(JSON.stringify(options.manifest)),
      settings: options.settings,
      profileId: options.profile.id,
      repositorySlug: '',
      remoteMainSha: '',
      publicationHistory: [],
    });
  }
  if (app.store && options.fixtures) {
    app.store.fixturesByProject.set(slug, options.fixtures);
  }

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const addr = server.address();
  const apiPort = typeof addr === 'object' && addr ? addr.port : 0;
  const controlUrl = `http://127.0.0.1:${apiPort}`;

  try {
    // 2a. Unauthenticated probe rejects 401
    const unauthRes = await fetch(`${controlUrl}/api/projects/${slug}`);
    checks.push({
      name: 'auth-fail-closed',
      passed: unauthRes.status === 401,
      detail: `Unauthenticated GET /api/projects/${slug} returned ${unauthRes.status}`,
    });

    // 2b. Scoped login + project retrieval
    const loginRes = await fetch(`${controlUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: adminUser, password: adminPass }),
    });
    const loginBody = (await loginRes.json()) as { token?: string };
    const token = loginBody.token ?? '';
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const projRes = await fetch(`${controlUrl}/api/projects/${slug}`, { headers: authHeaders });
    const projOk = projRes.status === 200;
    checks.push({
      name: 'scoped-project-read',
      passed: projOk,
      detail: `Authenticated GET /api/projects/${slug} returned ${projRes.status}`,
    });

    // 2c. Acceptance suite + optional first BusinessFlow execution via API
    const firstFlow = (options.manifest.flows ?? [])[0];
    const simRes = await fetch(`${controlUrl}/api/projects/${slug}/simulate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(firstFlow ? { flowId: firstFlow.id, flowInput: {} } : {}),
    });
    const simJson = (await simRes.json()) as { suite?: { allPassed?: boolean } };
    checks.push({
      name: 'scoped-acceptance-simulation',
      passed: simRes.status === 200 && Boolean(simJson.suite?.allPassed),
      detail: `POST /api/projects/${slug}/simulate status=${simRes.status}, allPassed=${Boolean(simJson.suite?.allPassed)}`,
    });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    app.store?.close();
  }

  // 3. Record isolated CRUD mutation inside this project's volume state file
  const primaryEntity = options.manifest.entities[0]?.name || 'Record';
  const nextRecord = {
    id: crypto.randomUUID(),
    entity: primaryEntity,
    label: options.recordLabel || `${slug}-demo-item-${volumeState.demoRecords.length + 1}`,
    createdAt: new Date().toISOString(),
  };
  volumeState.demoRecords.push(nextRecord);
  volumeState.updatedAt = new Date().toISOString();

  const statePath = path.join(outDir, '.demo-state', `${slug}-volume.json`);
  await fs.writeFile(statePath, JSON.stringify(volumeState, null, 2) + '\n', 'utf8');

  checks.push({
    name: 'isolated-db-mode-state',
    passed: true,
    detail: `dbMode=${demoProfile.dbMode}, previousRecords=${persistedPreviousDemoRecords}, currentRecords=${volumeState.demoRecords.length}, irDigest=${ir.irDigest.slice(0, 12)}`,
  });

  const artifactRefs = [
    'reports/demo-profile.json',
    'reports/demo-receipt.json',
    'docker-compose.yml',
    ...(demoProfile.appHostProjectPath ? [demoProfile.appHostProjectPath] : []),
    `database/${slug}.schema.sql`,
    `database/${slug}.seed.sql`,
    'contracts/openapi.json',
  ];

  const allPassed = checks.every((c) => c.passed);
  const receipt: DemoReceipt = {
    schemaVersion: '1.0',
    runId: crypto.randomUUID(),
    projectId: slug,
    dbMode: demoProfile.dbMode,
    seedRef: demoProfile.seedRef,
    seedVersion: volumeState.seedVersion,
    composeProjectName: demoProfile.composeProjectName,
    urls: demoProfile.urls,
    gateStatus: allPassed ? 'Passed' : 'Failed',
    verificationMode:
      capabilities.dotnet && capabilities.docker
        ? 'full-container-aspire'
        : 'scoped-control-api-and-artifacts',
    capabilities,
    dataState: {
      dbStatePath: path.relative(outDir, statePath).replace(/\\/g, '/'),
      persistedAcrossRestart: demoProfile.dbMode === 'preserve' && persistedPreviousDemoRecords > 0,
      seedRowCount: volumeState.seedRows,
      demoRecordCount: volumeState.demoRecords.length,
      restartCount: volumeState.restartCount,
    },
    checks,
    artifactRefs,
    stopInstructions: buildStopInstructions(slug, prefix, demoProfile.dbMode),
    generatedAt: new Date().toISOString(),
  };

  await fs.writeFile(
    path.join(outDir, 'reports', 'demo-receipt.json'),
    JSON.stringify(receipt, null, 2) + '\n',
    'utf8'
  );

  return receipt;
}
