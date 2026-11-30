#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeExecutionGraph,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  diffManifests,
  emitCodeBundle,
  runTestSuite,
  validateManifest,
} from './compiler.ts';
import type { ArchitectureProfile, BusinessManifest, FixtureFile, ProjectSettings } from './compiler.ts';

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

function main() {
  const [, , command, arg1, arg2] = process.argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(
      [
        'BusinessForge CLI (Node/TypeScript Compiler & MCP Adapter)',
        'Usage: tsx cli.ts <command> [args]',
        'Commands:',
        '  list                          List available project manifests',
        '  validate <slug>               Validate schema and semantic references',
        '  ir <slug>                     Compile manifest to Business IR',
        '  plan <slug>                   Compile deterministic GenerationPlan DAG',
        '  conformance <slug>            Evaluate architecture & OSS license conformance',
        '  graph <slug>                  Analyze feature execution graph & cycles',
        '  codegen <slug> [outDir]       Emit generated SQL, C#, OpenAPI, TypeScript, Refine, Tests',
        '  diff <fromSlug> <toSlug>      Diff two project manifests & check SQL migration safety',
        '  test [slug]                   Run rule/workflow acceptance suite (all projects if omitted)',
        '  mcp                           Print MCP tool manifest JSON',
      ].join('\n')
    );
    return;
  }

  const profile = loadProfile();

  switch (command) {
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
    case 'diff': {
      if (!arg1 || !arg2) throw new Error('Usage: diff <fromSlug> <toSlug>');
      console.log(JSON.stringify(diffManifests(loadManifest(arg1), loadManifest(arg2)), null, 2));
      return;
    }
    case 'test': {
      const slugs = arg1
        ? [arg1]
        : fs
            .readdirSync(projectsDir)
            .filter((f) => f.endsWith('.json'))
            .map((f) => path.basename(f, '.json'))
            .sort();
      const results = slugs.map((slug) => runTestSuite(loadManifest(slug)));
      console.log(JSON.stringify({ results }, null, 2));
      if (results.some((r) => !r.allPassed)) process.exitCode = 1;
      return;
    }
    case 'mcp': {
      console.log(
        JSON.stringify(
          {
            server: 'businessforge-local-mcp',
            version: '1.0.0',
            tools: [
              { name: 'businessforge.validate_manifest', description: 'Validate BusinessManifest schema and cross-references' },
              { name: 'businessforge.compile_ir', description: 'Compile manifest to deterministic Business IR' },
              { name: 'businessforge.diff_revisions', description: 'Compute typed revision diff and SQL migration safety report' },
              { name: 'businessforge.emit_codegen', description: 'Generate SQL, C# CleanArchitecture, OpenAPI, TypeScript, Refine, and Tests' },
              { name: 'businessforge.run_acceptance_tests', description: 'Simulate validation rules and workflow transitions' },
              { name: 'businessforge.publish_main_ff', description: 'Verify fast-forward push readiness and quality gates' },
            ],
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

main();
