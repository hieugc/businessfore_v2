import React, { useEffect, useMemo, useState } from 'react';
import {
  exportJobZip,
  exportProjectZip,
  getProjectPackagePreview,
  listArchitectureProfiles,
  listProjectJobs,
  triggerBlobDownload,
  triggerGenerationJob,
  updateProjectProfile,
  updateProjectSettings,
} from '../session-api';
import type {
  ArchitectureProfile,
  GenerationJob,
  ManifestBundle,
  PackageFileCategory,
  PackagePreviewResponse,
  ProjectSettings,
  Session,
} from '../session-api';

interface PackagingViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onRefreshBundle: () => void;
  onOpenSection: (section: 'overview' | 'schema' | 'flow' | 'codegen' | 'tests') => void;
}

type StageStatus = 'ready' | 'running' | 'passed' | 'warning' | 'blocked' | 'skipped';

interface PipelineStageState {
  number: string;
  title: string;
  adapter: string;
  status: StageStatus;
  detail: string;
}

const CATEGORY_LABELS: Array<{ id: 'all' | PackageFileCategory; label: string }> = [
  { id: 'all', label: 'All Files' },
  { id: 'backend', label: '.NET Backend' },
  { id: 'workflows', label: 'Elsa Workflows' },
  { id: 'frontend', label: 'React Frontend' },
  { id: 'database', label: 'SQL & OpenAPI' },
  { id: 'tests', label: 'Tests' },
  { id: 'infra', label: 'Docker & CI' },
  { id: 'reports', label: 'Reports' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function statusLabel(status: StageStatus): string {
  switch (status) {
    case 'passed':
      return 'Passed';
    case 'warning':
      return 'Passed with warnings';
    case 'blocked':
      return 'Blocked';
    case 'running':
      return 'Running';
    case 'skipped':
      return 'Skipped';
    default:
      return 'Ready';
  }
}

function statusClass(status: StageStatus): string {
  switch (status) {
    case 'passed':
      return 'status-pass';
    case 'warning':
      return 'status-warn';
    case 'blocked':
      return 'status-fail';
    default:
      return '';
  }
}

export function PackagingView({ session, bundle, onRefreshBundle, onOpenSection }: PackagingViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());

  const [profiles, setProfiles] = useState<ArchitectureProfile[]>([]);
  const [profileId, setProfileId] = useState(bundle?.profile.id ?? '');
  const [settingsDraft, setSettingsDraft] = useState<ProjectSettings>(
    bundle?.project.settings ?? {
      databaseProvider: 'PostgreSQL',
      buildConfiguration: 'Release',
      generateBackend: true,
      generateFrontend: true,
    }
  );
  const [recordJob, setRecordJob] = useState(canEdit);

  const [preview, setPreview] = useState<PackagePreviewResponse | null>(null);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningPipeline, setRunningPipeline] = useState(false);

  const [activeStageIdx, setActiveStageIdx] = useState<number>(-1);
  const [recordedJob, setRecordedJob] = useState<GenerationJob | null>(null);
  const [zipExported, setZipExported] = useState<{ filename: string; exportedAt: string } | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | PackageFileCategory>('all');
  const [fileSearch, setFileSearch] = useState('');
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [copiedPath, setCopiedPath] = useState('');

  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    listArchitectureProfiles(session.token, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setProfiles(rows);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [session.token]);

  useEffect(() => {
    if (!bundle) {
      setPreview(null);
      setJobs([]);
      return;
    }

    setProfileId(bundle.profile.id);
    if (bundle.project.settings) {
      setSettingsDraft(bundle.project.settings);
    }
    setRecordedJob(null);
    setZipExported(null);
    setActiveStageIdx(-1);

    const ctrl = new AbortController();
    setLoading(true);
    setError('');

    Promise.all([
      getProjectPackagePreview(session.token, bundle.project.id, ctrl.signal),
      listProjectJobs(session.token, bundle.project.id, ctrl.signal),
    ])
      .then(([pkgRes, jobRows]) => {
        if (ctrl.signal.aborted) return;
        setPreview(pkgRes);
        setJobs(jobRows);
        setSelectedFilePath((curr) =>
          curr && pkgRes.files.some((f) => f.path === curr) ? curr : pkgRes.files[0]?.path ?? ''
        );
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [bundle, session.token]);

  const configDirty = useMemo(() => {
    if (!bundle) return false;
    const saved = bundle.project.settings;
    if (profileId && profileId !== bundle.profile.id) return true;
    if (!saved) return false;
    return (
      settingsDraft.databaseProvider !== saved.databaseProvider ||
      settingsDraft.buildConfiguration !== saved.buildConfiguration ||
      settingsDraft.generateBackend !== saved.generateBackend ||
      settingsDraft.generateFrontend !== saved.generateFrontend
    );
  }, [bundle, profileId, settingsDraft]);

  const filteredFiles = useMemo(() => {
    if (!preview) return [];
    const q = fileSearch.trim().toLowerCase();
    return preview.files.filter((file) => {
      if (categoryFilter !== 'all' && file.category !== categoryFilter) return false;
      if (q && !file.path.toLowerCase().includes(q) && !file.layer.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [preview, categoryFilter, fileSearch]);

  const selectedFile = useMemo(() => {
    if (!preview) return null;
    return (
      filteredFiles.find((f) => f.path === selectedFilePath) ??
      preview.files.find((f) => f.path === selectedFilePath) ??
      filteredFiles[0] ??
      null
    );
  }, [preview, filteredFiles, selectedFilePath]);

  const stages: PipelineStageState[] = useMemo(() => {
    if (!bundle || !preview) return [];

    const hasValidationErr = !preview.validation.valid;
    const hasWarnings = preview.validation.warnings.length > 0;
    const conformanceOk = preview.conformance.architectureCompliant;
    const blocked = hasValidationErr || !conformanceOk;

    const getStageStatus = (idx: number, gateOk: boolean, warn = false): StageStatus => {
      if (runningPipeline && activeStageIdx === idx) return 'running';
      if (!gateOk) return 'blocked';
      if (activeStageIdx > idx || zipExported) {
        return warn ? 'warning' : 'passed';
      }
      return warn ? 'warning' : 'ready';
    };

    const jobStatus: StageStatus =
      runningPipeline && activeStageIdx === 5
        ? 'running'
        : blocked
        ? 'blocked'
        : recordedJob
        ? 'passed'
        : !canEdit || !recordJob
        ? 'skipped'
        : 'ready';

    const zipStatus: StageStatus =
      runningPipeline && activeStageIdx === 6
        ? 'running'
        : blocked
        ? 'blocked'
        : zipExported
        ? 'passed'
        : 'ready';

    return [
      {
        number: '01',
        title: 'Validate Manifest & Flows',
        adapter: 'BusinessManifestValidator',
        status: getStageStatus(0, !hasValidationErr, hasWarnings),
        detail: hasValidationErr
          ? `${preview.validation.errors.length} schema/flow errors block export`
          : `${bundle.manifest.entities.length} entities · ${(bundle.manifest.flows ?? []).length} flows · ${preview.validation.warnings.length} warnings`,
      },
      {
        number: '02',
        title: 'Compile Business IR & GenerationPlan',
        adapter: 'BusinessIrCompiler + Planner',
        status: getStageStatus(1, !hasValidationErr),
        detail: `IR ${preview.ir.irDigest.slice(0, 12)} · Plan ${preview.plan.planDigest.slice(0, 12)} (${preview.plan.stages.length} DAG stages)`,
      },
      {
        number: '03',
        title: 'Source Tree & Conformance Gate',
        adapter: `${preview.profile.applicationArchitecture}ConformanceGate`,
        status: getStageStatus(2, !hasValidationErr && conformanceOk),
        detail: `${preview.conformance.checks.filter((c) => c.passed).length}/${preview.conformance.checks.length} architecture checks passed`,
      },
      {
        number: '04',
        title: 'Emit Multi-Target Artifacts',
        adapter: 'C# + Elsa 3.x + React + SQL Emitters',
        status: getStageStatus(3, !blocked),
        detail: `${preview.categoryCounts.backend} .NET · ${preview.categoryCounts.workflows} Elsa · ${preview.categoryCounts.frontend} React · ${preview.categoryCounts.database} SQL/API · ${preview.categoryCounts.tests} Tests`,
      },
      {
        number: '05',
        title: 'Assemble Docker, CI & Audit Reports',
        adapter: 'StandalonePackager',
        status: getStageStatus(4, !blocked),
        detail: `${preview.categoryCounts.infra} infra (Dockerfile, Compose, CI) · ${preview.categoryCounts.reports} audit reports`,
      },
      {
        number: '06',
        title: 'Record Immutable Generation Job',
        adapter: 'SqliteJobRegistry',
        status: jobStatus,
        detail: recordedJob
          ? `Job ${recordedJob.id.slice(0, 8)} saved (${recordedJob.artifactRefs.length} artifacts)`
          : !canEdit
          ? 'Viewer role: exports directly without creating job record'
          : recordJob
          ? 'Creates audited GenerationJob before ZIP download'
          : 'Skipped by user option',
      },
      {
        number: '07',
        title: 'Compress & Export Standalone ZIP',
        adapter: 'JSZip Deterministic Archive',
        status: zipStatus,
        detail: zipExported
          ? `Exported ${zipExported.filename} (${formatBytes(preview.totalBytes)} uncompressed)`
          : `${preview.totalFiles} files (${formatBytes(preview.totalBytes)}) ready for deterministic ZIP export`,
      },
    ];
  }, [bundle, preview, runningPipeline, activeStageIdx, recordedJob, zipExported, canEdit, recordJob]);

  if (!bundle) {
    return (
      <div className="surface">
        Select a project from Overview to configure, validate, inspect, and package the standalone application.
      </div>
    );
  }

  async function refreshPreview(): Promise<PackagePreviewResponse | null> {
    if (!bundle) return null;
    setLoading(true);
    setError('');
    try {
      const [pkgRes, jobRows] = await Promise.all([
        getProjectPackagePreview(session.token, bundle.project.id),
        listProjectJobs(session.token, bundle.project.id),
      ]);
      setPreview(pkgRes);
      setJobs(jobRows);
      if (pkgRes.files.length > 0 && !pkgRes.files.some((f) => f.path === selectedFilePath)) {
        setSelectedFilePath(pkgRes.files[0].path);
      }
      return pkgRes;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function applyConfiguration(): Promise<boolean> {
    if (!canEdit || !bundle || savingConfig) return false;
    setSavingConfig(true);
    setError('');
    setStatusMessage('');
    try {
      if (profileId && profileId !== bundle.profile.id) {
        await updateProjectProfile(session.token, bundle.project.id, profileId);
      }
      await updateProjectSettings(session.token, bundle.project.id, settingsDraft);
      await refreshPreview();
      onRefreshBundle();
      setStatusMessage('Packaging configuration saved and preview refreshed.');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleRunFullPackaging() {
    if (!bundle || runningPipeline) return;
    setRunningPipeline(true);
    setError('');
    setStatusMessage('');
    setRecordedJob(null);
    setZipExported(null);

    try {
      if (canEdit && configDirty) {
        const applied = await applyConfiguration();
        if (!applied) {
          setRunningPipeline(false);
          return;
        }
      }

      setActiveStageIdx(0);
      const latestPreview = await getProjectPackagePreview(session.token, bundle.project.id);
      setPreview(latestPreview);

      if (!latestPreview.validation.valid) {
        setActiveStageIdx(0);
        setError(
          `Packaging blocked at Step 01 (Validation): ${latestPreview.validation.errors[0]?.message ?? 'Manifest has validation errors.'}`
        );
        return;
      }

      setActiveStageIdx(1);
      setActiveStageIdx(2);
      if (!latestPreview.conformance.architectureCompliant) {
        const failedCheck = latestPreview.conformance.checks.find((c) => !c.passed);
        setError(
          `Packaging blocked at Step 03 (Conformance): ${failedCheck ? `${failedCheck.id} — ${failedCheck.name}` : 'Architecture check failed.'}`
        );
        return;
      }

      setActiveStageIdx(3);
      setActiveStageIdx(4);

      let jobResult: GenerationJob | null = null;
      if (canEdit && recordJob) {
        setActiveStageIdx(5);
        jobResult = await triggerGenerationJob(
          session.token,
          bundle.project.id,
          latestPreview.manifestVersion,
          latestPreview.manifestSha256
        );
        setRecordedJob(jobResult);
        setJobs(await listProjectJobs(session.token, bundle.project.id));
      }

      setActiveStageIdx(6);
      const filename = jobResult
        ? `${bundle.project.id}-${jobResult.id.slice(0, 8)}-standalone-app.zip`
        : `${bundle.project.id}-standalone-app.zip`;
      const blob = jobResult
        ? await exportJobZip(session.token, jobResult.id)
        : await exportProjectZip(session.token, bundle.project.id);

      triggerBlobDownload(blob, filename);
      setZipExported({ filename, exportedAt: new Date().toLocaleTimeString() });
      setStatusMessage(
        `Packaged ${latestPreview.totalFiles} files (${formatBytes(latestPreview.totalBytes)}) into ${filename}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningPipeline(false);
    }
  }

  async function handleDownloadRecordedJob(job: GenerationJob) {
    if (!bundle) return;
    setError('');
    try {
      const filename = `${bundle.project.id}-${job.id.slice(0, 8)}-standalone-app.zip`;
      const blob = await exportJobZip(session.token, job.id);
      triggerBlobDownload(blob, filename);
      setZipExported({ filename, exportedAt: new Date().toLocaleTimeString() });
      setStatusMessage(`Downloaded archived package ${filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCopyFileContent() {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopiedPath(selectedFile.path);
      setTimeout(() => setCopiedPath(''), 1600);
    } catch {
      // Clipboard API may be blocked in unprivileged iframe contexts
    }
  }

  const passedChecksCount = preview?.conformance.checks.filter((c) => c.passed).length ?? 0;
  const totalChecksCount = preview?.conformance.checks.length ?? 0;
  const readyToPackage = Boolean(preview?.validation.valid && preview?.conformance.architectureCompliant);

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Application Packaging Pipeline</h1>
          <div className="meta-line">
            <span>{bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="mono">{preview?.profile.id ?? bundle.profile.id}</span>
            <span aria-hidden="true">·</span>
            <span>{settingsDraft.databaseProvider}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{preview ? `${preview.totalFiles} files` : 'Loading...'}</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="secondary"
            disabled={loading || runningPipeline}
            onClick={() => void refreshPreview()}
          >
            {loading ? 'Refreshing...' : 'Refresh Preview'}
          </button>
          <button
            type="button"
            disabled={runningPipeline || loading || !readyToPackage}
            onClick={() => void handleRunFullPackaging()}
          >
            {runningPipeline ? 'Packaging App...' : 'Run Packaging & Export (.zip)'}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="error-text">{error}</p>}
      {statusMessage && <p role="status" className="success-text">{statusMessage}</p>}

      {/* Packaging Configuration Strip */}
      <section className="surface" aria-label="Target packaging configuration">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 14, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Target Packaging Configuration</h2>
            <div className="meta-line">
              <span>Select architecture profile, database provider, and target layers before packaging.</span>
            </div>
          </div>
          {canEdit && configDirty && (
            <button
              type="button"
              className="secondary"
              disabled={savingConfig || runningPipeline}
              onClick={() => void applyConfiguration()}
            >
              {savingConfig ? 'Applying...' : 'Apply Config'}
            </button>
          )}
        </div>

        <div className="form-row">
          <label>
            Architecture Profile
            <select
              disabled={!canEdit || runningPipeline}
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.applicationArchitecture} · {p.deploymentTopology} ({p.codeOrganization})
                </option>
              ))}
              {profiles.length === 0 && (
                <option value={bundle.profile.id}>{bundle.profile.id}</option>
              )}
            </select>
          </label>

          <label>
            Database Provider
            <select
              disabled={!canEdit || runningPipeline}
              value={settingsDraft.databaseProvider}
              onChange={(e) =>
                setSettingsDraft((s) => ({
                  ...s,
                  databaseProvider: e.target.value as ProjectSettings['databaseProvider'],
                }))
              }
            >
              <option value="PostgreSQL">PostgreSQL</option>
              <option value="SqlServer">SQL Server</option>
              <option value="SQLite">SQLite</option>
            </select>
          </label>

          <label>
            Build Configuration
            <select
              disabled={!canEdit || runningPipeline}
              value={settingsDraft.buildConfiguration}
              onChange={(e) =>
                setSettingsDraft((s) => ({
                  ...s,
                  buildConfiguration: e.target.value as ProjectSettings['buildConfiguration'],
                }))
              }
            >
              <option value="Release">Release</option>
              <option value="Debug">Debug</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 24, marginTop: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              disabled={!canEdit || runningPipeline}
              checked={settingsDraft.generateBackend}
              onChange={(e) => setSettingsDraft((s) => ({ ...s, generateBackend: e.target.checked }))}
            />
            Include .NET Backend + Elsa Workflows
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              disabled={!canEdit || runningPipeline}
              checked={settingsDraft.generateFrontend}
              onChange={(e) => setSettingsDraft((s) => ({ ...s, generateFrontend: e.target.checked }))}
            />
            Include React + Vite Frontend
          </label>
          {canEdit && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={runningPipeline}
                checked={recordJob}
                onChange={(e) => setRecordJob(e.target.checked)}
              />
              Record Immutable Generation Job
            </label>
          )}
        </div>
      </section>

      {/* KPI Strip */}
      <div className="kpi-strip">
        <div className="kpi-cell">
          <div className="kpi-label">Package Readiness</div>
          <div className={`kpi-value ${readyToPackage ? 'status-pass' : 'status-fail'}`}>
            {preview ? (readyToPackage ? 'Ready' : 'Blocked') : '...'}
          </div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-label">Architecture Gates</div>
          <div className="kpi-value tabular">
            {preview ? `${passedChecksCount} / ${totalChecksCount}` : '...'}
          </div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-label">Standalone Assets</div>
          <div className="kpi-value tabular">
            {preview ? `${preview.totalFiles} files` : '...'}
          </div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-label">Archive Source Size</div>
          <div className="kpi-value tabular">
            {preview ? formatBytes(preview.totalBytes) : '...'}
          </div>
        </div>
      </div>

      {/* 7-Stage Pipeline Table */}
      <section className="surface" aria-label="7-stage packaging workflow">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 14, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Packaging Pipeline Stages</h2>
            <div className="meta-line">
              <span className="mono">IR {preview?.ir.irDigest.slice(0, 12) ?? bundle.ir.irDigest.slice(0, 12)}</span>
              <span aria-hidden="true">·</span>
              <span className="mono">Plan {preview?.plan.planDigest.slice(0, 12) ?? '...'}</span>
            </div>
          </div>
          {!readyToPackage && preview && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary" onClick={() => onOpenSection('schema')}>
                Inspect Schema
              </button>
              <button type="button" className="secondary" onClick={() => onOpenSection('flow')}>
                Inspect Flows
              </button>
            </div>
          )}
        </div>

        <table>
          <thead>
            <tr>
              <th style={{ width: 64 }}>Stage</th>
              <th>Workflow Step</th>
              <th>Compiler / Adapter</th>
              <th>Output Summary</th>
              <th style={{ width: 150 }}>Gate Status</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((stage) => (
              <tr key={stage.number}>
                <td className="mono tabular" style={{ fontWeight: 700, color: 'var(--text-muted)' }}>
                  {stage.number}
                </td>
                <td style={{ fontWeight: 600 }}>{stage.title}</td>
                <td className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {stage.adapter}
                </td>
                <td style={{ color: 'var(--text-secondary)' }}>{stage.detail}</td>
                <td className={statusClass(stage.status)} style={{ fontWeight: 600 }}>
                  {statusLabel(stage.status)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {preview && (preview.validation.errors.length > 0 || preview.validation.warnings.length > 0) && (
          <>
            <hr className="divider" />
            <div style={{ display: 'grid', gap: 6 }}>
              {preview.validation.errors.map((issue, idx) => (
                <div key={`err-${idx}`} className="error-text">
                  Error [{issue.code}] {issue.path}: {issue.message}
                </div>
              ))}
              {preview.validation.warnings.slice(0, 5).map((issue, idx) => (
                <div key={`warn-${idx}`} className="status-warn" style={{ fontSize: 12 }}>
                  Warning [{issue.code}] {issue.path}: {issue.message}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Architecture Conformance Gate */}
      {preview && (
        <section className="surface" aria-label="Architecture conformance checks">
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>
            Architecture Conformance Gate ({preview.profile.applicationArchitecture} · {preview.profile.deploymentTopology})
          </h2>
          <table>
            <thead>
              <tr>
                <th style={{ width: 110 }}>Rule</th>
                <th style={{ width: 170 }}>Layer</th>
                <th>Requirement</th>
                <th style={{ width: 100 }}>Result</th>
              </tr>
            </thead>
            <tbody>
              {preview.conformance.checks.map((check) => (
                <tr key={check.id}>
                  <td className="mono">{check.id}</td>
                  <td className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {check.layer}
                  </td>
                  <td>{check.name}</td>
                  <td className={check.passed ? 'status-pass' : 'status-fail'}>
                    {check.passed ? 'Passed' : 'Failed'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Package Contents & Source Inspector */}
      {preview && (
        <section className="surface" aria-label="Standalone package file explorer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 14, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>Package Contents Inspector</h2>
              <div className="meta-line">
                <span>Deterministic standalone repository layout included inside {bundle.project.id}-standalone-app.zip</span>
              </div>
            </div>
            <div style={{ width: 260 }}>
              <input
                aria-label="Filter package files"
                placeholder="Filter file path or layer..."
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="segmented" style={{ marginBottom: 16 }}>
            {CATEGORY_LABELS.map((cat) => {
              const count = cat.id === 'all' ? preview.totalFiles : preview.categoryCounts[cat.id];
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={categoryFilter === cat.id ? 'active' : ''}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="packaging-explorer-grid">
            <div className="packaging-file-list">
              <table>
                <thead>
                  <tr>
                    <th>File Path</th>
                    <th style={{ width: 110 }}>Ownership</th>
                    <th className="num-col" style={{ width: 84 }}>Size</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.length === 0 ? (
                    <tr>
                      <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                        No packaged files match your current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredFiles.map((file) => {
                      const active = selectedFile?.path === file.path;
                      return (
                        <tr
                          key={file.path}
                          style={{
                            cursor: 'pointer',
                            background: active ? 'var(--accent-soft)' : undefined,
                          }}
                          onClick={() => setSelectedFilePath(file.path)}
                        >
                          <td className="mono" style={{ fontSize: 12, fontWeight: active ? 600 : 400, wordBreak: 'break-all' }}>
                            {file.path}
                          </td>
                          <td className={`ownership-text ownership-${file.ownership}`}>
                            {file.ownership}
                          </td>
                          <td className="num-col" style={{ fontSize: 12 }}>
                            {formatBytes(file.sizeBytes)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="packaging-code-pane">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="mono" style={{ fontSize: 12, fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {selectedFile ? selectedFile.path : 'Select a file'}
                  </div>
                  {selectedFile && (
                    <div className="meta-line" style={{ marginTop: 2 }}>
                      <span>{selectedFile.layer}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedFile.ownership}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular">{formatBytes(selectedFile.sizeBytes)}</span>
                    </div>
                  )}
                </div>
                {selectedFile && (
                  <button type="button" className="secondary" onClick={() => void handleCopyFileContent()}>
                    {copiedPath === selectedFile.path ? 'Copied' : 'Copy Source'}
                  </button>
                )}
              </div>
              <pre className="code-block" style={{ maxHeight: 420 }}>
                {selectedFile ? selectedFile.content : 'Select a file from the package contents list to inspect generated code.'}
              </pre>
            </div>
          </div>
        </section>
      )}

      {/* Recent Packaged Job Snapshots */}
      <section className="surface" aria-label="Recorded generation jobs for ZIP export">
        <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Recorded Package Snapshots ({jobs.length})</h2>
        {jobs.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No persisted generation jobs yet. Run packaging with "Record Immutable Generation Job" enabled to archive immutable build snapshots.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Manifest Version</th>
                <th>Status</th>
                <th className="num-col">Artifacts</th>
                <th>Created</th>
                <th style={{ width: 150 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {jobs.slice(0, 6).map((job) => (
                <tr key={job.id}>
                  <td className="mono" style={{ fontSize: 12 }}>{job.id.slice(0, 12)}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{job.manifestVersion}</td>
                  <td className={job.status === 'Completed' ? 'status-pass' : ''}>{job.status}</td>
                  <td className="num-col">{job.artifactRefs.length}</td>
                  <td className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {job.createdAt ? new Date(job.createdAt).toLocaleString() : '—'}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={() => void handleDownloadRecordedJob(job)}
                    >
                      Download .zip
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
