import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCodegenBundle, runSimulation, saveProjectManifest } from '../session-api';
import type {
  BusinessFlowDef,
  BusinessManifest,
  CodegenBundle,
  FeatureDef,
  FlowEdgeDef,
  FlowNodeConfig,
  FlowNodeDef,
  FlowOperatorKind,
  ManifestBundle,
  Session,
  SimulationResponse,
} from '../session-api';

interface FlowBuilderViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onSaved: () => void;
  onJumpToCodegen: (tab?: string) => void;
}

const NODE_WIDTH = 196;
const NODE_HEIGHT = 104;

const OPERATOR_PALETTE: Array<{
  kind: FlowOperatorKind;
  title: string;
  desc: string;
  accentColor: string;
  defaultLabel: string;
  defaultConfig: FlowNodeConfig;
}> = [
  {
    kind: 'start',
    title: 'Start Trigger',
    desc: 'HTTP entry point & input entity',
    accentColor: '#1d4ed8',
    defaultLabel: 'Start Trigger',
    defaultConfig: { triggerMethod: 'POST', triggerPath: '/api/flows/execute', entityId: '' },
  },
  {
    kind: 'variable',
    title: 'Variable',
    desc: 'Assign or compute flow value',
    accentColor: '#0284c7',
    defaultLabel: 'Set Variable',
    defaultConfig: { varName: 'totalAmount', varType: 'decimal', expression: 'input.amount' },
  },
  {
    kind: 'condition',
    title: 'If / Else',
    desc: 'Branch True or False path',
    accentColor: '#d97706',
    defaultLabel: 'If Condition',
    defaultConfig: { leftOperand: 'totalAmount', operator: '>=', rightOperand: '1000' },
  },
  {
    kind: 'validation',
    title: 'Validation Guard',
    desc: 'Check business rule or abort 422',
    accentColor: '#7c3aed',
    defaultLabel: 'Validate Rule',
    defaultConfig: { ruleId: '', leftOperand: 'input.amount', errorCode: 'VALIDATION_FAILED', errorMessage: 'Validation rule failed' },
  },
  {
    kind: 'execution',
    title: 'Execution Step',
    desc: 'Save DB, query, call API, outbox',
    accentColor: '#0f766e',
    defaultLabel: 'Execute Action',
    defaultConfig: { executionKind: 'save', target: '', assignResultTo: 'execResult' },
  },
  {
    kind: 'end',
    title: 'End / Return',
    desc: 'Terminate flow & HTTP status',
    accentColor: '#dc2626',
    defaultLabel: 'Return Response',
    defaultConfig: { statusCode: 200, outputExpression: '"Completed"' },
  },
];

function createStarterFlow(manifest: BusinessManifest, index: number): BusinessFlowDef {
  const firstEntity = manifest.entities[0]?.name || 'Record';
  const firstRule = manifest.rules?.[0]?.id || '';
  const suffix = index > 1 ? `_${index}` : '';
  const id = `FLOW_${manifest.project.toUpperCase().replace(/[^A-Z0-9]/g, '_')}${suffix}`;
  return {
    id,
    name: index > 1 ? `BusinessFlow${index}` : 'ProcessBusinessFlow',
    entityId: firstEntity,
    description: 'Visual business diagram compiled to C# Minimal API handler, OpenAPI spec, TypeScript client, and NUnit tests.',
    nodes: [
      {
        id: `n_start_${Date.now()}`,
        kind: 'start',
        label: `Start (POST /api/${manifest.project}/flow${suffix.toLowerCase()})`,
        x: 40,
        y: 185,
        config: { triggerMethod: 'POST', triggerPath: `/api/${manifest.project}/flow${suffix.toLowerCase()}`, entityId: firstEntity },
      },
      {
        id: `n_var_${Date.now() + 1}`,
        kind: 'variable',
        label: 'Set amount = input.amount',
        x: 270,
        y: 185,
        config: { varName: 'amount', varType: 'decimal', expression: 'input.amount' },
      },
      {
        id: `n_cond_${Date.now() + 2}`,
        kind: 'condition',
        label: 'If amount >= 1000',
        x: 500,
        y: 185,
        config: { leftOperand: 'amount', operator: '>=', rightOperand: '1000' },
      },
      {
        id: `n_exec_t_${Date.now() + 3}`,
        kind: 'execution',
        label: `Approve & Save ${firstEntity}`,
        x: 750,
        y: 75,
        config: { executionKind: 'save', target: firstEntity, assignResultTo: 'savedRecord', ruleId: firstRule },
      },
      {
        id: `n_end_t_${Date.now() + 4}`,
        kind: 'end',
        label: 'End 200 (Approved)',
        x: 990,
        y: 75,
        config: { statusCode: 200, outputExpression: '"Approved"' },
      },
      {
        id: `n_exec_f_${Date.now() + 5}`,
        kind: 'execution',
        label: `Queue Review ${firstEntity}`,
        x: 750,
        y: 295,
        config: { executionKind: 'background', target: 'NotifyReview', assignResultTo: 'queuedJob' },
      },
      {
        id: `n_end_f_${Date.now() + 6}`,
        kind: 'end',
        label: 'End 202 (Pending Review)',
        x: 990,
        y: 295,
        config: { statusCode: 202, outputExpression: '"Pending Review"' },
      },
    ],
    edges: [],
  };
}

