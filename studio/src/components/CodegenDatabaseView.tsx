import React, { useEffect, useRef, useState } from 'react';
import {
  artifactDownload,
  exportJobZip,
  exportProjectZip,
  getCodegenBundle,
  listProjectJobs,
  triggerBlobDownload,
  triggerGenerationJob,
} from '../session-api';
import { GenerationExplorer } from '../GenerationExplorer';
import type {
  CodegenBundle,
  GenerationJob,
  ManifestBundle,
  Session,
} from '../session-api';

interface CodegenDatabaseViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onSignOut: () => void;
  initialTab?: string;
  initialLine?: number;
}

type CodeTab =
  | 'sql'
  | 'seed'
  | 'csharp-models'
  | 'csharp-db'
  | 'csharp-api'
  | 'csharp-scaffolding'
  | 'csharp-extensions'
  | 'elsa-json'
  | 'elsa-cs'
  | 'openapi'
  | 'ts-models'
  | 'ts-client'
  | 'refine'
  | 'react-pages'
  | 'source-tree'
  | 'plan'
  | 'jobs';

export function CodegenDatabaseView({ session, bundle, onSignOut, initialTab, initialLine }: CodegenDatabaseViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const [tab, setTab] = useState<CodeTab>((initialTab as CodeTab) || 'sql');
  const [highlightLine, setHighlightLine] = useState<number | undefined>(initialLine);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const [codegen, setCodegen] = useState<CodegenBundle | null>(null);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [jobMessage, setJobMessage] = useState('');

  useEffect(() => {
    if (initialTab) setTab(initialTab as CodeTab);
    setHighlightLine(initialLine);
  }, [initialTab, initialLine]);

  useEffect(() => {
    if (highlightLine && highlightRef.current) {
      highlightRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [highlightLine, tab, codegen]);

  useEffect(() => {
    if (!bundle) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    Promise.all([
      getCodegenBundle(session.token, bundle.project.id, ctrl.signal),
      listProjectJobs(session.token, bundle.project.id, ctrl.signal),
    ])
      .then(([cg, projectJobs]) => {
        if (!ctrl.signal.aborted) {
          setCodegen(cg);
          setJobs(projectJobs);
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [bundle, session.token]);

  if (!bundle) {
    return <div className="surface">Select a project from Overview to inspect generated SQL, C#, Elsa Workflows, TypeScript, and export ZIP packages.</div>;
  }

  async function handleRunGeneration() {
    if (!canEdit || !bundle || generating) return;
    setGenerating(true);
    setJobMessage('');
    setError('');
    try {
      const created = await triggerGenerationJob(
        session.token,
        bundle.project.id,
        bundle.manifestVersion,
        bundle.manifestSha256
      );
      setJobs(await listProjectJobs(session.token, bundle.project.id));
      setJobMessage(`Completed generation job ${created.id} (${created.artifactRefs.length} artifacts).`);
      setTab('jobs');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  }

  async function handleExportProjectZip() {
    if (!bundle || exporting) return;
    setExporting(true);
    setError('');
    setJobMessage('');
    try {
      const blob = await exportProjectZip(session.token, bundle.project.id);
      triggerBlobDownload(blob, `${bundle.project.id}-standalone-app.zip`);
      setJobMessage(`Downloaded ${bundle.project.id}-standalone-app.zip (.NET 9 + Elsa 3.x + React + Vite + SQL + Docker).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  async function handleExportJobZip(jobId: string) {
    if (!bundle) return;
    setError('');
    try {
      const blob = await exportJobZip(session.token, jobId);
      triggerBlobDownload(blob, `${bundle.project.id}-${jobId.slice(0, 8)}-standalone-app.zip`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDownloadArtifact(jobId: string, artifactId: string, relPath: string) {
    try {
      const blob = await artifactDownload(session.token, jobId, artifactId);
      triggerBlobDownload(blob, relPath.split('/').pop() || 'artifact');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const activeSource = codegen
    ? {
        sql: codegen.artifacts.sqlDdl,
        seed: codegen.artifacts.seedSql,
        'csharp-models': codegen.artifacts.csharpModels,
        'csharp-db': codegen.artifacts.csharpDbContext,
        'csharp-api': codegen.artifacts.csharpEndpoints,
        'csharp-scaffolding': codegen.artifacts.csharpScaffolding,
        'csharp-extensions': codegen.artifacts.csharpCustomExtensions,
        'elsa-json': codegen.artifacts.elsaDefinitionsJson,
        'elsa-cs': codegen.artifacts.elsaActivitiesCs,
        openapi: codegen.artifacts.openApiJson,
        'ts-models': codegen.artifacts.typescriptModels,
        'ts-client': codegen.artifacts.typescriptClient,
        refine: codegen.artifacts.refineResources,
        'react-pages': codegen.artifacts.reactPages,
        'source-tree': '',
        plan: codegen.artifacts.generationPlanJson,
        jobs: '',
      }[tab] ?? codegen.artifacts.sqlDdl
    : '';

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Codegen, Database & Architecture Plan</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span>Provider: {bundle.project.settings?.databaseProvider ?? 'PostgreSQL'}</span>
            {codegen && (
              <>
                <span aria-hidden="true">·</span>
                <span className="mono">Plan {codegen.plan.planDigest.slice(0, 12)}</span>
                <span aria-hidden="true">·</span>
                <span className={codegen.conformance.architectureCompliant ? 'status-pass' : 'status-fail'}>
                  {codegen.conformance.architectureCompliant ? 'Architecture Compliant' : 'Conformance Issue'}
                </span>
              </>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="secondary" disabled={exporting} onClick={handleExportProjectZip}>
            {exporting ? 'Packaging...' : 'Export Standalone App (.zip)'}
          </button>
          {canEdit && (
            <button disabled={generating} onClick={handleRunGeneration}>
              {generating ? 'Generating...' : 'Run Generation Job'}
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="error-text">{error}</p>}
      {jobMessage && <p role="status" className="success-text">{jobMessage}</p>}

      <div>
        <div className="segmented" role="tablist" aria-label="Generated output tabs">
          <button className={tab === 'sql' ? 'active' : ''} onClick={() => setTab('sql')}>SQL DDL</button>
          <button className={tab === 'seed' ? 'active' : ''} onClick={() => setTab('seed')}>Seed SQL</button>
          <button className={tab === 'csharp-models' ? 'active' : ''} onClick={() => setTab('csharp-models')}>C# Domain</button>
          <button className={tab === 'csharp-db' ? 'active' : ''} onClick={() => setTab('csharp-db')}>EF DbContext</button>
          <button className={tab === 'csharp-api' ? 'active' : ''} onClick={() => setTab('csharp-api')}>Minimal API & Flow</button>
          <button className={tab === 'elsa-json' ? 'active' : ''} onClick={() => setTab('elsa-json')}>Elsa 3.x JSON</button>
          <button className={tab === 'elsa-cs' ? 'active' : ''} onClick={() => setTab('elsa-cs')}>Elsa Activities</button>
          <button className={tab === 'csharp-scaffolding' ? 'active' : ''} onClick={() => setTab('csharp-scaffolding')}>CleanArch .slnx</button>
          <button className={tab === 'csharp-extensions' ? 'active' : ''} onClick={() => setTab('csharp-extensions')}>Custom Extensions</button>
          <button className={tab === 'openapi' ? 'active' : ''} onClick={() => setTab('openapi')}>OpenAPI 3.0</button>
          <button className={tab === 'ts-models' ? 'active' : ''} onClick={() => setTab('ts-models')}>TS Models</button>
          <button className={tab === 'ts-client' ? 'active' : ''} onClick={() => setTab('ts-client')}>TS API Client</button>
          <button className={tab === 'refine' ? 'active' : ''} onClick={() => setTab('refine')}>Refine Resources</button>
          <button className={tab === 'react-pages' ? 'active' : ''} onClick={() => setTab('react-pages')}>React CRUD Pages</button>
          <button className={tab === 'source-tree' ? 'active' : ''} onClick={() => setTab('source-tree')}>Source Tree ({codegen?.sourceTree.length ?? 0})</button>
          <button className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}>Plan & Conformance</button>
          <button className={tab === 'jobs' ? 'active' : ''} onClick={() => setTab('jobs')}>Jobs ({jobs.length})</button>
        </div>
      </div>

      {loading ? (
        <div className="surface">Compiling artifacts...</div>
      ) : tab === 'source-tree' && codegen ? (
        <section className="surface">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>Standalone Export Source Tree ({codegen.profile.id}@{codegen.profile.version})</h2>
              <div className="meta-line">
                <span>{codegen.profile.deploymentTopology}</span>
                <span aria-hidden="true">·</span>
                <span>{codegen.profile.applicationArchitecture}</span>
                <span aria-hidden="true">·</span>
                <span>{codegen.profile.codeOrganization}</span>
              </div>
            </div>
            <button className="secondary" disabled={exporting} onClick={handleExportProjectZip}>
              {exporting ? 'Packaging...' : 'Download .zip'}
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Relative File Path</th>
                <th>Layer</th>
                <th>Ownership</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {codegen.sourceTree.map((entry) => (
                <tr key={entry.path}>
                  <td className="mono">{entry.path}</td>
                  <td className="mono">{entry.layer}</td>
                  <td className={`ownership-text ownership-${entry.ownership}`}>{entry.ownership}</td>
                  <td>{entry.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : tab === 'plan' && codegen ? (
        <div className="grid-2">
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Deterministic GenerationPlan DAG</h2>
            <table>
              <thead>
                <tr>
                  <th className="num-col">#</th>
                  <th>Stage / Adapter</th>
                  <th>Ownership</th>
                  <th>Depends On</th>
                </tr>
              </thead>
              <tbody>
                {codegen.plan.stages.map((st) => (
                  <tr key={st.id}>
                    <td className="num-col">{st.order}</td>
                    <td>
                      <div className="mono">{st.id}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{st.adapter}</div>
                    </td>
                    <td className="mono">{st.ownership}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{st.dependsOn.join(', ') || 'root'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Architecture Conformance Report</h2>
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Layer</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {codegen.conformance.checks.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="mono">{c.id}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.name}</div>
                    </td>
                    <td className="mono">{c.layer}</td>
                    <td className={c.passed ? 'status-pass' : 'status-fail'}>{c.passed ? 'Pass' : 'Fail'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      ) : tab === 'jobs' ? (
        <div className="section-stack">
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Project Generation Jobs</h2>
            {jobs.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No generation jobs recorded yet for {bundle.project.id}. Click Run Generation Job above to emit immutable artifacts.
              </p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Status</th>
                    <th className="num-col">Artifacts</th>
                    <th>Manifest SHA-256</th>
                    <th>Download</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td className="mono">{j.id}</td>
                      <td className="status-pass">{j.status}</td>
                      <td className="num-col">{j.artifactRefs.length}</td>
                      <td className="mono">{j.manifestSha256.slice(0, 16)}...</td>
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="secondary"
                          style={{ padding: '4px 10px' }}
                          onClick={() => handleExportJobZip(j.id)}
                        >
                          Export .zip
                        </button>
                        {j.artifactRefs[0] && (
                          <button
                            className="secondary"
                            style={{ padding: '4px 10px' }}
                            onClick={() => handleDownloadArtifact(j.id, j.artifactRefs[0].id, j.artifactRefs[0].relativePath)}
                          >
                            Manifest
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <GenerationExplorer session={session} onSignOut={onSignOut} />
        </div>
      ) : (
        <section className="surface">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Generated Artifact Preview</h2>
            <span className="meta-line" style={{ marginTop: 0 }}>
              <span className="mono">{bundle.project.id}</span>
              <span aria-hidden="true">·</span>
              <span>{highlightLine ? `Highlighted Line ${highlightLine}` : 'Read-only generated output'}</span>
            </span>
          </div>
          <div className="code-block" style={{ padding: 0, overflow: 'auto', maxHeight: 540 }}>
            {activeSource.split('\n').map((lineText, idx) => {
              const lineNum = idx + 1;
              const isHighlighted = highlightLine === lineNum;
              return (
                <div
                  key={lineNum}
                  ref={isHighlighted ? highlightRef : undefined}
                  data-line={lineNum}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '52px 1fr',
                    padding: '1px 12px',
                    background: isHighlighted ? 'rgba(29, 78, 216, 0.28)' : 'transparent',
                    borderLeft: isHighlighted ? '3px solid #60a5fa' : '3px solid transparent',
                    whiteSpace: 'pre',
                  }}
                >
                  <span style={{ color: '#64748b', userSelect: 'none' }}>{lineNum}</span>
                  <span>{lineText || ' '}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
