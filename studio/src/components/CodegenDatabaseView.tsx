import React, { useEffect, useState } from 'react';
import {
  artifactDownload,
  getCodegenBundle,
  listProjectJobs,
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
}

type CodeTab =
  | 'sql'
  | 'seed'
  | 'csharp-models'
  | 'csharp-db'
  | 'csharp-api'
  | 'csharp-scaffolding'
  | 'csharp-extensions'
  | 'openapi'
  | 'ts-models'
  | 'ts-client'
  | 'refine'
  | 'react-pages'
  | 'plan'
  | 'jobs';

export function CodegenDatabaseView({ session, bundle, onSignOut, initialTab }: CodegenDatabaseViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const [tab, setTab] = useState<CodeTab>((initialTab as CodeTab) || 'sql');
  const [codegen, setCodegen] = useState<CodegenBundle | null>(null);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [jobMessage, setJobMessage] = useState('');

  useEffect(() => {
    if (initialTab) setTab(initialTab as CodeTab);
  }, [initialTab]);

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
    return <div className="surface">Select a project from Overview to inspect generated SQL, C#, TypeScript, and build plans.</div>;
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

  async function handleDownloadArtifact(jobId: string, artifactId: string, relPath: string) {
    try {
      const blob = await artifactDownload(session.token, jobId, artifactId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = relPath.split('/').pop() || 'artifact';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        openapi: codegen.artifacts.openApiJson,
        'ts-models': codegen.artifacts.typescriptModels,
        'ts-client': codegen.artifacts.typescriptClient,
        refine: codegen.artifacts.refineResources,
        'react-pages': codegen.artifacts.reactPages,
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
        {canEdit && (
          <button disabled={generating} onClick={handleRunGeneration}>
            {generating ? 'Generating...' : 'Run Generation Job'}
          </button>
        )}
      </div>

      {error && <p role="alert" className="error-text">{error}</p>}
      {jobMessage && <p role="status" className="success-text">{jobMessage}</p>}

      <div>
        <div className="segmented" role="tablist" aria-label="Generated output tabs">
          <button className={tab === 'sql' ? 'active' : ''} onClick={() => setTab('sql')}>SQL DDL</button>
          <button className={tab === 'seed' ? 'active' : ''} onClick={() => setTab('seed')}>Seed SQL</button>
          <button className={tab === 'csharp-models' ? 'active' : ''} onClick={() => setTab('csharp-models')}>C# Domain</button>
          <button className={tab === 'csharp-db' ? 'active' : ''} onClick={() => setTab('csharp-db')}>EF DbContext</button>
          <button className={tab === 'csharp-api' ? 'active' : ''} onClick={() => setTab('csharp-api')}>Minimal API & Workflow</button>
          <button className={tab === 'csharp-scaffolding' ? 'active' : ''} onClick={() => setTab('csharp-scaffolding')}>CleanArch .slnx</button>
          <button className={tab === 'csharp-extensions' ? 'active' : ''} onClick={() => setTab('csharp-extensions')}>Custom Extensions</button>
          <button className={tab === 'openapi' ? 'active' : ''} onClick={() => setTab('openapi')}>OpenAPI 3.0</button>
          <button className={tab === 'ts-models' ? 'active' : ''} onClick={() => setTab('ts-models')}>TS Models</button>
          <button className={tab === 'ts-client' ? 'active' : ''} onClick={() => setTab('ts-client')}>TS API Client</button>
          <button className={tab === 'refine' ? 'active' : ''} onClick={() => setTab('refine')}>Refine Resources</button>
          <button className={tab === 'react-pages' ? 'active' : ''} onClick={() => setTab('react-pages')}>React CRUD Pages</button>
          <button className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}>Plan & Conformance</button>
          <button className={tab === 'jobs' ? 'active' : ''} onClick={() => setTab('jobs')}>Jobs ({jobs.length})</button>
        </div>
      </div>

      {loading ? (
        <div className="surface">Compiling artifacts...</div>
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
                      <td>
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
              <span>Read-only generated output</span>
            </span>
          </div>
          <pre className="code-block">{activeSource}</pre>
        </section>
      )}
    </div>
  );
}