function connectStarterFlow(flow: BusinessFlowDef): BusinessFlowDef {
  if (flow.edges.length > 0 || flow.nodes.length < 7) return flow;
  const [nStart, nVar, nCond, nExecT, nEndT, nExecF, nEndF] = flow.nodes;
  return {
    ...flow,
    edges: [
      { id: 'e1', fromNodeId: nStart.id, toNodeId: nVar.id, branch: 'default' },
      { id: 'e2', fromNodeId: nVar.id, toNodeId: nCond.id, branch: 'default' },
      { id: 'e3', fromNodeId: nCond.id, toNodeId: nExecT.id, branch: 'true', label: 'True' },
      { id: 'e4', fromNodeId: nExecT.id, toNodeId: nEndT.id, branch: 'default' },
      { id: 'e5', fromNodeId: nCond.id, toNodeId: nExecF.id, branch: 'false', label: 'False' },
      { id: 'e6', fromNodeId: nExecF.id, toNodeId: nEndF.id, branch: 'default' },
    ],
  };
}

function summarizeNodeConfig(node: FlowNodeDef): string {
  const cfg = node.config ?? {};
  switch (node.kind) {
    case 'start':
      return `${cfg.triggerMethod || 'POST'} ${cfg.triggerPath || '/api/flow'}`;
    case 'variable':
      return `${cfg.varName || 'var'} = ${cfg.expression || '?'}`;
    case 'condition':
      return `${cfg.leftOperand || 'val'} ${cfg.operator || '=='} ${cfg.rightOperand ?? ''}`;
    case 'validation':
      return cfg.ruleId ? `Rule: ${cfg.ruleId}` : `Code: ${cfg.errorCode || 'GUARD'}`;
    case 'execution':
      return `${cfg.executionKind || 'save'} -> ${cfg.target || 'Entity'}`;
    case 'end':
      return `HTTP ${cfg.statusCode ?? 200} · ${cfg.outputExpression || 'ok'}`;
  }
}

