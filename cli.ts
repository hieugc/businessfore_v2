#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  analyzeExecutionGraph,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  detectToolchainCapabilities,
  diffManifests,
  emitCodeBundle,
  runTestSuite,
  TestProfileRunner,
  validateManifest,
} from './compiler.ts';
import type { ArchitectureProfile, BusinessManifest, FixtureFile, ProjectSettings, TestProfile } from './compiler.ts';
import { DEFAULT_WORKSPACE_ID, type Role } from './backend/control-api/domain/models.ts';
import { SqliteWorkspaceStore } from './backend/control-api/infrastructure/sqlite-store.ts';
import {
  handleMcpJsonRpc,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOLS,
} from './backend/mcp/mcp-service.ts';
import { createProjectManifest, importProjectSource } from './backend/cli/project-commands.ts';
import os from 'node:os';
import {
  applyChangeSet,
  buildGeneratedProject,
  CliGenerationConflictError,
  diffProjectAgainstDir,
  generateProjectToDir,
  type ChangeSetArtifact,
} from './backend/cli/generation-commands.ts';
import { composeDemo, verifyDemoAsync, type DemoDbMode } from './backend/cli/demo-commands.ts';

const root = import.meta.dirname || process.cwd();
const projectsDir = path.join(root, 'business', 'projects');
const fixturesDir = path.join(root, 'business', 'fixtures');
const profilesDir = path.join(root, 'business', 'architecture', 'profiles');

const DEFAULT_SETTINGS: ProjectSettings = {
  databaseProvider: 'PostgreSQL',
  buildConfiguration: 'Release',
  generateBackend: true,
  generateFrontend: true,
};

function loadProfile(): ArchitectureProfile {
  const files = fs.existsSync(profilesDir) ? fs.readdirSync(profilesDir).filter((f) => f.endsWith('.json')).sort() : [];
  if (files.length > 0) {
    return JSON.parse(fs.readFileSync(path.join(profilesDir, files[0]), 'utf8')) as ArchitectureProfile;
  }
  return {
    schemaVersion: '1.0',
    id: 'modular-monolith-clean-ddd-vslice',
    version: '1.0.0',
    deploymentTopology: 'ModularMonolith',
    applicationArchitecture: 'CleanArchitecture',
    domainModel: 'DDDTactical',
    codeOrganization: 'VerticalSlice',
    apiPresentation: 'MinimalApi',
    frontendPresentation: 'ReactSPA',
    persistenceProvider: 'EFCorePostgreSQL',
    integrationStyles: ['REST'],
    enabledCapabilities: ['backend', 'database', 'frontend', 'models', 'tests'],
  };
}

