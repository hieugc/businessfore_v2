import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  assertSafeRelativeOutputPath,
  checkConformance,
  compileBusinessIr,
  compileGenerationPlan,
  createDefaultAdapterRegistry,
  detectToolchainCapabilities,
  GenerationOrchestrator,
  ProcessRunner,
  sha256Hex,
  validateManifest,
} from '../../compiler.ts';
import type { ArchitectureProfile, BusinessManifest, FixtureFile, ProjectSettings } from '../../compiler.ts';

export const INVENTORY_FILENAME = '.businessforge-inventory.json';
export const TARGET_LOCK_FILENAME = '.businessforge.lock';

export interface TargetInventory {
  schemaVersion: '1.0';
  project: string;
  irDigest: string;
  planDigest: string;
  manifestSha256: string;
  fileHashes: Record<string, string>;
  ownershipByPath: Record<string, string>;
  updatedAt: string;
}

export interface ChangeSetEntry {
  relativePath: string;
  action: 'add' | 'modify' | 'preserve-custom' | 'unchanged';
  ownership: string;
  expectedDiskSha256: string | null;
  nextSha256: string;
}

export interface ChangeSetArtifact {
  schemaVersion: '1.0';
  changeSetId: string;
  project: string;
  targetDir: string;
  manifestSha256: string;
  irDigest: string;
  planDigest: string;
  baseInventoryDigest: string | null;
  createdAt: string;
  counts: {
    added: number;
    modified: number;
    unchanged: number;
    preservedCustom: number;
  };
  entries: ChangeSetEntry[];
  stagedFiles: Record<string, string>;
}

export class CliGenerationConflictError extends Error {
  readonly code = 'APPLY_CONFLICT';
  readonly conflicts: string[];

  constructor(conflicts: string[], message: string) {
    super(message);
    this.name = 'CliGenerationConflictError';
    this.conflicts = conflicts;
  }
}

function canonicalManifestSha(manifest: BusinessManifest): string {
  return sha256Hex(JSON.stringify(manifest));
}

function readInventory(outDir: string): { raw: string; parsed: TargetInventory } | null {
  const invPath = path.join(outDir, INVENTORY_FILENAME);
  if (!fsSync.existsSync(invPath)) return null;
  const raw = fsSync.readFileSync(invPath, 'utf8');
  return { raw, parsed: JSON.parse(raw) as TargetInventory };
}

function writeInventory(
  outDir: string,
  manifest: BusinessManifest,
  irDigest: string,
  planDigest: string,
  fileHashes: Record<string, string>,
  ownershipByPath: Record<string, string>
): TargetInventory {
  const inv: TargetInventory = {
    schemaVersion: '1.0',
    project: manifest.project,
    irDigest,
    planDigest,
    manifestSha256: canonicalManifestSha(manifest),
    fileHashes,
    ownershipByPath,
    updatedAt: new Date().toISOString(),
  };
  fsSync.writeFileSync(path.join(outDir, INVENTORY_FILENAME), JSON.stringify(inv, null, 2), 'utf8');
  return inv;
}