export function FlowBuilderView({ session, bundle, onSaved, onJumpToCodegen }: FlowBuilderViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const boardRef = useRef<HTMLDivElement | null>(null);

  const [flows, setFlows] = useState<BusinessFlowDef[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string>('');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [pendingSource, setPendingSource] = useState<{ nodeId: string; branch: 'default' | 'true' | 'false' } | null>(null);
  const [syncToFeature, setSyncToFeature] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [simInputText, setSimInputText] = useState('{\n  "amount": 1500\n}');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResponse['flowSimulationResult']>(null);

  const [codegen, setCodegen] = useState<CodegenBundle | null>(null);
  const [codePreviewTab, setCodePreviewTab] = useState<'csharp' | 'ts' | 'openapi' | 'tests'>('csharp');

  const draggingRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Sync flows when active project changes or reloads
  useEffect(() => {
    if (!bundle) return;
    const loaded = structuredClone(bundle.manifest.flows ?? []);
    setFlows(loaded);
    setActiveFlowId((prev) => (prev && loaded.some((f) => f.id === prev) ? prev : loaded[0]?.id ?? ''));
    setSelectedNodeId('');
    setPendingSource(null);
    setDirty(false);
    setSimResult(null);
  }, [bundle]);

  // Fetch compiled artifacts preview
  useEffect(() => {
    if (!bundle) return;
    const ctrl = new AbortController();
    getCodegenBundle(session.token, bundle.project.id, ctrl.signal)
      .then((cg) => {
        if (!ctrl.signal.aborted) setCodegen(cg);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [bundle, session.token]);

  const activeFlow = useMemo(() => flows.find((f) => f.id === activeFlowId) ?? null, [flows, activeFlowId]);
  const selectedNode = useMemo(
    () => activeFlow?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeFlow, selectedNodeId]
  );

  if (!bundle) {
    return (
      <div className="surface">
        Select a project from Overview to design visual business flows and generate application code.
      </div>
    );
  }

  function mutateActiveFlow(updater: (flow: BusinessFlowDef) => BusinessFlowDef) {
    setFlows((prev) => prev.map((f) => (f.id === activeFlowId ? updater(f) : f)));
    setDirty(true);
    setStatusMsg('');
    setErrorMsg('');
  }

  function handleAddFlow() {
    if (!bundle) return;
    const starter = connectStarterFlow(createStarterFlow(bundle.manifest, flows.length + 1));
    setFlows((prev) => [...prev, starter]);
    setActiveFlowId(starter.id);
    setSelectedNodeId(starter.nodes[0]?.id ?? '');
    setDirty(true);
    setSimResult(null);
    setStatusMsg(`Created diagram '${starter.name}'. Drag operators or click Save Diagram Revision.`);
  }

  function spawnOperatorNode(kind: FlowOperatorKind, x: number, y: number) {
    if (!activeFlow || !bundle) return;
    const meta = OPERATOR_PALETTE.find((o) => o.kind === kind)!;
    const defaultEntity = activeFlow.entityId || bundle.manifest.entities[0]?.name || 'Record';
    const config: FlowNodeConfig = { ...meta.defaultConfig };
    if (kind === 'start') {
      config.entityId = defaultEntity;
      config.triggerPath = `/api/${bundle.manifest.project}/${activeFlow.name.toLowerCase()}`;
    } else if (kind === 'execution') {
      config.target = defaultEntity;
    } else if (kind === 'validation' && bundle.manifest.rules?.[0]) {
      config.ruleId = bundle.manifest.rules[0].id;
    }
    const newNode: FlowNodeDef = {
      id: `n_${kind}_${Date.now().toString(36)}`,
      kind,
      label: meta.defaultLabel,
      x: Math.max(20, Math.round(x)),
      y: Math.max(20, Math.round(y)),
      config,
    };
    mutateActiveFlow((f) => ({ ...f, nodes: [...f.nodes, newNode] }));
    setSelectedNodeId(newNode.id);
  }

  function handleCanvasDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!canEdit || !activeFlow || !boardRef.current) return;
    const kind = event.dataTransfer.getData('application/x-bf-operator') as FlowOperatorKind;
    if (!kind || !OPERATOR_PALETTE.some((o) => o.kind === kind)) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = event.clientX - rect.left - NODE_WIDTH / 2;
    const y = event.clientY - rect.top - NODE_HEIGHT / 2;
    spawnOperatorNode(kind, x, y);
  }

  function handleNodePointerDown(event: React.PointerEvent<HTMLDivElement>, node: FlowNodeDef) {
    if ((event.target as HTMLElement).closest('button')) return;
    if (pendingSource && pendingSource.nodeId !== node.id) {
      completeEdgeConnection(node.id);
      return;
    }
    setSelectedNodeId(node.id);
    if (!canEdit) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingRef.current = {
      nodeId: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: node.x,
      origY: node.y,
    };
  }

  function handleNodePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = draggingRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    const nx = Math.max(16, Math.min(1500, Math.round(drag.origX + dx)));
    const ny = Math.max(16, Math.min(460, Math.round(drag.origY + dy)));
    setFlows((prev) =>
      prev.map((f) =>
        f.id === activeFlowId
          ? { ...f, nodes: f.nodes.map((n) => (n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n)) }
          : f
      )
    );
  }

  function handleNodePointerUp() {
    if (draggingRef.current) {
      draggingRef.current = null;
      setDirty(true);
    }
  }

  function completeEdgeConnection(targetNodeId: string) {
    if (!pendingSource || !activeFlow || pendingSource.nodeId === targetNodeId) {
      setPendingSource(null);
      return;
    }
    const { nodeId: fromNodeId, branch } = pendingSource;
    mutateActiveFlow((flow) => {
      const filtered = flow.edges.filter((e) => !(e.fromNodeId === fromNodeId && (e.branch || 'default') === branch));
      const nextEdge: FlowEdgeDef = {
        id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        fromNodeId,
        toNodeId: targetNodeId,
        branch,
        label: branch === 'true' ? 'True' : branch === 'false' ? 'False' : undefined,
      };
      return { ...flow, edges: [...filtered, nextEdge] };
    });
    setPendingSource(null);
  }

  function handleDeleteEdge(edgeId: string) {
    if (!canEdit) return;
    mutateActiveFlow((flow) => ({
      ...flow,
      edges: flow.edges.filter((e) => e.id !== edgeId),
    }));
  }

  function handleAutoLayout() {
    if (!activeFlow) return;
    const depthMap = new Map<string, number>();
    const laneCount = new Map<number, number>();
    const start = activeFlow.nodes.find((n) => n.kind === 'start') ?? activeFlow.nodes[0];
    if (!start) return;

    const queue: Array<{ id: string; depth: number }> = [{ id: start.id, depth: 0 }];
    while (queue.length > 0) {
      const item = queue.shift()!;
      if (depthMap.has(item.id)) continue;
      depthMap.set(item.id, item.depth);
      const outs = activeFlow.edges.filter((e) => e.fromNodeId === item.id);
      for (const edge of outs) {
        if (!depthMap.has(edge.toNodeId)) queue.push({ id: edge.toNodeId, depth: item.depth + 1 });
      }
    }
    for (const n of activeFlow.nodes) {
      if (!depthMap.has(n.id)) depthMap.set(n.id, 0);
    }

    mutateActiveFlow((flow) => ({
      ...flow,
      nodes: flow.nodes.map((n) => {
        const col = depthMap.get(n.id) ?? 0;
        const row = laneCount.get(col) ?? 0;
        laneCount.set(col, row + 1);
        return {
          ...n,
          x: 40 + col * 240,
          y: 65 + row * 145,
        };
      }),
    }));
  }

  function updateSelectedNode(patch: Partial<FlowNodeDef>, configPatch?: Partial<FlowNodeConfig>) {
    if (!selectedNode) return;
    mutateActiveFlow((flow) => ({
      ...flow,
      nodes: flow.nodes.map((n) =>
        n.id === selectedNode.id
          ? {
              ...n,
              ...patch,
              config: configPatch ? { ...(n.config ?? {}), ...configPatch } : n.config,
            }
          : n
      ),
    }));
  }

  function handleDeleteSelectedNode() {
    if (!selectedNode) return;
    const victimId = selectedNode.id;
    mutateActiveFlow((flow) => ({
      ...flow,
      nodes: flow.nodes.filter((n) => n.id !== victimId),
      edges: flow.edges.filter((e) => e.fromNodeId !== victimId && e.toNodeId !== victimId),
    }));
    setSelectedNodeId('');
  }

  async function handleSaveManifestFlows() {
    if (!canEdit || !bundle || saving) return;
    setSaving(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const nextManifest: BusinessManifest = structuredClone(bundle.manifest);
      nextManifest.flows = flows;

      if (syncToFeature && activeFlow) {
        const startNode = activeFlow.nodes.find((n) => n.kind === 'start');
        const steps: string[] = ['authorize'];
        for (const n of activeFlow.nodes) {
          if (n.kind === 'validation') steps.push('validate');
          else if (n.kind === 'execution') {
            const ek = n.config?.executionKind || 'save';
            const tgt = n.config?.target || activeFlow.entityId || 'Entity';
            if (ek === 'external-api') steps.push(`external-api:${tgt}`);
            else if (ek === 'background') steps.push(`background:${tgt}`);
            else if (ek === 'call-feature') steps.push(`call-feature:${tgt}`);
            else if (ek === 'query') steps.push('query');
            else steps.push('save');
          }
        }
        const featureId = activeFlow.featureId || `FLOW.${activeFlow.id}`;
        const existingIdx = (nextManifest.features ?? []).findIndex((f) => f.id === featureId);
        const generatedFeat: FeatureDef = {
          id: featureId,
          name: activeFlow.name.replace(/[^A-Za-z0-9_]/g, '') || 'FlowAction',
          entityId: activeFlow.entityId || startNode?.config?.entityId || nextManifest.entities[0]?.name,
          kind: 'action',
          implementation: 'custom',
          steps: Array.from(new Set(steps)),
          api: startNode?.config?.triggerPath
            ? {
                method: startNode.config.triggerMethod || 'POST',
                path: startNode.config.triggerPath,
                operationId: `flow_${activeFlow.id.toLowerCase()}`,
              }
            : undefined,
        };
        nextManifest.features = nextManifest.features ?? [];
        if (existingIdx >= 0) nextManifest.features[existingIdx] = generatedFeat;
        else nextManifest.features.push(generatedFeat);
      }

      const saved = await saveProjectManifest(
        session.token,
        bundle.project.id,
        nextManifest,
        `Updated visual flow diagram (${flows.length} flows)`
      );
      setDirty(false);
      setStatusMsg(`Saved diagram revision #${saved.revision.revisionNumber} · IR ${saved.ir.irDigest.slice(0, 10)}`);
      setCodegen(await getCodegenBundle(session.token, bundle.project.id));
      onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleRunFlowSimulation(overrideInput?: Record<string, unknown>) {
    if (!bundle || !activeFlow) return;
    setSimulating(true);
    setErrorMsg('');
    try {
      let parsed: Record<string, unknown> = {};
      if (overrideInput) {
        parsed = overrideInput;
        setSimInputText(JSON.stringify(overrideInput, null, 2));
      } else {
        parsed = JSON.parse(simInputText || '{}') as Record<string, unknown>;
      }
      if (dirty && canEdit) {
        await handleSaveManifestFlows();
      }
      const res = await runSimulation(session.token, bundle.project.id, {
        flowId: activeFlow.id,
        flowInput: parsed,
      });
      setSimResult(res.flowSimulationResult ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSimulating(false);
    }
  }

  const visitedNodes = new Set(simResult?.visitedNodeIds ?? []);
  const visitedEdges = new Set(simResult?.visitedEdgeIds ?? []);

  const codePreviewContent = !codegen
    ? '// Compile preview will appear after loading project...'
    : codePreviewTab === 'csharp'
    ? codegen.artifacts.csharpEndpoints
    : codePreviewTab === 'ts'
    ? codegen.artifacts.typescriptClient
    : codePreviewTab === 'openapi'
    ? codegen.artifacts.openApiJson
    : codegen.artifacts.nunitTests;

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Business Flow Diagram Designer</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{flows.length} diagram(s)</span>
            {dirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="status-warn">Unsaved diagram changes</span>
              </>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Active flow diagram"
            style={{ width: 220 }}
            value={activeFlowId}
            onChange={(e) => {
              setActiveFlowId(e.target.value);
              setSelectedNodeId('');
              setPendingSource(null);
              setSimResult(null);
            }}
          >
            {flows.length === 0 && <option value="">No flows yet</option>}
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.id})
              </option>
            ))}
          </select>
          {canEdit && (
            <>
              <button className="secondary" onClick={handleAddFlow}>
                + New Flow
              </button>
              <button className="secondary" disabled={!activeFlow} onClick={handleAutoLayout}>
                Auto Layout
              </button>
              <button disabled={saving || flows.length === 0} onClick={handleSaveManifestFlows}>
                {saving ? 'Compiling...' : 'Save & Generate Code'}
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && <p role="alert" className="error-text">{errorMsg}</p>}
      {statusMsg && <p role="status" className="success-text">{statusMsg}</p>}

      {!activeFlow ? (
        <section className="surface" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>No Visual Business Flow Defined</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Create a visual flow diagram using Start, Variable, If / Else, Validation, Execution, and End operators to design logic and generate C#, OpenAPI, TypeScript, and NUnit tests.
          </p>
          {canEdit && (
            <button onClick={handleAddFlow}>Create Starter Business Flow</button>
          )}
        </section>
      ) : (
        <>
          <div className="flow-studio-layout">
            {/* Left Operator Palette */}
            <aside className="operator-palette" aria-label="Flow operator palette">
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Operators (Drag or Click)
              </div>
              {OPERATOR_PALETTE.map((op) => (
                <button
                  key={op.kind}
                  type="button"
                  className="palette-item"
                  draggable={canEdit}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-bf-operator', op.kind);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => {
                    if (!canEdit) return;
                    const offset = (activeFlow.nodes.length % 5) * 32;
                    spawnOperatorNode(op.kind, 120 + offset, 120 + offset);
                  }}
                >
                  <span className="palette-item-title" style={{ color: op.accentColor }}>
                    + {op.title}
                  </span>
                  <span className="palette-item-desc">{op.desc}</span>
                </button>
              ))}
              {canEdit && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 12, fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={syncToFeature}
                    onChange={(e) => setSyncToFeature(e.target.checked)}
                  />
                  Sync Start trigger to Feature catalog on Save
                </label>
              )}
              {pendingSource && (
                <div style={{ marginTop: 6, padding: 8, background: '#eff6ff', borderRadius: 6, fontSize: 12 }}>
                  Wiring from <strong>{pendingSource.branch.toUpperCase()}</strong> port. Click target node or{' '}
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '2px 6px', fontSize: 11, marginTop: 4 }}
                    onClick={() => setPendingSource(null)}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </aside>

            {/* Interactive SVG + Node Canvas */}
            <section className="flow-canvas-wrap" aria-label="Flow diagram canvas">
              <div
                ref={boardRef}
                className="flow-canvas-board"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDrop={handleCanvasDrop}
                onClick={(e) => {
                  if (e.target === boardRef.current) {
                    setSelectedNodeId('');
                    setPendingSource(null);
                  }
                }}
              >
                <svg className="flow-svg-layer" aria-hidden="true">
                  <defs>
                    <marker id="flow-arrow-default" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M0,1 L7,4 L0,7 Z" fill="#64748b" />
                    </marker>
                    <marker id="flow-arrow-true" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M0,1 L7,4 L0,7 Z" fill="#16a34a" />
                    </marker>
                    <marker id="flow-arrow-false" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M0,1 L7,4 L0,7 Z" fill="#dc2626" />
                    </marker>
                    <marker id="flow-arrow-active" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto">
                      <path d="M0,1 L7,4 L0,7 Z" fill="#1d4ed8" />
                    </marker>
                  </defs>
                  {activeFlow.edges.map((edge) => {
                    const fromNode = activeFlow.nodes.find((n) => n.id === edge.fromNodeId);
                    const toNode = activeFlow.nodes.find((n) => n.id === edge.toNodeId);
                    if (!fromNode || !toNode) return null;
                    const x1 = fromNode.x + NODE_WIDTH;
                    const yOffset =
                      fromNode.kind === 'condition'
                        ? edge.branch === 'true'
                          ? NODE_HEIGHT * 0.35
                          : edge.branch === 'false'
                          ? NODE_HEIGHT * 0.72
                          : NODE_HEIGHT * 0.5
                        : NODE_HEIGHT * 0.5;
                    const y1 = fromNode.y + yOffset;
                    const x2 = toNode.x;
                    const y2 = toNode.y + NODE_HEIGHT * 0.5;
                    const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
                    const path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                    const isVisited = visitedEdges.has(edge.id);
                    const strokeColor = isVisited
                      ? '#1d4ed8'
                      : edge.branch === 'true'
                      ? '#16a34a'
                      : edge.branch === 'false'
                      ? '#dc2626'
                      : '#64748b';
                    const marker = isVisited
                      ? 'url(#flow-arrow-active)'
                      : edge.branch === 'true'
                      ? 'url(#flow-arrow-true)'
                      : edge.branch === 'false'
                      ? 'url(#flow-arrow-false)'
                      : 'url(#flow-arrow-default)';
                    const midX = (x1 + x2) / 2;
                    const midY = (y1 + y2) / 2;

                    return (
                      <g key={edge.id}>
                        <path
                          d={path}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={isVisited ? 3 : 2}
                          markerEnd={marker}
                        />
                        <path
                          d={path}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="flow-edge-hit"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            handleDeleteEdge(edge.id);
                          }}
                        >
                          <title>Click to delete edge</title>
                        </path>
                        {(edge.branch === 'true' || edge.branch === 'false') && (
                          <g
                            style={{ cursor: canEdit ? 'pointer' : 'default', pointerEvents: 'auto' }}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleDeleteEdge(edge.id);
                            }}
                          >
                            <rect
                              x={midX - 24}
                              y={midY - 10}
                              width={48}
                              height={20}
                              rx={4}
                              fill="#ffffff"
                              stroke={strokeColor}
                            />
                            <text
                              x={midX}
                              y={midY + 4}
                              textAnchor="middle"
                              fontSize="10"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="700"
                              fill={strokeColor}
                            >
                              {edge.branch.toUpperCase()}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {activeFlow.nodes.map((node) => {
                  const meta = OPERATOR_PALETTE.find((o) => o.kind === node.kind)!;
                  const isSelected = node.id === selectedNodeId;
                  const isVisited = visitedNodes.has(node.id);
                  return (
                    <div
                      key={node.id}
                      className={`flow-node ${isSelected ? 'selected' : ''} ${isVisited ? 'visited' : ''}`}
                      style={{ left: node.x, top: node.y }}
                      onPointerDown={(e) => handleNodePointerDown(e, node)}
                      onPointerMove={handleNodePointerMove}
                      onPointerUp={handleNodePointerUp}
                    >
                      <div className="flow-node-kind" style={{ color: meta.accentColor }}>
                        <span>{meta.title}</span>
                        {isVisited && <span style={{ color: '#16a34a' }}>RAN</span>}
                      </div>
                      <div className="flow-node-title" title={node.label}>
                        {node.label}
                      </div>
                      <div className="flow-node-sub" title={summarizeNodeConfig(node)}>
                        {summarizeNodeConfig(node)}
                      </div>
                      <div className="flow-ports-row">
                        {node.kind !== 'start' ? (
                          <button
                            type="button"
                            className="flow-port-btn"
                            title="Connect incoming wire here"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (pendingSource) completeEdgeConnection(node.id);
                            }}
                          >
                            In
                          </button>
                        ) : (
                          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Entry</span>
                        )}

                        {node.kind === 'condition' ? (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className={`flow-port-btn branch-true ${
                                pendingSource?.nodeId === node.id && pendingSource.branch === 'true' ? 'active-source' : ''
                              }`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!canEdit) return;
                                setPendingSource({ nodeId: node.id, branch: 'true' });
                              }}
                            >
                              True
                            </button>
                            <button
                              type="button"
                              className={`flow-port-btn branch-false ${
                                pendingSource?.nodeId === node.id && pendingSource.branch === 'false' ? 'active-source' : ''
                              }`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!canEdit) return;
                                setPendingSource({ nodeId: node.id, branch: 'false' });
                              }}
                            >
                              False
                            </button>
                          </div>
                        ) : node.kind !== 'end' ? (
                          <button
                            type="button"
                            className={`flow-port-btn ${
                              pendingSource?.nodeId === node.id && pendingSource.branch === 'default' ? 'active-source' : ''
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!canEdit) return;
                              setPendingSource({ nodeId: node.id, branch: 'default' });
                            }}
                          >
                            Next →
                          </button>
                        ) : (
                          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Exit</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right Inspector */}
            <aside className="flow-inspector" aria-label="Node and flow inspector">
              {selectedNode ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ margin: 0, fontSize: 15 }}>Operator Properties</h2>
                    {canEdit && (
                      <button
                        type="button"
                        className="danger"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={handleDeleteSelectedNode}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {selectedNode.kind.toUpperCase()} · {selectedNode.id}
                  </div>
                  <label>
                    Node Label
                    <input
                      disabled={!canEdit}
                      value={selectedNode.label}
                      onChange={(e) => updateSelectedNode({ label: e.target.value })}
                    />
                  </label>

                  {selectedNode.kind === 'start' && (
                    <>
                      <label>
                        HTTP Method
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.triggerMethod || 'POST'}
                          onChange={(e) =>
                            updateSelectedNode({}, { triggerMethod: e.target.value as FlowNodeConfig['triggerMethod'] })
                          }
                        >
                          <option value="POST">POST</option>
                          <option value="PUT">PUT</option>
                          <option value="GET">GET</option>
                          <option value="DELETE">DELETE</option>
                        </select>
                      </label>
                      <label>
                        API Endpoint Path
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.triggerPath || ''}
                          onChange={(e) => updateSelectedNode({}, { triggerPath: e.target.value })}
                        />
                      </label>
                      <label>
                        Primary Entity
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.entityId || ''}
                          onChange={(e) => updateSelectedNode({}, { entityId: e.target.value })}
                        >
                          <option value="">(Unbound)</option>
                          {bundle.manifest.entities.map((ent) => (
                            <option key={ent.name} value={ent.name}>
                              {ent.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'variable' && (
                    <>
                      <label>
                        Variable Name
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.varName || ''}
                          onChange={(e) => updateSelectedNode({}, { varName: e.target.value })}
                        />
                      </label>
                      <label>
                        Variable Type
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.varType || 'decimal'}
                          onChange={(e) => updateSelectedNode({}, { varType: e.target.value })}
                        >
                          <option value="decimal">decimal</option>
                          <option value="int">int</option>
                          <option value="string">string</option>
                          <option value="bool">bool</option>
                        </select>
                      </label>
                      <label>
                        Expression (e.g. input.amount, x * 2)
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.expression || ''}
                          onChange={(e) => updateSelectedNode({}, { expression: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'condition' && (
                    <>
                      <label>
                        Left Operand
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.leftOperand || ''}
                          onChange={(e) => updateSelectedNode({}, { leftOperand: e.target.value })}
                        />
                      </label>
                      <label>
                        Operator
                        <select
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.operator || '>='}
                          onChange={(e) =>
                            updateSelectedNode({}, { operator: e.target.value as FlowNodeConfig['operator'] })
                          }
                        >
                          <option value=">=">&gt;=</option>
                          <option value=">">&gt;</option>
                          <option value="<=">&lt;=</option>
                          <option value="<">&lt;</option>
                          <option value="==">==</option>
                          <option value="!=">!=</option>
                          <option value="contains">contains</option>
                          <option value="isEmpty">isEmpty</option>
                        </select>
                      </label>
                      <label>
                        Right Operand
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.rightOperand ?? ''}
                          onChange={(e) => updateSelectedNode({}, { rightOperand: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'validation' && (
                    <>
                      <label>
                        Business Rule
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.ruleId || ''}
                          onChange={(e) => updateSelectedNode({}, { ruleId: e.target.value })}
                        >
                          <option value="">Inline Guard</option>
                          {(bundle.manifest.rules ?? []).map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.id} ({r.entityId})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Candidate Operand
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.leftOperand || ''}
                          onChange={(e) => updateSelectedNode({}, { leftOperand: e.target.value })}
                        />
                      </label>
                      <label>
                        Error Code
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.errorCode || ''}
                          onChange={(e) => updateSelectedNode({}, { errorCode: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'execution' && (
                    <>
                      <label>
                        Execution Action
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.executionKind || 'save'}
                          onChange={(e) =>
                            updateSelectedNode({}, { executionKind: e.target.value as FlowNodeConfig['executionKind'] })
                          }
                        >
                          <option value="save">EF Core Save (Database)</option>
                          <option value="query">Query Entity</option>
                          <option value="external-api">External API (HttpClient)</option>
                          <option value="background">Background Outbox Job</option>
                          <option value="call-feature">Call Internal Feature</option>
                          <option value="compute">Domain Compute</option>
                        </select>
                      </label>
                      <label>
                        Target (Entity / Service / Job)
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.target || ''}
                          onChange={(e) => updateSelectedNode({}, { target: e.target.value })}
                        />
                      </label>
                      <label>
                        Assign Result Variable
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.assignResultTo || ''}
                          onChange={(e) => updateSelectedNode({}, { assignResultTo: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'end' && (
                    <>
                      <label>
                        HTTP Status Code
                        <input
                          type="number"
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.statusCode ?? 200}
                          onChange={(e) => updateSelectedNode({}, { statusCode: Number(e.target.value || 200) })}
                        />
                      </label>
                      <label>
                        Response Output Expression
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.outputExpression || ''}
                          onChange={(e) => updateSelectedNode({}, { outputExpression: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  <hr className="divider" style={{ margin: '6px 0' }} />
                  <div style={{ fontSize: 12, fontWeight: 600 }}>Outgoing Connections</div>
                  {activeFlow.edges
                    .filter((e) => e.fromNodeId === selectedNode.id)
                    .map((e) => {
                      const tgt = activeFlow.nodes.find((n) => n.id === e.toNodeId);
                      return (
                        <div
                          key={e.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 12,
                            padding: '6px 8px',
                            background: 'var(--bg-subtle)',
                            borderRadius: 6,
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <strong className="mono">{(e.branch || 'next').toUpperCase()}</strong> → {tgt?.label || e.toNodeId}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              onClick={() => handleDeleteEdge(e.id)}
                            >
                              Unlink
                            </button>
                          )}
                        </div>
                      );
                    })}
                </>
              ) : (
                <>
                  <h2 style={{ margin: 0, fontSize: 15 }}>Flow Definition</h2>
                  <label>
                    Flow Name (C# / TS Identifier)
                    <input
                      disabled={!canEdit}
                      value={activeFlow.name}
                      onChange={(e) => mutateActiveFlow((f) => ({ ...f, name: e.target.value }))}
                    />
                  </label>
                  <label>
                    Target Entity
                    <select
                      disabled={!canEdit}
                      value={activeFlow.entityId || ''}
                      onChange={(e) => mutateActiveFlow((f) => ({ ...f, entityId: e.target.value }))}
                    >
                      <option value="">(General)</option>
                      {bundle.manifest.entities.map((ent) => (
                        <option key={ent.name} value={ent.name}>
                          {ent.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Description
                    <textarea
                      disabled={!canEdit}
                      value={activeFlow.description || ''}
                      onChange={(e) => mutateActiveFlow((f) => ({ ...f, description: e.target.value }))}
                    />
                  </label>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                    Tip: Click any operator card to edit its logic, drag cards to arrange, or click Next / True / False ports to wire execution branches.
                  </p>
                </>
              )}
            </aside>
          </div>

          {/* Bottom Step Simulator + Generated Application Code Preview */}
          <div className="grid-2">
            <section className="surface" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Live Flow Simulator (Trace Execution Path)</h2>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ amount: 1500 })}
                  >
                    True ({'{amount: 1500}'})
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ amount: 250 })}
                  >
                    False ({'{amount: 250}'})
                  </button>
                </div>
              </div>
              <label>
                JSON Input Payload
                <textarea
                  className="mono"
                  style={{ minHeight: 74 }}
                  value={simInputText}
                  onChange={(e) => setSimInputText(e.target.value)}
                />
              </label>
              <div>
                <button disabled={simulating} onClick={() => handleRunFlowSimulation()}>
                  {simulating ? 'Executing...' : 'Run Flow Diagram'}
                </button>
              </div>
              {simResult && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div className="meta-line" style={{ marginTop: 0 }}>
                    <span className={simResult.statusCode < 400 ? 'status-pass' : 'status-fail'}>
                      HTTP {simResult.statusCode} · {simResult.outcome.toUpperCase()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="mono">Output: {JSON.stringify(simResult.output)}</span>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Operator</th>
                        <th>Branch / Step Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {simResult.stepsTrace.map((st, idx) => (
                        <tr key={`${st.nodeId}-${idx}`}>
                          <td className="num-col">{idx + 1}</td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{st.label}</div>
                            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {st.kind}
                            </div>
                          </td>
                          <td className="mono" style={{ fontSize: 12 }}>
                            {st.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="surface" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Generated Application Code</h2>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: '5px 10px', fontSize: 12 }}
                  onClick={() => onJumpToCodegen('csharp-api')}
                >
                  Open Full Codegen View
                </button>
              </div>
              <div className="segmented" role="tablist" aria-label="Flow generated code tabs">
                <button className={codePreviewTab === 'csharp' ? 'active' : ''} onClick={() => setCodePreviewTab('csharp')}>
                  C# FlowHandler
                </button>
                <button className={codePreviewTab === 'ts' ? 'active' : ''} onClick={() => setCodePreviewTab('ts')}>
                  TypeScript Client
                </button>
                <button className={codePreviewTab === 'openapi' ? 'active' : ''} onClick={() => setCodePreviewTab('openapi')}>
                  OpenAPI 3.0
                </button>
                <button className={codePreviewTab === 'tests' ? 'active' : ''} onClick={() => setCodePreviewTab('tests')}>
                  NUnit Branch Tests
                </button>
              </div>
              <pre className="code-block" style={{ maxHeight: 330 }}>
                {codePreviewContent}
              </pre>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
