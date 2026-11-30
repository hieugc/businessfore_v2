import React, { useEffect, useRef, useState } from 'react';
import { ApiError, getGenerationJob, getArtifactJson, artifactDownload } from './session-api';
import type { Session, GenerationJob, ArtifactRef } from './session-api';

export function GenerationExplorer({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [id, setId] = useState('11111111-1111-1111-1111-111111111111');
  const [job, setJob] = useState<GenerationJob | null>(null);
  const [report, setReport] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      await action(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) {
        if (e instanceof ApiError && e.status === 401) onSignOut();
        else setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function load(event: React.FormEvent) {
    event.preventDefault();
    setJob(null);
    setReport('');
    void perform(async (signal) => {
      const data = await getGenerationJob(session.token, id.trim(), signal);
      if (!signal.aborted) setJob(data);
    });
  }

  function inspect(artifact: ArtifactRef) {
    if (!job) return;
    setReport('');
    void perform(async (signal) => {
      const data = await getArtifactJson(session.token, job.id, artifact.id, signal);
      if (!signal.aborted) setReport(JSON.stringify(data, null, 2));
    });
  }

  function download(artifact: ArtifactRef) {
    if (!job) return;
    void perform(async (signal) => {
      const blob = await artifactDownload(session.token, job.id, artifact.id, signal);
      if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = artifact.relativePath.split('/').pop() || 'artifact';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return (
    <section className="surface">
      <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Generation Job Explorer</h2>
      <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>
        Inspect immutable job artifacts and SHA-256 checksums scoped to the active workspace.
      </p>
      <form onSubmit={load} className="form-row">
        <label>
          Job ID
          <input value={id} onChange={(e) => setId(e.target.value)} required className="mono" />
        </label>
        <div>
          <button disabled={busy}>{busy ? 'Loading...' : 'Load Job'}</button>
        </div>
      </form>
      {error && <p role="alert" className="error-text" style={{ marginTop: 10 }}>{error}</p>}
      {job && (
        <div style={{ marginTop: 18 }}>
          <div className="meta-line" style={{ marginBottom: 12 }}>
            <strong>{job.projectId}</strong>
            <span aria-hidden="true">·</span>
            <span className="status-pass">{job.status}</span>
            <span aria-hidden="true">·</span>
            <span className="mono">Manifest {job.manifestVersion}</span>
            <span aria-hidden="true">·</span>
            <span className="mono">{job.manifestSha256.slice(0, 16)}...</span>
          </div>
          {job.artifactRefs.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No artifacts emitted for this job.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Path</th>
                  <th className="num-col">Size (bytes)</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {job.artifactRefs.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.kind}</td>
                    <td className="mono">{a.relativePath}</td>
                    <td className="num-col">{a.sizeBytes}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        {a.relativePath.endsWith('.json') && (
                          <button
                            className="secondary"
                            style={{ padding: '4px 10px' }}
                            disabled={busy || a.sizeBytes > 2 * 1024 * 1024}
                            onClick={() => inspect(a)}
                          >
                            Inspect JSON
                          </button>
                        )}
                        <button
                          className="secondary"
                          style={{ padding: '4px 10px' }}
                          disabled={busy}
                          onClick={() => download(a)}
                        >
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {report && <pre className="code-block" style={{ marginTop: 14 }}>{report}</pre>}
    </section>
  );
}
