import React, { useEffect, useState } from 'react';
import { getCodegenBundle } from '../session-api';
import type { CodegenBundle, ManifestBundle, Session } from '../session-api';
import { ImpactPanel } from './ImpactPanel';

interface VisualizationViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onJumpToCodegen: (artifactTab?: string, line?: number) => void;
}

export function VisualizationView({ session, bundle, onJumpToCodegen }: VisualizationViewProps) {
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [selectedImpactNode, setSelectedImpactNode] = useState<string | undefined>(undefined);
  const [codegen, setCodegen] = useState<CodegenBundle | null>(null);
  const [selectedFeatureId, setSelectedFeatureId] = useState<string>('');

  useEffect(() => {
    if (!bundle) return;
    const ctrl = new AbortController();
    getCodegenBundle(session.token, bundle.project.id, ctrl.signal)
      .then((cg) => {
        if (!ctrl.signal.aborted) {
          setCodegen(cg);
          setSelectedFeatureId(cg.sequenceDiagrams[0]?.featureId ?? '');
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [bundle, session.token]);

  if (!bundle) {
    return <div className="surface">Select a project from Overview to inspect its ERD, workflows, and execution graphs.</div>;
  }

  const { manifest, ir, executionGraph } = bundle;
  const entities = manifest.entities;
  const relationships = manifest.relationships ?? [];
  const workflows = manifest.workflows ?? [];

  // Deterministic SVG ERD layout
  const cardWidth = 240;
  const colGap = 110;
  const rowGap = 60;
  const cols = Math.max(1, Math.min(3, entities.length));
  const positions = new Map<string, { x: number; y: number; h: number }>();

  entities.forEach((ent, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const h = 46 + ent.fields.length * 22;
    positions.set(ent.name, {
      x: 24 + col * (cardWidth + colGap),
      y: 24 + row * (220 + rowGap),
      h,
    });
  });

  const svgWidth = Math.max(640, cols * (cardWidth + colGap) + 40);
  const rows = Math.max(1, Math.ceil(entities.length / cols));
  const svgHeight = Math.max(280, rows * (220 + rowGap) + 40);

  const inspectedEntity = entities.find((e) => e.name === (selectedEntity || entities[0]?.name));

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Visualization & Execution Graphs</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{entities.length} entities</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{relationships.length} relationships</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{executionGraph.featureCount} execution graphs</span>
          </div>
        </div>
        <button className="secondary" onClick={() => onJumpToCodegen()}>
          Open Generated Artifacts
        </button>
      </div>

      {/* P6 Entity-Relationship Diagram */}
      <section className="surface">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Entity-Relationship Diagram (ERD)</h2>
            <div className="meta-line">Click any entity node to inspect columns, constraints, and impact targets.</div>
          </div>
        </div>

        <div className="erd-canvas">
          <svg width={svgWidth} height={svgHeight} viewBox={`0 0 ${svgWidth} ${svgHeight}`} role="img" aria-label="Entity Relationship Diagram">
            <defs>
              <marker id="erd-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#1d4ed8" />
              </marker>
            </defs>

            {relationships.map((rel) => {
              const from = positions.get(rel.from);
              const to = positions.get(rel.to);
              if (!from || !to) return null;
              const x1 = from.x + cardWidth;
              const y1 = from.y + 32;
              const x2 = to.x;
              const y2 = to.y + 32;
              const midX = (x1 + x2) / 2;
              return (
                <g key={rel.name}>
                  <path
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#1d4ed8"
                    strokeWidth={1.75}
                    markerEnd="url(#erd-arrow)"
                  />
                  <rect x={midX - 48} y={(y1 + y2) / 2 - 11} width={96} height={22} rx={4} fill="#ffffff" stroke="#cbd5e1" />
                  <text
                    x={midX}
                    y={(y1 + y2) / 2 + 4}
                    textAnchor="middle"
                    fontSize={11}
                    fontFamily="JetBrains Mono, monospace"
                    fill="#0f172a"
                  >
                    {rel.cardinality}
                  </text>
                </g>
              );
            })}

            {entities.map((ent) => {
              const pos = positions.get(ent.name)!;
              const active = inspectedEntity?.name === ent.name;
              return (
                <g
                  key={ent.name}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setSelectedEntity(ent.name);
                    setSelectedImpactNode(`entity:${ent.name}`);
                  }}
                >
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={cardWidth}
                    height={pos.h}
                    rx={8}
                    fill="#ffffff"
                    stroke={active ? '#1d4ed8' : '#cbd5e1'}
                    strokeWidth={active ? 2 : 1}
                  />
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={cardWidth}
                    height={32}
                    rx={8}
                    fill={active ? '#eff6ff' : '#f1f5f9'}
                  />
                  <text
                    x={pos.x + 12}
                    y={pos.y + 20}
                    fontSize={13}
                    fontWeight={700}
                    fontFamily="Plus Jakarta Sans, sans-serif"
                    fill="#0f172a"
                  >
                    {ent.name}
                  </text>
                  {ent.fields.map((f, fIdx) => (
                    <text
                      key={f.name}
                      x={pos.x + 12}
                      y={pos.y + 52 + fIdx * 22}
                      fontSize={11.5}
                      fontFamily="JetBrains Mono, monospace"
                      fill="#334155"
                    >
                      {f.name}: {f.type}{f.required ? '' : '?'}
                    </text>
                  ))}
                </g>
              );
            })}
          </svg>
        </div>

        {inspectedEntity && (
          <div style={{ marginTop: 14 }}>
            <div className="meta-line">
              <strong>Selected Entity: {inspectedEntity.name}</strong>
              <span aria-hidden="true">·</span>
              <span>Target C#: <code className="mono">{inspectedEntity.name}.cs</code></span>
              <span aria-hidden="true">·</span>
              <span>Target Table: <code className="mono">{inspectedEntity.name.toLowerCase()}</code></span>
            </div>
          </div>
        )}
      </section>

      {/* Workflow State Machine */}
      {workflows.length > 0 && (
        <section className="surface">
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Workflow State Diagrams</h2>
          {workflows.map((wf) => (
            <div key={wf.id} style={{ marginBottom: 16 }}>
              <div className="meta-line" style={{ marginBottom: 10 }}>
                <strong>{wf.name}</strong>
                <span aria-hidden="true">·</span>
                <span className="mono">{wf.entityId}.{wf.stateField}</span>
                <span aria-hidden="true">·</span>
                <span>Initial: {wf.initialStateId}</span>
              </div>
              <div className="erd-canvas">
                <svg width={Math.max(540, wf.states.length * 200)} height={110} role="img" aria-label={`Workflow ${wf.name}`}>
                  <defs>
                    <marker id="wf-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M0,0 L8,4 L0,8 z" fill="#475569" />
                    </marker>
                  </defs>
                  {wf.states.map((st, idx) => {
                    const x = 20 + idx * 200;
                    const y = 30;
                    return (
                      <g key={st.id}>
                        <rect
                          x={x}
                          y={y}
                          width={140}
                          height={46}
                          rx={8}
                          fill={st.terminal ? '#fef2f2' : st.id === wf.initialStateId ? '#eff6ff' : '#ffffff'}
                          stroke={st.terminal ? '#dc2626' : st.id === wf.initialStateId ? '#1d4ed8' : '#cbd5e1'}
                          strokeWidth={1.5}
                        />
                        <text x={x + 70} y={y + 22} textAnchor="middle" fontSize={13} fontWeight={600} fill="#0f172a">
                          {st.id}
                        </text>
                        <text x={x + 70} y={y + 38} textAnchor="middle" fontSize={10.5} fill="#64748b">
                          {st.terminal ? 'Terminal' : st.id === wf.initialStateId ? 'Initial' : 'Active'}
                        </text>
                        {idx < wf.states.length - 1 && (
                          <line x1={x + 140} y1={y + 23} x2={x + 196} y2={y + 23} stroke="#475569" strokeWidth={1.5} markerEnd="url(#wf-arrow)" />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* EX Execution Graph & Resilience Analysis */}
      <section className="surface">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Execution Graph, Cycle Validation & Async Boundaries</h2>
            <div className="meta-line">
              <span className={(executionGraph.cycleCount ?? 0) === 0 ? 'status-pass' : 'status-fail'}>
                {(executionGraph.cycleCount ?? 0) === 0 ? 'DAG Acyclic (0 cycles)' : `${executionGraph.cycleCount} Dependency Cycles`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular">{executionGraph.reusableRegistryCount ?? 0} reusable features</span>
              <span aria-hidden="true">·</span>
              <span className="tabular">{executionGraph.asyncFeatureCount} async/outbox boundaries</span>
            </div>
          </div>
        </div>
        {executionGraph.graphs.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>No feature execution graphs declared in this project.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th>Pipeline Steps</th>
                <th>Async / Resilience</th>
                <th>Outbox</th>
              </tr>
            </thead>
            <tbody>
              {executionGraph.graphs.map((g) => (
                <tr key={g.featureId}>
                  <td>
                    <div className="mono">{g.featureId}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{g.api ? `${g.api.method} ${g.api.path}` : g.featureName}</div>
                  </td>
                  <td className="mono">{g.steps.map((s) => `${s.order}. ${s.raw}`).join('  ->  ')}</td>
                  <td>
                    {g.hasAsyncExternal
                      ? 'HttpClient Retry(3) + CircuitBreaker'
                      : 'Synchronous'}
                  </td>
                  <td>{g.hasOutboxBackground ? 'Transactional Outbox' : 'None'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* V-03 / V-05 Business-to-Code Traceability Matrix */}
      <section className="surface">
        <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Business-to-Code Traceability & Impact Matrix</h2>
        {ir.traceability.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Add features to trace business rules and RBAC grants to generated source files.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th>Rules</th>
                <th>Grants</th>
                <th>Generated Source Targets</th>
              </tr>
            </thead>
            <tbody>
              {ir.traceability.map((tr) => {
                const sym = codegen?.symbolIndex.find((s) => s.id === tr.featureId);
                return (
                  <tr key={tr.featureId}>
                    <td>
                      <div className="mono">{tr.featureId}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tr.apiEndpoint || tr.implementation}</div>
                    </td>
                    <td className="mono">{tr.rules.join(', ') || '-'}</td>
                    <td>{tr.rolesAllowed.join(', ') || 'Inherits default'}</td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {sym
                        ? sym.targets.map((tgt, idx) => (
                            <button
                              key={idx}
                              className="secondary"
                              style={{ padding: '2px 8px', fontSize: 11, marginRight: 6, marginBottom: 4 }}
                              onClick={() => onJumpToCodegen(tgt.artifact, tgt.line)}
                            >
                              {tgt.file}:{tgt.line}
                            </button>
                          ))
                        : tr.targets.join(' · ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* V-04 Sequence Diagram & V-01 Symbol Source Spans */}
      {codegen && (
        <div className="grid-2">
          <section className="surface">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16 }}>Sequence Diagram (Mermaid)</h2>
              {codegen.sequenceDiagrams.length > 0 && (
                <select
                  aria-label="Sequence Feature"
                  value={selectedFeatureId}
                  onChange={(e) => setSelectedFeatureId(e.target.value)}
                  style={{ width: 220 }}
                >
                  {codegen.sequenceDiagrams.map((sd) => (
                    <option key={sd.featureId} value={sd.featureId}>
                      {sd.featureId}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {codegen.sequenceDiagrams.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>Add features to emit Mermaid sequence diagrams.</p>
            ) : (
              <pre className="code-block" style={{ maxHeight: 280 }}>
                {codegen.sequenceDiagrams.find((s) => s.featureId === selectedFeatureId)?.mermaid ??
                  codegen.sequenceDiagrams[0]?.mermaid}
              </pre>
            )}
          </section>

          <section className="surface">
            <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Roslyn / TypeScript Symbol Source Spans</h2>
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Kind</th>
                  <th>Jump to Artifact</th>
                </tr>
              </thead>
              <tbody>
                {codegen.symbolIndex.map((sym) => (
                  <tr key={`${sym.symbolKind}-${sym.id}`}>
                    <td className="mono">{sym.id}</td>
                    <td>{sym.symbolKind}</td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {sym.targets.map((t, i) => (
                          <button
                            key={i}
                            className="secondary"
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => onJumpToCodegen(t.artifact, t.line)}
                          >
                            {t.artifact} L{t.line}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {codegen && (
        <ImpactPanel
          session={session}
          projectId={bundle.project.id}
          codegen={codegen}
          selectedNodeId={selectedImpactNode}
          onSelectNodeId={setSelectedImpactNode}
          onJumpToCodegen={onJumpToCodegen}
        />
      )}
    </div>
  );
}
