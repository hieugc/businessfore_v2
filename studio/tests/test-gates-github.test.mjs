import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  TestProfileRunner,
  emitCodeBundle,
} from '../../compiler.ts';
import { createControlApiApp } from '../../backend/control-api/app.ts';
import { DEFAULT_PROFILE, DEFAULT_WORKSPACE_ID } from '../../backend/control-api/domain/models.ts';
import {
  GenerationAuditWriter,
  GenerationLeaseService,
  InstallationConnectionService,
  MainPublisher,
  RemoteReceiptVerifier,
  RepositoryBindingService,
  SnapshotWorkspace,
  redactGitHubSecrets,
} from '../../backend/control-api/github/github-service.ts';

const execFileAsync = promisify(execFile);

async function runBareGit(args, cwd) {
  const res = await execFileAsync('git', args, { cwd });
  return String(res.stdout ?? '').trim();
}

async function createTempBareRepoWithInitialCommit(rootDir) {
  const bareDir = path.join(rootDir, 'origin.git');
  const seedDir = path.join(rootDir, 'seed');
  fs.mkdirSync(bareDir, { recursive: true });
  fs.mkdirSync(seedDir, { recursive: true });

  await runBareGit(['init', '--bare', '--initial-branch=main'], bareDir);
  await runBareGit(['init', '--initial-branch=main'], seedDir);
  await runBareGit(['config', 'user.name', 'Seed User'], seedDir);
  await runBareGit(['config', 'user.email', 'seed@example.test'], seedDir);
  fs.writeFileSync(path.join(seedDir, 'README.md'), '# Seed Repo\n', 'utf8');
  await runBareGit(['add', 'README.md'], seedDir);
  await runBareGit(['commit', '-m', 'chore: initial commit'], seedDir);
  await runBareGit(['remote', 'add', 'origin', bareDir], seedDir);
  await runBareGit(['push', '-u', 'origin', 'main'], seedDir);
  const initialSha = await runBareGit(['rev-parse', 'HEAD'], seedDir);
  return { bareDir, seedDir, initialSha };
}

