import React, { useEffect, useState } from 'react';
import { getProjectImpact, getSourceAtRevision, listRevisions } from '../session-api';
import type {
  CodegenBundle,
  ImpactSet,
  ProjectRevision,
  Session,
  SourceAtResponse,
} from '../session-api';

interface ImpactPanelProps {
  session: Session;
  projectId: string;
  codegen: CodegenBundle;
  selectedNodeId?: string;
  onSelectNodeId?: (nodeId: string) => void;
  onJumpToCodegen: (artifactTab?: string, line?: number) => void;
}

export function ImpactPanel({
  session,
  projectId,
  codegen,
  selectedNodeId,
  onSelectNodeId,
  onJumpToCodegen,
}: ImpactPanelProps) {
  const nodes = codegen.impactGraph?.nodes ?? [];
  const defaultNodeId = nodes[0]?.id ?? '';
  const [activeNodeId, setActiveNodeId] = useState<string>(selectedNodeId || defaultNodeId);
  const [panelTab, setPanelTab] = useState<'impact' | 'source'>('impact');
  const [impact, setImpact] = useState<ImpactSet | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [impactError, setImpactError] = useState('');

  const [revisions, setRevisions] = useState<ProjectRevision[]>([]);
  const [selectedSha, setSelectedSha] = useState<string>('current');
  const [selectedFile, setSelectedFile] = useState<string>(() => codegen.sourceTree[0]?.path ?? '');
  const [sourceResult, setSourceResult] = useState<SourceAtResponse | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);

  useEffect(() => {
    if (selectedNodeId) setActiveNodeId(selectedNodeId);
    else if (!activeNodeId && defaultNodeId) setActiveNodeId(defaultNodeId);
  }, [selectedNodeId, defaultNodeId, activeNodeId]);

  useEffect(() => {
    if (!projectId || !activeNodeId) {
      setImpact(null);
      return;
    }
    const ctrl = new AbortController();
    setLoadingImpact(true);
    setImpactError('');
    getProjectImpact(session.token, projectId, activeNodeId, 6, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setImpact(res);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setImpactError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingImpact(false);
      });
    return () => ctrl.abort();
  }, [session.token, projectId, activeNodeId]);

  useEffect(() => {
    if (!projectId) return;
    const ctrl = new AbortController();
    listRevisions(session.token, projectId, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setRevisions(rows);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [session.token, projectId]);

  useEffect(() => {
    if (panelTab !== 'source' || !projectId || !selectedFile) return;
    const ctrl = new AbortController();
    setLoadingSource(true);
    getSourceAtRevision(session.token, projectId, selectedFile, selectedSha, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setSourceResult(res);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          setSourceResult({
            available: false,
            stale: true,
            sha: selectedSha,
            file: selectedFile,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingSource(false);
      });
    return () => ctrl.abort();
  }, [panelTab, session.token, projectId, selectedFile, selectedSha]);

  return (
    <section className="surface" data-impact-panel="true">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Impact Analysis & Revision Source Inspector</h2>
          <div className="meta-line">
            <span>Cycle-safe dependency traversal</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{codegen.tsIndex?.symbols.length ?? 0} TypeScript AST symbols</span>
            <span aria-hidden="true">·</span>
            <span className="mono">{codegen.impactGraph?.revisionSha.slice(0, 12) ?? 'working'}</span>
          </div>
        </div>
        <div className="segmented" role="tablist" aria-label="Impact Inspector Tabs">
          <button className={panelTab === 'impact' ? 'active' : ''} onClick={() => setPanelTab('impact')}>
            Impact ({impact?.totalAffected ?? 0})
          </button>
          <button className={panelTab === 'source' ? 'active' : ''} onClick={() => setPanelTab('source')}>
            Source at SHA
          </button>
        </div>
      </div>

      {panelTab === 'impact' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
            <label style={{ minWidth: 280, flex: 1 }}>
              Root Node (Rule, Entity, Feature, Workflow, Flow)
              <select
                aria-label="Impact Root Node"
                value={activeNodeId}
                onChange={(e) => {
                  setActiveNodeId(e.target.value);
                  onSelectNodeId?.(e.target.value);
                }}
              >
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.kind}] {n.label} ({n.id})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {impactError && <p role="alert" className="error-text">{impactError}</p>}
          {loadingImpact ? (
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>Computing reverse dependency paths...</p>
          ) : !impact || impact.items.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>No downstream impacted nodes found for {activeNodeId}.</p>
          ) : (
            <>
              {impact.truncated && (
                <div className="meta-line" style={{ color: 'var(--status-warn)' }}>
                  Traversal depth/node limit reached — showing first {impact.items.length} impacted targets.
                </div>
              )}
              <table>
                <thead>
                  <tr>
                    <th>Impacted Node</th>
                    <th className="num-col">Depth</th>
                    <th>Dependency Path</th>
                    <th>Jump to Source</th>
                  </tr>
                </thead>
                <tbody>
                  {impact.items.map((item) => (
                    <tr key={item.nodeId}>
                      <td>
                        <div className="mono">{item.nodeId}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.label}</div>
                      </td>
                      <td className="num-col">{item.depth}</td>
                      <td>
                        <div className="mono" style={{ fontSize: 11.5 }}>{item.path.join(' -> ')}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{item.reasons.join(' -> ')}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          <button
                            type="button"
                            className="secondary"
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => {
                              setActiveNodeId(item.nodeId);
                              onSelectNodeId?.(item.nodeId);
                            }}
                          >
                            Focus Node
                          </button>
                          {item.sourceRefs.map((ref, idx) => (
                            <button
                              key={idx}
                              type="button"
                              className="secondary"
                              style={{ padding: '2px 8px', fontSize: 11 }}
                              onClick={() => onJumpToCodegen(ref.artifact, ref.line)}
                            >
                              {ref.artifact} L{ref.line}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              Revision SHA
              <select aria-label="Revision SHA" value={selectedSha} onChange={(e) => setSelectedSha(e.target.value)}>
                <option value="current">Current Working Snapshot</option>
                {revisions.map((r) => (
                  <option key={r.id} value={r.digest}>
                    Rev #{r.revisionNumber} ({r.digest.slice(0, 12)}) — {r.summary}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Source File Path
              <select aria-label="Source File Path" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                {codegen.sourceTree.map((entry) => (
                  <option key={entry.path} value={entry.path}>
                    {entry.path}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {loadingSource ? (
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>Loading revision source...</p>
          ) : sourceResult && !sourceResult.available ? (
            <div role="alert" className="error-text">
              Unavailable at SHA {sourceResult.sha.slice(0, 12)}: {sourceResult.reason}
            </div>
          ) : sourceResult?.content ? (
            <pre className="code-block" style={{ maxHeight: 300 }}>{sourceResult.content}</pre>
          ) : null}
        </div>
      )}
    </section>
  );
}