export async function generateProjectToDir(options: {
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  outDir: string;
  stagingBaseDir?: string;
}): Promise<{
  project: string;
  outDir: string;
  irDigest: string;
  planDigest: string;
  added: string[];
  modified: string[];
  unchanged: string[];
  preservedCustom: string[];
  fileCount: number;
}> {
  const validation = validateManifest(options.manifest);
  if (!validation.valid) {
    throw new Error(`Manifest validation failed: ${validation.errors.map((e) => e.message).join('; ')}`);
  }

  const outDir = path.resolve(options.outDir);
  const stagingRoot = options.stagingBaseDir
    ? path.resolve(options.stagingBaseDir)
    : fsSync.mkdtempSync(path.join(os.tmpdir(), 'bf-cli-stage-'));

  try {
    const ir = compileBusinessIr(options.manifest);
    const plan = compileGenerationPlan(ir, options.profile, options.settings);
    const registry = createDefaultAdapterRegistry(options.profile, options.settings);
    const orchestrator = new GenerationOrchestrator(registry);

    const existingCustomHashes = new Map<string, string>();
    const prevInv = readInventory(outDir);
    if (prevInv) {
      for (const [rel, owner] of Object.entries(prevInv.parsed.ownershipByPath)) {
        if (owner === 'custom-owned') {
          const full = path.join(outDir, rel);
          if (fsSync.existsSync(full)) existingCustomHashes.set(rel, sha256Hex(fsSync.readFileSync(full, 'utf8')));
        }
      }
    }

    const result = await orchestrator.executeAsync(
      plan,
      {
        manifest: options.manifest,
        profile: options.profile,
        settings: options.settings,
        fixtures: options.fixtures,
      },
      {
        stagingBaseDir: stagingRoot,
        targetRoot: outDir,
        preserveCustomOwned: true,
      }
    );

    const fileHashes: Record<string, string> = {};
    const ownershipByPath: Record<string, string> = {};
    const preservedCustom: string[] = [];

    for (const art of result.artifacts) {
      const diskPath = assertSafeRelativeOutputPath(outDir, art.relativePath);
      const diskContent = await fs.readFile(diskPath, 'utf8');
      fileHashes[art.relativePath] = sha256Hex(diskContent);
      ownershipByPath[art.relativePath] = art.ownership;
      if (art.ownership === 'custom-owned' && existingCustomHashes.has(art.relativePath)) {
        preservedCustom.push(art.relativePath);
      }
    }

    writeInventory(outDir, options.manifest, ir.irDigest, plan.planDigest, fileHashes, ownershipByPath);

    return {
      project: options.manifest.project,
      outDir,
      irDigest: ir.irDigest,
      planDigest: plan.planDigest,
      added: result.diff.added,
      modified: result.diff.modified,
      unchanged: result.diff.unchanged,
      preservedCustom,
      fileCount: result.artifacts.length,
    };
  } finally {
    if (!options.stagingBaseDir) {
      await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function diffProjectAgainstDir(options: {
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  outDir: string;
  changeSetOutPath?: string;
}): Promise<ChangeSetArtifact> {
  const validation = validateManifest(options.manifest);
  if (!validation.valid) {
    throw new Error(`Manifest validation failed: ${validation.errors.map((e) => e.message).join('; ')}`);
  }

  const outDir = path.resolve(options.outDir);
  const stagingRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'bf-cli-diff-'));

  try {
    const ir = compileBusinessIr(options.manifest);
    const plan = compileGenerationPlan(ir, options.profile, options.settings);
    const registry = createDefaultAdapterRegistry(options.profile, options.settings);
    const orchestrator = new GenerationOrchestrator(registry);

    // Execute without targetRoot so outDir is strictly untouched (read-only diff!)
    const stagedResult = await orchestrator.executeAsync(
      plan,
      {
        manifest: options.manifest,
        profile: options.profile,
        settings: options.settings,
        fixtures: options.fixtures,
      },
      {
        stagingBaseDir: stagingRoot,
      }
    );

    const prevInv = readInventory(outDir);
    const baseInventoryDigest = prevInv ? sha256Hex(prevInv.raw) : null;

    const entries: ChangeSetEntry[] = [];
    const stagedFiles: Record<string, string> = {};
    let added = 0;
    let modified = 0;
    let unchanged = 0;
    let preservedCustom = 0;

    for (const art of stagedResult.artifacts) {
      const stagedContent = stagedResult.files[art.relativePath] ?? '';
      const stagedSha = sha256Hex(stagedContent);
      const diskPath = assertSafeRelativeOutputPath(outDir, art.relativePath);
      let diskSha: string | null = null;
      if (fsSync.existsSync(diskPath)) {
        diskSha = sha256Hex(fsSync.readFileSync(diskPath, 'utf8'));
      }

      if (diskSha === null) {
        added += 1;
        stagedFiles[art.relativePath] = stagedContent;
        entries.push({
          relativePath: art.relativePath,
          action: 'add',
          ownership: art.ownership,
          expectedDiskSha256: null,
          nextSha256: stagedSha,
        });
      } else if (art.ownership === 'custom-owned') {
        preservedCustom += 1;
        entries.push({
          relativePath: art.relativePath,
          action: 'preserve-custom',
          ownership: art.ownership,
          expectedDiskSha256: diskSha,
          nextSha256: diskSha,
        });
      } else if (diskSha === stagedSha) {
        unchanged += 1;
        entries.push({
          relativePath: art.relativePath,
          action: 'unchanged',
          ownership: art.ownership,
          expectedDiskSha256: diskSha,
          nextSha256: stagedSha,
        });
      } else {
        modified += 1;
        stagedFiles[art.relativePath] = stagedContent;
        entries.push({
          relativePath: art.relativePath,
          action: 'modify',
          ownership: art.ownership,
          expectedDiskSha256: diskSha,
          nextSha256: stagedSha,
        });
      }
    }

    const changeSet: ChangeSetArtifact = {
      schemaVersion: '1.0',
      changeSetId: sha256Hex(`${options.manifest.project}:${plan.planDigest}:${baseInventoryDigest ?? 'empty'}`).slice(0, 16),
      project: options.manifest.project,
      targetDir: outDir,
      manifestSha256: canonicalManifestSha(options.manifest),
      irDigest: ir.irDigest,
      planDigest: plan.planDigest,
      baseInventoryDigest,
      createdAt: new Date().toISOString(),
      counts: { added, modified, unchanged, preservedCustom },
      entries,
      stagedFiles,
    };

    if (options.changeSetOutPath) {
      const dest = path.resolve(options.changeSetOutPath);
      fsSync.mkdirSync(path.dirname(dest), { recursive: true });
      fsSync.writeFileSync(dest, JSON.stringify(changeSet, null, 2), 'utf8');
    }

    return changeSet;
  } finally {
    await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
  }
}

export async function applyChangeSet(options: {
  changeSet: ChangeSetArtifact;
  currentManifest?: BusinessManifest;
  outDir?: string;
}): Promise<{
  status: 'Applied' | 'AlreadyApplied';
  project: string;
  outDir: string;
  changeSetId: string;
  appliedFiles: string[];
}> {
  const cs = options.changeSet;
  const outDir = path.resolve(options.outDir || cs.targetDir);
  fsSync.mkdirSync(outDir, { recursive: true });

  const lockPath = path.join(outDir, TARGET_LOCK_FILENAME);
  let lockAcquired = false;
  try {
    const fd = fsSync.openSync(lockPath, 'wx');
    fsSync.writeFileSync(fd, JSON.stringify({ pid: process.pid, changeSetId: cs.changeSetId, acquiredAt: new Date().toISOString() }));
    fsSync.closeSync(fd);
    lockAcquired = true;
  } catch {
    throw new CliGenerationConflictError([TARGET_LOCK_FILENAME], `Target directory '${outDir}' is locked by another concurrent apply operation.`);
  }

  try {
    const conflicts: string[] = [];

    // 1. Verify manifest did not change since diff
    if (options.currentManifest) {
      const currentManifestDigest = canonicalManifestSha(options.currentManifest);
      if (currentManifestDigest !== cs.manifestSha256) {
        conflicts.push(`manifest:${cs.project}.json`);
      }
    }

    // 2. Check if already applied idempotently (inventory planDigest & all entries match nextSha256)
    const curInv = readInventory(outDir);
    const curInvDigest = curInv ? sha256Hex(curInv.raw) : null;
    const allMatchNext = cs.entries.every((entry) => {
      const full = assertSafeRelativeOutputPath(outDir, entry.relativePath);
      if (!fsSync.existsSync(full)) return false;
      const diskSha = sha256Hex(fsSync.readFileSync(full, 'utf8'));
      return diskSha === entry.nextSha256;
    });
    if (allMatchNext && curInv?.parsed.planDigest === cs.planDigest) {
      return {
        status: 'AlreadyApplied',
        project: cs.project,
        outDir,
        changeSetId: cs.changeSetId,
        appliedFiles: [],
      };
    }

    // 3. Revalidate inventory digest + every expected file hash before mutating any file
    if (cs.baseInventoryDigest !== null && curInvDigest !== cs.baseInventoryDigest) {
      conflicts.push(INVENTORY_FILENAME);
    }
    for (const entry of cs.entries) {
      const full = assertSafeRelativeOutputPath(outDir, entry.relativePath);
      const currentDiskSha = fsSync.existsSync(full) ? sha256Hex(fsSync.readFileSync(full, 'utf8')) : null;
      if (currentDiskSha !== entry.expectedDiskSha256) {
        conflicts.push(entry.relativePath);
      }
    }

    if (conflicts.length > 0) {
      throw new CliGenerationConflictError(
        conflicts,
        `Apply aborted due to ${conflicts.length} conflict(s) since diff: ${conflicts.join(', ')}`
      );
    }

    // 4. Atomic two-phase apply with rollback protection
    const toWrite = cs.entries.filter((e) => e.action === 'add' || e.action === 'modify');
    const backups = new Map<string, string | null>();
    const appliedFiles: string[] = [];

    try {
      for (const entry of toWrite) {
        const full = assertSafeRelativeOutputPath(outDir, entry.relativePath);
        backups.set(entry.relativePath, fsSync.existsSync(full) ? fsSync.readFileSync(full, 'utf8') : null);
      }
      for (const entry of toWrite) {
        const full = assertSafeRelativeOutputPath(outDir, entry.relativePath);
        const content = cs.stagedFiles[entry.relativePath];
        if (content === undefined) {
          throw new Error(`ChangeSet missing staged content for '${entry.relativePath}'.`);
        }
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, content, 'utf8');
        appliedFiles.push(entry.relativePath);
      }
    } catch (err) {
      for (const [relPath, prev] of backups.entries()) {
        const full = assertSafeRelativeOutputPath(outDir, relPath);
        if (prev === null) {
          await fs.rm(full, { force: true }).catch(() => {});
        } else {
          await fs.writeFile(full, prev, 'utf8').catch(() => {});
        }
      }
      throw err;
    }

    const fileHashes: Record<string, string> = {};
    const ownershipByPath: Record<string, string> = {};
    for (const entry of cs.entries) {
      fileHashes[entry.relativePath] = entry.nextSha256;
      ownershipByPath[entry.relativePath] = entry.ownership;
    }

    writeInventory(
      outDir,
      options.currentManifest ?? {
        schemaVersion: '1.0',
        project: cs.project,
        entities: [],
      },
      cs.irDigest,
      cs.planDigest,
      fileHashes,
      ownershipByPath
    );

    return {
      status: 'Applied',
      project: cs.project,
      outDir,
      changeSetId: cs.changeSetId,
      appliedFiles,
    };
  } finally {
    if (lockAcquired) {
      await fs.rm(lockPath, { force: true }).catch(() => {});
    }
  }
}