test('T-05: TestProfileRunner keeps unit usable, fails closed when integration skipped for missing Docker, and supports cancellation partial reports', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  const crm = app.store.getProject(DEFAULT_WORKSPACE_ID, 'crm');
  assert.ok(crm);

  const noDockerCaps = {
    node: true,
    tsc: true,
    vite: true,
    dotnet: false,
    docker: false,
    playwright: false,
  };

  // 1. Unit profile remains usable offline
  const unitPlan = TestProfileRunner.resolve('unit', noDockerCaps, {
    manifest: crm.manifest,
    architectureProfile: DEFAULT_PROFILE,
    settings: crm.settings,
  });
  const unitReport = await TestProfileRunner.runAsync(unitPlan);
  assert.equal(unitReport.decision, 'Pass');
  assert.equal(unitReport.readyToPublish, true);
  assert.equal(
    unitReport.outcomes.find((o) => o.suiteId === 'dotnet-unit')?.status,
    'Skipped'
  );

  // 2. Release/integration gate fails closed when integration suite is skipped due to missing Docker
  const releasePlan = TestProfileRunner.resolve('release', noDockerCaps, {
    manifest: crm.manifest,
    architectureProfile: DEFAULT_PROFILE,
    settings: crm.settings,
  });
  const releaseReport = await TestProfileRunner.runAsync(releasePlan);
  assert.equal(releaseReport.decision, 'Fail');
  assert.equal(releaseReport.readyToPublish, false);
  const pgOutcome = releaseReport.outcomes.find((o) => o.suiteId === 'pg-testcontainers-integration');
  assert.equal(pgOutcome?.status, 'Skipped');
  assert.match(pgOutcome?.reason ?? '', /docker/i);

  // 3. Cancellation produces Cancelled decision with partial outcomes
  const ctrl = new AbortController();
  const customPlan = TestProfileRunner.resolve('regression', noDockerCaps, {
    manifest: crm.manifest,
    architectureProfile: DEFAULT_PROFILE,
    settings: crm.settings,
  });
  const cancelReport = await TestProfileRunner.runAsync(customPlan, ctrl.signal, {
    'manifest-validation': async () => {
      ctrl.abort();
      return {
        status: 'Passed',
        passed: 1,
        failed: 0,
        skipped: 0,
        durationMs: 2,
        artifactRefs: [],
      };
    },
  });
  assert.equal(cancelReport.decision, 'Cancelled');
  assert.equal(cancelReport.readyToPublish, false);
  assert.ok(cancelReport.summary.cancelledSuites >= 1);
  assert.equal(cancelReport.outcomes[0].status, 'Passed');
  assert.equal(cancelReport.outcomes[1].status, 'Cancelled');

  // 4. Control API + CLI end-to-end check
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const port = server.address().port;
    const loginRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: process.env.BOOTSTRAP_ADMIN_PASSWORD || 'ChangeMe123!' }),
    });
    const { token } = await loginRes.json();

    const httpUnitRes = await fetch(`http://127.0.0.1:${port}/api/projects/crm/test-profiles/run`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ profile: 'unit' }),
    });
    assert.equal(httpUnitRes.status, 200);
    const httpUnitJson = await httpUnitRes.json();
    assert.equal(httpUnitJson.decision, 'Pass');

    const httpReleaseRes = await fetch(`http://127.0.0.1:${port}/api/projects/crm/test-profiles/run`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ profile: 'release' }),
    });
    assert.equal(httpReleaseRes.status, 200);
    const httpReleaseJson = await httpReleaseRes.json();
    assert.equal(httpReleaseJson.decision, 'Fail');
    assert.equal(httpReleaseJson.readyToPublish, false);
  } finally {
    server.close();
    app.store.close();
  }

  const cliUnit = spawnSync('npx', ['tsx', 'cli.ts', 'test', 'crm', '--profile', 'unit'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  assert.equal(cliUnit.status, 0);

  const cliRel = spawnSync('npx', ['tsx', 'cli.ts', 'test', 'crm', '--profile', 'release'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  assert.notEqual(cliRel.status, 0);
});

test('G-01 & G-02: Scoped GitHub installation tokens, revocation, workspace isolation, redaction, and repo binding conflict/rename', async () => {
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });
  try {
    const connections = new InstallationConnectionService(app.store, async (instId, slug) => ({
      token: `ghs_secret_token_${instId}_${slug.replace('/', '_')}`,
      expiresUtc: new Date(Date.now() + 60_000).toISOString(),
      permissionSet: ['contents:write'],
    }));
    const bindings = new RepositoryBindingService(app.store, connections);

    const summary = connections.bindInstallation({
      workspaceId: DEFAULT_WORKSPACE_ID,
      installationId: 'inst-100',
      accountLogin: 'hieugc',
      allowedRepositories: ['hieugc/crm-generated', 'hieugc/crm-renamed'],
      secretRef: 'env:GH_APP_PRIVATE_KEY',
    });
    assert.equal(summary.status, 'Active');
    assert.equal(JSON.stringify(summary).includes('ghs_'), false);

    // Workspace B cannot get Workspace A's token
    await assert.rejects(
      () => connections.getInstallationToken('00000000-0000-0000-0000-000000000002', 'inst-100', 'hieugc/crm-generated'),
      /not connected/i
    );

    // Secret redaction removes tokens and auth URLs
    const redacted = redactGitHubSecrets(
      'fatal: https://x-access-token:ghs_abcd1234567890@github.com/hieugc/crm.git failed with Bearer tok_999'
    );
    assert.equal(redacted.includes('ghs_abcd1234567890'), false);
    assert.equal(redacted.includes('tok_999'), false);
    assert.match(redacted, /\[REDACTED/);

    // G-02: Bind crm -> repo_9001, rename keeping same repo_9001, reject duplicate binding to hrm (409)
    const b1 = bindings.bindRepository({
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: 'crm',
      installationId: 'inst-100',
      repositorySlug: 'hieugc/crm-generated',
      repositoryId: 'repo_9001',
    });
    assert.equal(b1.version, 1);

    const b2 = bindings.bindRepository({
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: 'crm',
      installationId: 'inst-100',
      repositorySlug: 'hieugc/crm-renamed',
      repositoryId: 'repo_9001',
      expectedVersion: 1,
    });
    assert.equal(b2.repositoryId, 'repo_9001');
    assert.equal(b2.repositorySlug, 'hieugc/crm-renamed');
    assert.equal(b2.version, 2);

    assert.throws(
      () =>
        bindings.bindRepository({
          workspaceId: DEFAULT_WORKSPACE_ID,
          projectId: 'hrm',
          installationId: 'inst-100',
          repositorySlug: 'hieugc/crm-renamed',
          repositoryId: 'repo_9001',
        }),
      (err) => err.statusCode === 409
    );

    // Revoking installation blocks token retrieval immediately
    connections.revokeInstallation(DEFAULT_WORKSPACE_ID, 'inst-100');
    await assert.rejects(
      () => connections.getInstallationToken(DEFAULT_WORKSPACE_ID, 'inst-100', 'hieugc/crm-renamed'),
      /revoked/i
    );
  } finally {
    app.store.close();
  }
});

test('G-03..G-07: Real bare git lease fencing, isolated snapshots, idempotent trailer commits, non-FF rejection, and remote receipt verification', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-git-pipeline-'));
  const snapshotsRoot = path.join(tempRoot, 'snapshots');
  const app = await createControlApiApp({ attachVite: false, dbPath: ':memory:' });

  try {
    const { bareDir, seedDir, initialSha } = await createTempBareRepoWithInitialCommit(tempRoot);
    const leases = new GenerationLeaseService(app.store);
    const audits = new GenerationAuditWriter(app.store);
    const publisher = new MainPublisher(leases, audits);
    const verifier = new RemoteReceiptVerifier(leases, publisher, audits);

    // G-03: Mutual exclusion & expired lease reclamation with fence check
    const lease1 = leases.acquireLease({
      workspaceId: DEFAULT_WORKSPACE_ID,
      repositoryId: 'repo_git_test',
      jobId: 'job-1',
      ttlMs: 25_000,
    });
    assert.throws(
      () =>
        leases.acquireLease({
          workspaceId: DEFAULT_WORKSPACE_ID,
          repositoryId: 'repo_git_test',
          jobId: 'job-2',
          ttlMs: 25_000,
        }),
      (err) => err.statusCode === 409
    );

    const expiredLease = leases.acquireLease({
      workspaceId: DEFAULT_WORKSPACE_ID,
      repositoryId: 'repo_git_test',
      jobId: 'job-1',
      ttlMs: -50,
    });
    const reclaimedLease = leases.acquireLease({
      workspaceId: DEFAULT_WORKSPACE_ID,
      repositoryId: 'repo_git_test',
      jobId: 'job-2',
      ttlMs: 30_000,
    });
    assert.ok(reclaimedLease.fenceToken > expiredLease.fenceToken);
    assert.throws(
      () =>
        leases.assertLeaseHeld(
          DEFAULT_WORKSPACE_ID,
          'repo_git_test',
          'main',
          'job-1',
          lease1.fenceToken
        ),
      (err) => err.statusCode === 409
    );

    const pinned = await leases.fetchMainAndPinBase({
      lease: reclaimedLease,
      remoteUrl: bareDir,
    });
    assert.equal(pinned.baseSha, initialSha);

    // G-04: Two isolated snapshots; staging ignores sensitive/non-plan paths; cleanup deletes only aborted job
    const handleA = await SnapshotWorkspace.create({
      snapshotsRoot,
      pinnedBase: pinned,
      remoteUrl: bareDir,
      jobId: 'job-2',
    });
    const handleB = await SnapshotWorkspace.create({
      snapshotsRoot,
      pinnedBase: pinned,
      remoteUrl: bareDir,
      jobId: 'job-3-aborted',
    });
    assert.notEqual(handleA.root, handleB.root);

    await SnapshotWorkspace.cleanup(handleB);
    assert.equal(fs.existsSync(handleB.root), false);
    assert.equal(fs.existsSync(handleA.root), true);

    const crm = app.store.getProject(DEFAULT_WORKSPACE_ID, 'crm');
    const bundle = emitCodeBundle(crm.manifest, crm.settings, DEFAULT_PROFILE, null, crm.manifestSha256);
    const stagedEmpty = await SnapshotWorkspace.stageOwnedChanges({
      handle: handleA,
      files: { '.env': 'SECRET=1', 'custom/Unplanned.cs': '// ignored' },
      allowedPlanPaths: ['src/Models.cs'],
      verificationId: 'gate-1',
    });
    assert.equal(stagedEmpty.diffHash, '');
    assert.equal(stagedEmpty.paths.length, 0);

    // G-05: Empty diff produces NoChanges without creating a commit
    const noChangeAudit = await audits.commitVerified({
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: 'crm',
      jobId: 'job-2',
      idempotencyKey: 'idem-noop',
      handle: handleA,
      staged: stagedEmpty,
      gateId: 'gate-1',
      actorId: 'admin',
    });
    assert.equal(noChangeAudit.status, 'NoChanges');
    assert.equal(noChangeAudit.commitSha, null);

    // Stage real generated artifact inside handleA
    const stagedReal = await SnapshotWorkspace.stageOwnedChanges({
      handle: handleA,
      files: {
        'src/Models.cs': bundle.artifacts.csharpModels,
        '.env': 'SHOULD_NOT_STAGE=1',
      },
      allowedPlanPaths: ['src/Models.cs'],
      verificationId: 'gate-2',
    });
    assert.equal(stagedReal.paths.includes('src/Models.cs'), true);
    assert.equal(fs.existsSync(path.join(handleA.root, '.env')), false);

    const committedAudit = await audits.commitVerified({
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: 'crm',
      jobId: 'job-2',
      idempotencyKey: 'idem-commit-1',
      handle: handleA,
      staged: stagedReal,
      gateId: 'gate-2',
      actorId: 'admin',
    });
    assert.equal(committedAudit.status, 'Committed');
    assert.match(committedAudit.generationId, /^BF-CRM-\d{6}$/);
    assert.ok(committedAudit.commitSha);

    const commitMsg = await runBareGit(['log', '-1', '--pretty=%B', committedAudit.commitSha], handleA.root);
    assert.match(commitMsg, new RegExp(`BusinessForge-Generation-ID: ${committedAudit.generationId}`));

    // Retry commitVerified with same idempotencyKey returns identical commitSha & generationId
    const retriedAudit = await audits.commitVerified({
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: 'crm',
      jobId: 'job-2',
      idempotencyKey: 'idem-commit-1',
      handle: handleA,
      staged: stagedReal,
      gateId: 'gate-2',
      actorId: 'admin',
    });
    assert.equal(retriedAudit.commitSha, committedAudit.commitSha);
    assert.equal(retriedAudit.generationId, committedAudit.generationId);

    // G-07 recovery test before push: observedHead == baseSha -> RetriedAndVerified pushes without duplicating commit
    const retriedPushReceipt = await verifier.verifyAndRetry({
      lease: reclaimedLease,
      handle: handleA,
      audit: committedAudit,
      remoteUrl: bareDir,
    });
    assert.equal(retriedPushReceipt.status, 'RetriedAndVerified');
    assert.equal(retriedPushReceipt.observedMainSha, committedAudit.commitSha);

    // Simulate another commit advancing remote main cleanly (G-07 VerifiedThenAdvanced)
    await runBareGit(['pull', '--ff-only', 'origin', 'main'], seedDir);
    fs.writeFileSync(path.join(seedDir, 'CHANGELOG.md'), 'Post-gen edit\n', 'utf8');
    await runBareGit(['add', 'CHANGELOG.md'], seedDir);
    await runBareGit(['commit', '-m', 'docs: changelog'], seedDir);
    await runBareGit(['push', 'origin', 'main'], seedDir);
    const advancedSha = await runBareGit(['rev-parse', 'HEAD'], seedDir);

    const advReceipt = await verifier.verifyAndRetry({
      lease: reclaimedLease,
      handle: handleA,
      audit: committedAudit,
      remoteUrl: bareDir,
    });
    assert.equal(advReceipt.status, 'VerifiedThenAdvanced');
    assert.equal(advReceipt.observedMainSha, advancedSha);

    // G-06 non-fast-forward conflict protection: pushing old base commit fails cleanly without rewriting remote history
    leases.releaseLease(
      DEFAULT_WORKSPACE_ID,
      'repo_git_test',
      'main',
      'job-2',
      reclaimedLease.fenceToken
    );
    const lease3 = leases.acquireLease({
      workspaceId: DEFAULT_WORKSPACE_ID,
      repositoryId: 'repo_git_test',
      jobId: 'job-4',
      ttlMs: 30_000,
    });
    const stalePush = await publisher.pushFastForward({
      lease: lease3,
      handle: handleA,
      audit: committedAudit,
      remoteUrl: bareDir,
    });
    assert.equal(stalePush.status, 'StaleBase');
    assert.equal(stalePush.observedSha, advancedSha);
    const bareHeadAfterReject = await runBareGit(['rev-parse', 'refs/heads/main'], bareDir);
    assert.equal(bareHeadAfterReject, advancedSha);
  } finally {
    app.store.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