function loadManifest(slug: string): BusinessManifest {
  const filePath = path.join(projectsDir, `${slug}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Project manifest not found: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as BusinessManifest;
}

function loadFixture(slug: string): FixtureFile | null {
  const filePath = path.join(fixturesDir, `${slug}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as FixtureFile;
}

async function runMcpStdioServer() {
  const envDbPath = process.env.BUSINESSFORGE_DB_PATH?.trim();
  const dbPath =
    envDbPath === ':memory:'
      ? ':memory:'
      : envDbPath && envDbPath !== '/' && path.basename(envDbPath) !== ''
      ? envDbPath
      : process.env.BUSINESSFORGE_TEST_MODE === '1'
      ? ':memory:'
      : path.join(root, '.businessforge', 'studio.db');
  const roleFlagIdx = process.argv.indexOf('--role');
  const rawRole =
    (roleFlagIdx >= 0 ? process.argv[roleFlagIdx + 1] : undefined) ||
    process.env.BUSINESSFORGE_MCP_ROLE ||
    'Editor';
  const role: Role = rawRole === 'Viewer' ? 'Viewer' : 'Editor';

  const store = new SqliteWorkspaceStore(dbPath);
  await store.seedBootstrapData(root);

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    let payload: unknown;
    try {
      payload = JSON.parse(line);
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON.' } })}\n`
      );
      continue;
    }
    const response = handleMcpJsonRpc(payload, {
      store,
      workspaceId: DEFAULT_WORKSPACE_ID,
      userName: 'mcp-stdio',
      role,
    });
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  }
}

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function positionalArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--apply' || token === '--stdio' || token === '--verify' || token === '--help' || token === '-h') continue;
    if (token.startsWith('--')) {
      i += 1;
      continue;
    }
    out.push(token);
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const [command, arg1, arg2] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(
      [
        'BusinessForge CLI (Node/TypeScript Compiler & MCP Adapter)',
        'Usage: tsx cli.ts <command> [args]',
        'Commands:',
        '  list                          List available project manifests',
        '  projects list                 List available project manifests',
        '  projects create <slug>        Create a new canonical BusinessManifest (--name, --description, --projects-dir)',
        '  projects import <source>      Analyze C#/TS/OpenAPI/manifest source (--slug, --name, --apply, --projects-dir)',
        '  validate <slug>               Validate schema and semantic references',
        '  ir <slug>                     Compile manifest to Business IR',
        '  plan <slug>                   Compile deterministic GenerationPlan DAG',
        '  conformance <slug>            Evaluate architecture & OSS license conformance',
        '  graph <slug>                  Analyze feature execution graph & cycles',
        '  codegen <slug> [outDir]       Emit flat generated artifacts',
        '  generate <slug> --out <dir>   Generate full standalone app with ownership inventory',
        '  diff <from> <to>              Schema diff two slugs, OR --out <dir> [--changeset <f>]',
        '  apply --changeset <f>         Apply verified changeset atomically with conflict check',
        '  build <slug> --out <dir>      Generate and run space-safe frontend build & conformance',
        '  demo <slug> [--out <dir>]     Compose isolated Aspire/Docker demo (--db-mode preserve|reset, --verify)',
        '  test [slug] [--profile P]     Run acceptance or profile gate suite (unit|integration|e2e|regression|release)',
        '  mcp [--stdio]                 Print MCP tool manifest JSON or start stdio JSON-RPC 2.0 server',
      ].join('\n')
    );
    return;
  }

  const profile = loadProfile();

  switch (command) {
    case 'projects': {
      const sub = arg1;
      const subArgs = argv.slice(2);
      const pos = positionalArgs(subArgs);
      const targetProjectsDir = path.resolve(readFlag(subArgs, '--projects-dir') || projectsDir);

      if (sub === 'list') {
        const slugs = fs.existsSync(targetProjectsDir)
          ? fs
              .readdirSync(targetProjectsDir)
              .filter((f) => f.endsWith('.json'))
              .map((f) => path.basename(f, '.json'))
              .sort()
          : [];
        console.log(JSON.stringify({ projects: slugs }, null, 2));
        return;
      }

      if (sub === 'create') {
        const slug = pos[0];
        if (!slug) throw new Error('Usage: projects create <slug> [--name <name>] [--description <desc>] [--projects-dir <dir>]');
        const created = createProjectManifest({
          slug,
          name: readFlag(subArgs, '--name'),
          description: readFlag(subArgs, '--description'),
          projectsDir: targetProjectsDir,
        });
        console.log(JSON.stringify(created, null, 2));
        return;
      }

      if (sub === 'import') {
        const sourcePath = pos[0];
        if (!sourcePath) throw new Error('Usage: projects import <sourcePath> [--slug <slug>] [--name <name>] [--apply] [--projects-dir <dir>]');
        const plan = importProjectSource({
          sourcePath,
          slug: readFlag(subArgs, '--slug'),
          name: readFlag(subArgs, '--name'),
          apply: hasFlag(subArgs, '--apply'),
          projectsDir: targetProjectsDir,
        });
        console.log(JSON.stringify(plan, null, 2));
        return;
      }

      throw new Error(`Unknown projects subcommand '${sub ?? ''}'. Use list, create, or import.`);
    }
    case 'create': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const slug = pos[0];
      if (!slug) throw new Error('Usage: create <slug> [--name <name>] [--description <desc>] [--projects-dir <dir>]');
      const created = createProjectManifest({
        slug,
        name: readFlag(subArgs, '--name'),
        description: readFlag(subArgs, '--description'),
        projectsDir: path.resolve(readFlag(subArgs, '--projects-dir') || projectsDir),
      });
      console.log(JSON.stringify(created, null, 2));
      return;
    }
    case 'import': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const sourcePath = pos[0];
      if (!sourcePath) throw new Error('Usage: import <sourcePath> [--slug <slug>] [--name <name>] [--apply] [--projects-dir <dir>]');
      const plan = importProjectSource({
        sourcePath,
        slug: readFlag(subArgs, '--slug'),
        name: readFlag(subArgs, '--name'),
        apply: hasFlag(subArgs, '--apply'),
        projectsDir: path.resolve(readFlag(subArgs, '--projects-dir') || projectsDir),
      });
      console.log(JSON.stringify(plan, null, 2));
      return;
    }
    case 'list': {
      const slugs = fs
        .readdirSync(projectsDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => path.basename(f, '.json'))
        .sort();
      console.log(JSON.stringify({ projects: slugs }, null, 2));
      return;
    }
    case 'validate': {
      if (!arg1) throw new Error('Usage: validate <slug>');
      const res = validateManifest(loadManifest(arg1));
      console.log(JSON.stringify(res, null, 2));
      if (!res.valid) process.exitCode = 1;
      return;
    }
    case 'ir': {
      if (!arg1) throw new Error('Usage: ir <slug>');
      console.log(JSON.stringify(compileBusinessIr(loadManifest(arg1)), null, 2));
      return;
    }
    case 'plan': {
      if (!arg1) throw new Error('Usage: plan <slug>');
      const ir = compileBusinessIr(loadManifest(arg1));
      console.log(JSON.stringify(compileGenerationPlan(ir, profile, DEFAULT_SETTINGS), null, 2));
      return;
    }
    case 'conformance': {
      if (!arg1) throw new Error('Usage: conformance <slug>');
      const res = checkConformance(loadManifest(arg1), profile, DEFAULT_SETTINGS);
      console.log(JSON.stringify(res, null, 2));
      if (!res.architectureCompliant) process.exitCode = 1;
      return;
    }
    case 'graph': {
      if (!arg1) throw new Error('Usage: graph <slug>');
      const res = analyzeExecutionGraph(loadManifest(arg1));
      console.log(JSON.stringify(res, null, 2));
      if (res.cycleCount > 0) process.exitCode = 1;
      return;
    }
    case 'codegen': {
      if (!arg1) throw new Error('Usage: codegen <slug> [outDir]');
      const bundle = emitCodeBundle(loadManifest(arg1), DEFAULT_SETTINGS, profile, loadFixture(arg1));
      if (arg2) {
        const out = path.resolve(arg2);
        fs.mkdirSync(out, { recursive: true });
        for (const [key, content] of Object.entries(bundle.artifacts)) {
          fs.writeFileSync(path.join(out, `${arg1}.${key}.txt`), content, 'utf8');
        }
        console.log(JSON.stringify({ project: arg1, outputDir: out, fileCount: Object.keys(bundle.artifacts).length }, null, 2));
      } else {
        console.log(
          JSON.stringify(
            {
              project: arg1,
              irDigest: bundle.ir.irDigest,
              planDigest: bundle.plan.planDigest,
              artifactKeys: Object.keys(bundle.artifacts),
            },
            null,
            2
          )
        );
      }
      return;
    }
    case 'generate': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const slug = pos[0];
      const targetOut = readFlag(subArgs, '--out') || pos[1];
      if (!slug || !targetOut) throw new Error('Usage: generate <slug> --out <dir> [--projects-dir <dir>]');
      const customProjDir = readFlag(subArgs, '--projects-dir');
      const manifest = customProjDir
        ? (JSON.parse(fs.readFileSync(path.join(path.resolve(customProjDir), `${slug}.json`), 'utf8')) as BusinessManifest)
        : loadManifest(slug);
      const res = await generateProjectToDir({
        manifest,
        profile,
        settings: DEFAULT_SETTINGS,
        fixtures: loadFixture(slug),
        outDir: path.resolve(targetOut),
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    case 'diff': {
      const subArgs = argv.slice(1);
      const outDir = readFlag(subArgs, '--out') || readFlag(subArgs, '--target');
      if (outDir) {
        const pos = positionalArgs(subArgs);
        const slug = pos[0];
        if (!slug) throw new Error('Usage: diff <slug> --out <dir> [--changeset <file>] [--projects-dir <dir>]');
        const customProjDir = readFlag(subArgs, '--projects-dir');
        const manifest = customProjDir
          ? (JSON.parse(fs.readFileSync(path.join(path.resolve(customProjDir), `${slug}.json`), 'utf8')) as BusinessManifest)
          : loadManifest(slug);
        const cs = await diffProjectAgainstDir({
          manifest,
          profile,
          settings: DEFAULT_SETTINGS,
          fixtures: loadFixture(slug),
          outDir: path.resolve(outDir),
          changeSetOutPath: readFlag(subArgs, '--changeset'),
        });
        console.log(
          JSON.stringify(
            {
              changeSetId: cs.changeSetId,
              project: cs.project,
              targetDir: cs.targetDir,
              manifestSha256: cs.manifestSha256,
              baseInventoryDigest: cs.baseInventoryDigest,
              counts: cs.counts,
              entries: cs.entries.map(({ relativePath, action, ownership }) => ({ relativePath, action, ownership })),
            },
            null,
            2
          )
        );
        return;
      }
      if (!arg1 || !arg2) throw new Error('Usage: diff <fromSlug> <toSlug>');
      console.log(JSON.stringify(diffManifests(loadManifest(arg1), loadManifest(arg2)), null, 2));
      return;
    }
    case 'apply': {
      const subArgs = argv.slice(1);
      const csPath = readFlag(subArgs, '--changeset') || positionalArgs(subArgs)[0];
      if (!csPath) throw new Error('Usage: apply --changeset <file> [--out <dir>] [--projects-dir <dir>]');
      const cs = JSON.parse(fs.readFileSync(path.resolve(csPath), 'utf8')) as ChangeSetArtifact;
      const customProjDir = readFlag(subArgs, '--projects-dir');
      const currentManifest = customProjDir
        ? (JSON.parse(fs.readFileSync(path.join(path.resolve(customProjDir), `${cs.project}.json`), 'utf8')) as BusinessManifest)
        : fs.existsSync(path.join(projectsDir, `${cs.project}.json`))
        ? loadManifest(cs.project)
        : undefined;
      try {
        const res = await applyChangeSet({
          changeSet: cs,
          currentManifest,
          outDir: readFlag(subArgs, '--out'),
        });
        console.log(JSON.stringify(res, null, 2));
      } catch (err) {
        if (err instanceof CliGenerationConflictError) {
          console.error(JSON.stringify({ code: err.code, conflicts: err.conflicts, message: err.message }, null, 2));
          process.exitCode = 1;
          return;
        }
        throw err;
      }
      return;
    }
    case 'build': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const slug = pos[0];
      const outDir = readFlag(subArgs, '--out') || pos[1];
      if (!slug || !outDir) throw new Error('Usage: build <slug> --out <dir>');
      const res = await buildGeneratedProject({
        manifest: loadManifest(slug),
        profile,
        settings: DEFAULT_SETTINGS,
        fixtures: loadFixture(slug),
        outDir: path.resolve(outDir),
        workspaceRoot: root,
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
      return;
    }
    case 'demo': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const slug = pos[0];
      if (!slug) throw new Error('Usage: demo <slug> [--out <dir>] [--db-mode preserve|reset] [--verify] [--projects-dir <dir>]');
      const customProjDir = readFlag(subArgs, '--projects-dir');
      const manifest = customProjDir
        ? (JSON.parse(fs.readFileSync(path.join(path.resolve(customProjDir), `${slug}.json`), 'utf8')) as BusinessManifest)
        : loadManifest(slug);
      const outDir = path.resolve(
        readFlag(subArgs, '--out') || pos[1] || path.join(os.tmpdir(), 'businessforge-demos', slug)
      );
      const rawDbMode = readFlag(subArgs, '--db-mode');
      const dbMode: DemoDbMode = rawDbMode === 'reset' ? 'reset' : 'preserve';
      const fixtures = loadFixture(slug);

      if (hasFlag(subArgs, '--verify')) {
        const receipt = await verifyDemoAsync({
          manifest,
          profile,
          settings: DEFAULT_SETTINGS,
          fixtures,
          outDir,
          workspaceRoot: root,
          dbMode,
        });
        console.log(JSON.stringify(receipt, null, 2));
        if (receipt.gateStatus !== 'Passed') process.exitCode = 1;
        return;
      }

      const composed = await composeDemo({
        manifest,
        profile,
        settings: DEFAULT_SETTINGS,
        fixtures,
        outDir,
        dbMode,
      });
      console.log(JSON.stringify(composed, null, 2));
      return;
    }
    case 'test': {
      const subArgs = argv.slice(1);
      const pos = positionalArgs(subArgs);
      const targetSlug = pos[0];
      const requestedProfile = readFlag(subArgs, '--profile') as TestProfile | undefined;
      const slugs = targetSlug
        ? [targetSlug]
        : fs
            .readdirSync(projectsDir)
            .filter((f) => f.endsWith('.json'))
            .map((f) => path.basename(f, '.json'))
            .sort();
      if (requestedProfile) {
        const capabilities = detectToolchainCapabilities(root);
        const reports = await Promise.all(
          slugs.map((slug) => {
            const manifest = loadManifest(slug);
            const plan = TestProfileRunner.resolve(requestedProfile, capabilities, {
              manifest,
              architectureProfile: profile,
              settings: DEFAULT_SETTINGS,
              cwd: root,
            });
            return TestProfileRunner.runAsync(plan);
          })
        );
        console.log(JSON.stringify({ profile: requestedProfile, capabilities, reports }, null, 2));
        if (reports.some((r) => r.decision !== 'Pass')) process.exitCode = 1;
        return;
      }
      const results = slugs.map((slug) => runTestSuite(loadManifest(slug)));
      console.log(JSON.stringify({ results }, null, 2));
      if (results.some((r) => !r.allPassed)) process.exitCode = 1;
      return;
    }
    case 'mcp': {
      if (process.argv.includes('--stdio')) {
        await runMcpStdioServer();
        return;
      }
      console.log(
        JSON.stringify(
          {
            server: MCP_SERVER_INFO.name,
            version: MCP_SERVER_INFO.version,
            protocolVersion: MCP_PROTOCOL_VERSION,
            stdioCommand: 'npm run mcp',
            httpEndpoint: '/api/mcp',
            tools: MCP_TOOLS,
          },
          null,
          2
        )
      );
      return;
    }
    default:
      throw new Error(`Unknown command '${command}'. Run with --help.`);
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