export async function buildGeneratedProject(options: {
  manifest: BusinessManifest;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  fixtures: FixtureFile | null;
  outDir: string;
  workspaceRoot: string;
}): Promise<{
  ok: boolean;
  project: string;
  outDir: string;
  conformancePassed: boolean;
  frontendBuild: 'passed' | 'failed' | 'skipped';
  backendBuild: 'passed' | 'failed' | 'skipped-no-dotnet';
  diagnostics: string[];
}> {
  const diagnostics: string[] = [];
  const outDir = path.resolve(options.outDir);

  const conformance = checkConformance(options.manifest, options.profile, options.settings);
  if (!conformance.architectureCompliant) {
    const failed = conformance.checks.filter((c) => !c.passed).map((c) => `${c.id}: ${c.name}`);
    diagnostics.push(...failed);
    return {
      ok: false,
      project: options.manifest.project,
      outDir,
      conformancePassed: false,
      frontendBuild: 'skipped',
      backendBuild: 'skipped-no-dotnet',
      diagnostics,
    };
  }

  await generateProjectToDir({
    manifest: options.manifest,
    profile: options.profile,
    settings: options.settings,
    fixtures: options.fixtures,
    outDir,
  });

  let frontendBuild: 'passed' | 'failed' | 'skipped' = 'skipped';
  const rootModules = path.join(path.resolve(options.workspaceRoot), 'node_modules');
  const frontendDir = path.join(outDir, 'frontend');
  if (options.settings.generateFrontend && fsSync.existsSync(rootModules) && fsSync.existsSync(frontendDir)) {
    const linkPath = path.join(frontendDir, 'node_modules');
    if (!fsSync.existsSync(linkPath)) {
      fsSync.symlinkSync(rootModules, linkPath, 'dir');
    }
    const tscRes = await ProcessRunner.runAsync('tsc', ['--noEmit'], frontendDir, { allowedRoot: outDir });
    if (tscRes.exitCode !== 0) {
      frontendBuild = 'failed';
      diagnostics.push(`frontend tsc failed: ${tscRes.stderr || tscRes.stdout}`);
    } else {
      const viteRes = await ProcessRunner.runAsync('vite', ['build'], frontendDir, { allowedRoot: outDir });
      if (viteRes.exitCode !== 0) {
        frontendBuild = 'failed';
        diagnostics.push(`frontend vite build failed: ${viteRes.stderr || viteRes.stdout}`);
      } else {
        frontendBuild = 'passed';
      }
    }
  }

  const caps = detectToolchainCapabilities(options.workspaceRoot);
  let backendBuild: 'passed' | 'failed' | 'skipped-no-dotnet' = 'skipped-no-dotnet';
  const backendDir = path.join(outDir, 'backend');
  if (!caps.dotnet) {
    diagnostics.push('dotnet SDK unavailable in container; backend Release build skipped.');
  } else if (options.settings.generateBackend && fsSync.existsSync(backendDir)) {
    const dotnetRes = await ProcessRunner.runAsync('dotnet', ['build', '-c', 'Release'], backendDir, {
      allowedRoot: outDir,
    });
    if (dotnetRes.exitCode !== 0) {
      backendBuild = 'failed';
      diagnostics.push(`dotnet build failed: ${dotnetRes.stderr || dotnetRes.stdout}`);
    } else {
      backendBuild = 'passed';
    }
  }

  return {
    ok: conformance.architectureCompliant && frontendBuild !== 'failed' && backendBuild !== 'failed',
    project: options.manifest.project,
    outDir,
    conformancePassed: true,
    frontendBuild,
    backendBuild,
    diagnostics,
  };
}
