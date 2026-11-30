import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodeConnections,
  useNodesData,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  draftFlowFromPrompt,
  exportProjectZip,
  getCodegenBundle,
  listFlowOperators,
  runSimulation,
  saveProjectManifest,
  triggerBlobDownload,
} from '../session-api';
import type {
  BusinessFlowDef,
  BusinessManifest,
  CodegenBundle,
  FeatureDef,
  FlowEdgeDef,
  FlowNodeConfig,
  FlowNodeDef,
  FlowOperatorKind,
  FlowPortField,
  ManifestBundle,
  OperatorCategory,
  OperatorMetadata,
  Session,
  SimulationResponse,
} from '../session-api';

interface FlowBuilderViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onSaved: () => void;
  onJumpToCodegen: (tab?: string) => void;
}

const FALLBACK_OPERATORS: OperatorMetadata[] = [
  {
    kind: 'start',
    category: 'Control Flow',
    title: 'Start Trigger',
    description: 'HTTP / Webhook entry point',
    accentColor: '#1d4ed8',
    defaultLabel: 'Start Trigger',
    inputPorts: [],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.HttpEndpoint',
    csharpPattern: 'app.Map{Method}(...)',
    defaultConfig: { triggerMethod: 'POST', triggerPath: '/api/flows/execute', entityId: '' },
  },
  {
    kind: 'condition',
    category: 'Control Flow',
    title: 'If / Else',
    description: 'True / False comparison branch',
    accentColor: '#d97706',
    defaultLabel: 'If Condition',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'true', label: 'True', branch: 'true' },
      { id: 'false', label: 'False', branch: 'false' },
    ],
    elsaActivityType: 'Elsa.If',
    csharpPattern: 'if (...) { ... } else { ... }',
    defaultConfig: { leftOperand: 'totalAmount', operator: '>=', rightOperand: '1000' },
  },
  {
    kind: 'switch',
    category: 'Control Flow',
    title: 'Switch / Case',
    description: 'Multi-way branch by value',
    accentColor: '#b45309',
    defaultLabel: 'Switch Case',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'case', label: 'Case', branch: 'case' },
      { id: 'default', label: 'Default', branch: 'default' },
    ],
    elsaActivityType: 'Elsa.Switch',
    csharpPattern: 'switch (...) { ... }',
    defaultConfig: { leftOperand: 'input.tier', switchCases: ['VIP', 'Standard'] },
  },
  {
    kind: 'forEach',
    category: 'Control Flow',
    title: 'For Each',
    description: 'Iterate collection items',
    accentColor: '#0369a1',
    defaultLabel: 'For Each Item',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'loop', label: 'Body', branch: 'loop' },
      { id: 'done', label: 'Done', branch: 'done' },
    ],
    elsaActivityType: 'Elsa.ForEach',
    csharpPattern: 'foreach (var item in ...) { ... }',
    defaultConfig: { collectionExpression: 'input.items', itemVarName: 'item', maxIterations: 50 },
  },
  {
    kind: 'while',
    category: 'Control Flow',
    title: 'While Loop',
    description: 'Repeat while condition holds',
    accentColor: '#0284c7',
    defaultLabel: 'While Condition',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'loop', label: 'Loop', branch: 'loop' },
      { id: 'done', label: 'Exit', branch: 'done' },
    ],
    elsaActivityType: 'Elsa.While',
    csharpPattern: 'while (...) { ... }',
    defaultConfig: { leftOperand: 'counter', operator: '<', rightOperand: '3', maxIterations: 10 },
  },
  {
    kind: 'parallel',
    category: 'Control Flow',
    title: 'Parallel Fork',
    description: 'Concurrent branches',
    accentColor: '#0f766e',
    defaultLabel: 'Parallel Fork',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'parallel', label: 'Branch', branch: 'parallel' },
      { id: 'default', label: 'Join Next', branch: 'default' },
    ],
    elsaActivityType: 'Elsa.Fork',
    csharpPattern: 'await Task.WhenAll(...)',
    defaultConfig: {},
  },
  {
    kind: 'merge',
    category: 'Control Flow',
    title: 'Merge / Join',
    description: 'Converge branches',
    accentColor: '#475569',
    defaultLabel: 'Merge Branches',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.Join',
    csharpPattern: '// Join',
    defaultConfig: {},
  },
  {
    kind: 'delay',
    category: 'Control Flow',
    title: 'Delay / Wait',
    description: 'Wait timer step',
    accentColor: '#64748b',
    defaultLabel: 'Wait Timer',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Resume', branch: 'default' }],
    elsaActivityType: 'Elsa.Delay',
    csharpPattern: 'await Task.Delay(...)',
    defaultConfig: { delayMs: 1000 },
  },
  {
    kind: 'subflow',
    category: 'Control Flow',
    title: 'Call Subflow',
    description: 'Invoke reusable BusinessFlow',
    accentColor: '#4338ca',
    defaultLabel: 'Run Subflow',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.RunWorkflow',
    csharpPattern: 'await _subflowDispatcher.RunAsync(...)',
    defaultConfig: { subflowId: '', assignResultTo: 'subflowResult' },
  },
  {
    kind: 'end',
    category: 'Control Flow',
    title: 'End / Return',
    description: 'Terminate & return HTTP status',
    accentColor: '#dc2626',
    defaultLabel: 'Return Response',
    inputPorts: ['in'],
    outputPorts: [],
    elsaActivityType: 'Elsa.WriteHttpResponse',
    csharpPattern: 'return Results.Json(...)',
    defaultConfig: { statusCode: 200, outputExpression: '"Completed"' },
  },
  {
    kind: 'variable',
    category: 'Data Operations',
    title: 'Set Variable',
    description: 'Assign typed flow value',
    accentColor: '#0284c7',
    defaultLabel: 'Set Variable',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.SetVariable',
    csharpPattern: 'var x = ...;',
    defaultConfig: { varName: 'totalAmount', varType: 'decimal', expression: 'input.amount' },
  },
  {
    kind: 'transform',
    category: 'Data Operations',
    title: 'Map / Transform',
    description: 'Map entity / DTO properties',
    accentColor: '#0891b2',
    defaultLabel: 'Transform Data',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.TransformObject',
    csharpPattern: 'mapper.Map(...)',
    defaultConfig: { varName: 'mappedDto', transformMapping: { status: '"Pending"' } },
  },
  {
    kind: 'validation',
    category: 'Business Operations',
    title: 'Validation Guard',
    description: 'Check rule or abort 422',
    accentColor: '#7c3aed',
    defaultLabel: 'Validate Rule',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Valid', branch: 'default' }],
    elsaActivityType: 'BusinessForge.ValidateRule',
    csharpPattern: 'ValidateRule(...)',
    defaultConfig: { ruleId: '', leftOperand: 'input.amount', errorCode: 'VALIDATION_FAILED', errorMessage: 'Validation rule failed' },
  },
  {
    kind: 'execution',
    category: 'Business Operations',
    title: 'Business Action',
    description: 'Save/Query DB, API, Outbox',
    accentColor: '#0f766e',
    defaultLabel: 'Execute Action',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.ExecuteAction',
    csharpPattern: 'await _db.SaveChangesAsync(ct)',
    defaultConfig: { executionKind: 'save', target: '', assignResultTo: 'execResult' },
  },
  {
    kind: 'stateTransition',
    category: 'Business Operations',
    title: 'Transition State',
    description: 'Fire Stateless trigger',
    accentColor: '#15803d',
    defaultLabel: 'Transition State',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.StateTransition',
    csharpPattern: 'await stateMachine.FireAsync(...)',
    defaultConfig: { workflowId: '', triggerId: '', assignResultTo: 'transitionResult' },
  },
  {
    kind: 'notification',
    category: 'Business Operations',
    title: 'Send Notification',
    description: 'Email / Webhook / In-app',
    accentColor: '#059669',
    defaultLabel: 'Send Notification',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.SendEmail',
    csharpPattern: 'await _notifier.SendAsync(...)',
    defaultConfig: { notificationChannel: 'email', recipientExpression: 'input.email', expression: '"Action completed"' },
  },
  {
    kind: 'tryCatch',
    category: 'Error Handling',
    title: 'Try / Catch / Retry',
    description: 'Error boundary & retry policy',
    accentColor: '#be123c',
    defaultLabel: 'Try / Catch',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'default', label: 'Try', branch: 'default' },
      { id: 'catch', label: 'Catch Error', branch: 'catch' },
    ],
    elsaActivityType: 'Elsa.Try',
    csharpPattern: 'try { ... } catch { ... }',
    defaultConfig: { retryCount: 2, errorCode: 'FLOW_ERROR', errorMessage: 'Handled error' },
  },
];

const CATEGORY_ORDER: OperatorCategory[] = [
  'Control Flow',
  'Data Operations',
  'Business Operations',
  'Error Handling',
];

function summarizeNodeConfig(node: FlowNodeDef): string {
  const cfg = node.config ?? {};
  switch (node.kind) {
    case 'start':
      return `${cfg.triggerMethod || 'POST'} ${cfg.triggerPath || '/api/flow'}`;
    case 'variable':
      return `${cfg.varName || 'var'} = ${cfg.expression || '?'}`;
    case 'transform':
      return `${cfg.varName || 'mapped'} (${Object.keys(cfg.transformMapping ?? {}).length} fields)`;
    case 'condition':
      return `${cfg.leftOperand || 'val'} ${cfg.operator || '=='} ${cfg.rightOperand ?? ''}`;
    case 'switch':
      return `${cfg.leftOperand || 'val'} [${(cfg.switchCases ?? []).join(', ') || 'cases'}]`;
    case 'forEach':
      return `for ${cfg.itemVarName || 'item'} in ${cfg.collectionExpression || 'items'}`;
    case 'while':
      return `while ${cfg.leftOperand || 'x'} ${cfg.operator || '<'} ${cfg.rightOperand ?? '10'}`;
    case 'parallel':
      return 'Fork concurrent branches';
    case 'merge':
      return 'Converge branches';
    case 'delay':
      return `Wait ${cfg.delayMs ?? 1000} ms`;
    case 'subflow':
      return `Run ${cfg.subflowId || '(select flow)'}`;
    case 'validation':
      return cfg.ruleId ? `Rule: ${cfg.ruleId}` : `Code: ${cfg.errorCode || 'GUARD'}`;
    case 'execution':
      return cfg.executionKind === 'query'
        ? `query[${cfg.queryMode || 'list'}] -> ${cfg.target || 'Entity'}`
        : `${cfg.executionKind || 'save'} -> ${cfg.target || 'Entity'}`;
    case 'stateTransition':
      return `${cfg.workflowId || 'Workflow'} : ${cfg.triggerId || 'Trigger'}`;
    case 'notification':
      return `${cfg.notificationChannel || 'email'} -> ${cfg.recipientExpression || 'user'}`;
    case 'tryCatch':
      return `Retries: ${cfg.retryCount ?? 0} · Catch branch`;
    case 'end':
      return `HTTP ${cfg.statusCode ?? 200} · ${cfg.outputExpression || 'ok'}`;
  }
}

function createStarterFlow(manifest: BusinessManifest, index: number): BusinessFlowDef {
  const firstEntity = manifest.entities[0]?.name || 'Record';
  const firstRule = manifest.rules?.[0]?.id || '';
  const suffix = index > 1 ? `_${index}` : '';
  const id = `FLOW_${manifest.project.toUpperCase().replace(/[^A-Z0-9]/g, '_')}${suffix}`;
  const baseTs = Date.now();
  const nStart = `n_start_${baseTs}`;
  const nVar = `n_var_${baseTs + 1}`;
  const nCond = `n_cond_${baseTs + 2}`;
  const nExecT = `n_exec_t_${baseTs + 3}`;
  const nEndT = `n_end_t_${baseTs + 4}`;
  const nExecF = `n_exec_f_${baseTs + 5}`;
  const nEndF = `n_end_f_${baseTs + 6}`;

  return {
    id,
    name: index > 1 ? `BusinessFlow${index}` : 'ProcessBusinessFlow',
    entityId: firstEntity,
    description: 'Visual business diagram compiled to C# Minimal API, Elsa 3.x Workflows, OpenAPI, TS client, and NUnit tests.',
    nodes: [
      {
        id: nStart,
        kind: 'start',
        label: `Start (POST /api/${manifest.project}/flow${suffix.toLowerCase()})`,
        x: 40,
        y: 185,
        config: { triggerMethod: 'POST', triggerPath: `/api/${manifest.project}/flow${suffix.toLowerCase()}`, entityId: firstEntity },
      },
      {
        id: nVar,
        kind: 'variable',
        label: 'Set amount = input.amount',
        x: 290,
        y: 185,
        config: { varName: 'amount', varType: 'decimal', expression: 'input.amount' },
      },
      {
        id: nCond,
        kind: 'condition',
        label: 'If amount >= 1000',
        x: 540,
        y: 185,
        config: { leftOperand: 'amount', operator: '>=', rightOperand: '1000' },
      },
      {
        id: nExecT,
        kind: 'execution',
        label: `Approve & Save ${firstEntity}`,
        x: 820,
        y: 75,
        config: { executionKind: 'save', target: firstEntity, assignResultTo: 'savedRecord', ruleId: firstRule },
      },
      {
        id: nEndT,
        kind: 'end',
        label: 'End 200 (Approved)',
        x: 1090,
        y: 75,
        config: { statusCode: 200, outputExpression: '"Approved"' },
      },
      {
        id: nExecF,
        kind: 'execution',
        label: `Queue Review ${firstEntity}`,
        x: 820,
        y: 295,
        config: { executionKind: 'background', target: 'NotifyReview', assignResultTo: 'queuedJob' },
      },
      {
        id: nEndF,
        kind: 'end',
        label: 'End 202 (Pending Review)',
        x: 1090,
        y: 295,
        config: { statusCode: 202, outputExpression: '"Pending Review"' },
      },
    ],
    edges: [
      { id: 'e1', fromNodeId: nStart, toNodeId: nVar, branch: 'default' },
      { id: 'e2', fromNodeId: nVar, toNodeId: nCond, branch: 'default' },
      { id: 'e3', fromNodeId: nCond, toNodeId: nExecT, branch: 'true', label: 'True' },
      { id: 'e4', fromNodeId: nExecT, toNodeId: nEndT, branch: 'default' },
      { id: 'e5', fromNodeId: nCond, toNodeId: nExecF, branch: 'false', label: 'False' },
      { id: 'e6', fromNodeId: nExecF, toNodeId: nEndF, branch: 'default' },
    ],
  };
}

type BfNodeData = {
  flowNode: FlowNodeDef;
  meta: OperatorMetadata;
  visited: boolean;
};

function collectNodeDeclaredOutputs(flowNode: FlowNodeDef, meta?: OperatorMetadata): FlowPortField[] {
  const list: FlowPortField[] = [];
  const seen = new Set<string>();
  const push = (field: FlowPortField) => {
    if (!field.name || seen.has(field.name)) return;
    seen.add(field.name);
    list.push(field);
  };

  for (const field of flowNode.outputSchema ?? meta?.defaultOutputSchema ?? []) push(field);
  for (const field of flowNode.config?.routeParams ?? []) push(field);
  for (const field of flowNode.config?.queryParams ?? []) push(field);
  if (flowNode.config?.varName) {
    push({ name: flowNode.config.varName, type: flowNode.config.varType || 'any' });
  }
  if (flowNode.config?.assignResultTo) {
    push({
      name: flowNode.config.assignResultTo,
      type: flowNode.config.executionKind === 'query' ? 'object' : 'any',
    });
  }
  if (flowNode.config?.itemVarName) {
    push({ name: flowNode.config.itemVarName, type: 'object' });
  }
  return list;
}

function BusinessFlowNode({ data, selected }: NodeProps<Node<BfNodeData>>) {
  const { flowNode, meta, visited } = data;
  const ports = meta.outputPorts;

  // React Flow Computing Flows hooks: reactively inspect connected upstream node outputs
  const targetConnections = useNodeConnections({ handleType: 'target' });
  const sourceIds = useMemo(
    () => Array.from(new Set(targetConnections.map((c) => c.source))),
    [targetConnections]
  );
  const upstreamNodes = useNodesData<Node<BfNodeData>>(sourceIds);

  const upstreamOutputs = useMemo(() => {
    const collected: FlowPortField[] = [];
    const seen = new Set<string>();
    for (const nodeItem of upstreamNodes ?? []) {
      const uData = nodeItem?.data;
      if (!uData?.flowNode) continue;
      for (const field of collectNodeDeclaredOutputs(uData.flowNode, uData.meta)) {
        if (!seen.has(field.name)) {
          seen.add(field.name);
          collected.push(field);
        }
      }
    }
    return collected;
  }, [upstreamNodes]);

  const ownInputs = flowNode.inputSchema ?? meta.defaultInputSchema ?? [];
  const ownOutputs = useMemo(() => collectNodeDeclaredOutputs(flowNode, meta), [flowNode, meta]);

  return (
    <div
      className={`bf-rf-node ${selected ? 'selected' : ''} ${visited ? 'visited' : ''}`}
      style={{ borderTop: `3px solid ${meta.accentColor}` }}
    >
      {meta.inputPorts.length > 0 && (
        <Handle
          type="target"
          position={Position.Left}
          id="in"
          className="bf-handle-target"
        />
      )}

      <div className="flow-node-kind" style={{ color: meta.accentColor }}>
        <span>{meta.title}</span>
        {visited && <span style={{ color: 'var(--status-pass)' }}>RAN</span>}
      </div>
      <div className="flow-node-title" title={flowNode.label}>
        {flowNode.label}
      </div>
      <div className="flow-node-sub" title={summarizeNodeConfig(flowNode)}>
        {summarizeNodeConfig(flowNode)}
      </div>

      {(ownInputs.length > 0 || ownOutputs.length > 0 || upstreamOutputs.length > 0) && (
        <div className="bf-io-strip">
          {(ownInputs.length > 0 || upstreamOutputs.length > 0) && (
            <div className="bf-io-row" title={ownInputs.map((f) => `${f.name}:${f.type}`).join(', ')}>
              <span className="bf-io-dir">IN</span>
              {(ownInputs.length > 0 ? ownInputs : upstreamOutputs).slice(0, 2).map((f) => (
                <span key={`in-${f.name}`} className="bf-io-pill">
                  {f.name}:{f.type}
                </span>
              ))}
              {(ownInputs.length > 0 ? ownInputs : upstreamOutputs).length > 2 && (
                <span className="bf-io-more">+{(ownInputs.length > 0 ? ownInputs : upstreamOutputs).length - 2}</span>
              )}
            </div>
          )}
          {ownOutputs.length > 0 && (
            <div className="bf-io-row" title={ownOutputs.map((f) => `${f.name}:${f.type}`).join(', ')}>
              <span className="bf-io-dir out">OUT</span>
              {ownOutputs.slice(0, 2).map((f) => (
                <span key={`out-${f.name}`} className="bf-io-pill out">
                  {f.name}:{f.type}
                </span>
              ))}
              {ownOutputs.length > 2 && <span className="bf-io-more">+{ownOutputs.length - 2}</span>}
            </div>
          )}
        </div>
      )}

      {ports.length > 0 && (
        <div className="bf-ports-footer">
          {ports.map((port, idx) => {
            const topPercent = ports.length === 1 ? 50 : 32 + idx * 36;
            const handleColor =
              port.branch === 'true'
                ? '#16a34a'
                : port.branch === 'false' || port.branch === 'catch'
                ? '#dc2626'
                : port.branch === 'loop'
                ? '#0284c7'
                : '#475569';
            return (
              <React.Fragment key={port.id}>
                <span className="bf-port-tag" style={{ color: handleColor }}>
                  {port.label}
                </span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={port.id}
                  style={{ top: `${topPercent}%`, background: handleColor, borderColor: '#ffffff' }}
                  className="bf-handle-source"
                />
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

const NODE_TYPES = { businessOp: BusinessFlowNode };

function FlowBuilderInner({ session, bundle, onSaved, onJumpToCodegen }: FlowBuilderViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const reactFlow = useReactFlow();
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);

  const [operators, setOperators] = useState<OperatorMetadata[]>(FALLBACK_OPERATORS);
  const [flows, setFlows] = useState<BusinessFlowDef[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string>('');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>('');
  const [syncToFeature, setSyncToFeature] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [promptText, setPromptText] = useState('');
  const [drafting, setDrafting] = useState(false);

  const [simInputText, setSimInputText] = useState('{\n  "amount": 1500,\n  "tier": "VIP",\n  "email": "ops@company.com",\n  "items": [{"sku": "A1", "qty": 2}]\n}');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResponse['flowSimulationResult']>(null);

  const [codegen, setCodegen] = useState<CodegenBundle | null>(null);
  const [codePreviewTab, setCodePreviewTab] = useState<'csharp' | 'elsa' | 'ts' | 'openapi' | 'tests'>('csharp');
  const [ioDraftDir, setIoDraftDir] = useState<'input' | 'output'>('input');
  const [ioDraftName, setIoDraftName] = useState('');
  const [ioDraftType, setIoDraftType] = useState('string');
  const [ioDraftSource, setIoDraftSource] = useState('');
  const [paramDraftKind, setParamDraftKind] = useState<'route' | 'query'>('query');
  const [paramDraftName, setParamDraftName] = useState('');
  const [paramDraftType, setParamDraftType] = useState('string');

  useEffect(() => {
    const ctrl = new AbortController();
    listFlowOperators(session.token, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted && res.operators.length > 0) {
          setOperators(res.operators);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [session.token]);

  useEffect(() => {
    if (!bundle) return;
    const loaded = structuredClone(bundle.manifest.flows ?? []);
    setFlows(loaded);
    setActiveFlowId((prev) => (prev && loaded.some((f) => f.id === prev) ? prev : loaded[0]?.id ?? ''));
    setSelectedNodeId('');
    setSelectedEdgeId('');
    setDirty(false);
    setSimResult(null);
  }, [bundle]);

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
  const selectedEdge = useMemo(
    () => activeFlow?.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [activeFlow, selectedEdgeId]
  );

  const operatorMap = useMemo(() => {
    const m = new Map<FlowOperatorKind, OperatorMetadata>();
    for (const op of operators) m.set(op.kind, op);
    return m;
  }, [operators]);

  const visitedNodes = useMemo(() => new Set(simResult?.visitedNodeIds ?? []), [simResult]);
  const visitedEdges = useMemo(() => new Set(simResult?.visitedEdgeIds ?? []), [simResult]);

  const [rfNodes, setRfNodes] = useState<Array<Node<BfNodeData>>>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);

  useEffect(() => {
    if (!activeFlow) {
      setRfNodes([]);
      setRfEdges([]);
      return;
    }

    setRfNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      return activeFlow.nodes.map((node) => {
        const existing = prevMap.get(node.id);
        return {
          ...existing,
          id: node.id,
          type: 'businessOp',
          position: existing?.dragging ? existing.position : { x: node.x, y: node.y },
          selected: node.id === selectedNodeId,
          draggable: canEdit,
          data: {
            flowNode: node,
            meta: operatorMap.get(node.kind) ?? FALLBACK_OPERATORS[0],
            visited: visitedNodes.has(node.id),
          },
        };
      });
    });

    setRfEdges(
      activeFlow.edges.map((edge) => {
        const isVisited = visitedEdges.has(edge.id);
        const branch = edge.branch || 'default';
        const strokeColor = isVisited
          ? '#1d4ed8'
          : branch === 'true'
          ? '#16a34a'
          : branch === 'false' || branch === 'catch'
          ? '#dc2626'
          : branch === 'loop'
          ? '#0284c7'
          : '#64748b';
        const edgeLabel =
          edge.caseValue ? `case: ${edge.caseValue}` : edge.label || (branch !== 'default' ? branch.toUpperCase() : undefined);

        return {
          id: edge.id,
          source: edge.fromNodeId,
          target: edge.toNodeId,
          sourceHandle: branch,
          targetHandle: 'in',
          selected: edge.id === selectedEdgeId,
          animated: isVisited,
          label: edgeLabel,
          style: {
            stroke: strokeColor,
            strokeWidth: isVisited ? 3 : 2,
          },
          labelStyle: {
            fontSize: 10,
            fontWeight: 700,
            fill: strokeColor,
            fontFamily: 'JetBrains Mono, monospace',
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: strokeColor,
            width: 16,
            height: 16,
          },
        };
      })
    );
  }, [activeFlow, selectedNodeId, selectedEdgeId, canEdit, operatorMap, visitedNodes, visitedEdges]);

  const mutateActiveFlow = useCallback(
    (updater: (flow: BusinessFlowDef) => BusinessFlowDef) => {
      setFlows((prev) => prev.map((f) => (f.id === activeFlowId ? updater(f) : f)));
      setDirty(true);
      setStatusMsg('');
      setErrorMsg('');
    },
    [activeFlowId]
  );

  const onNodesChange: OnNodesChange<Node<BfNodeData>> = useCallback(
    (changes) => {
      setRfNodes((prev) => changes.applyTo(prev));

      if (!activeFlow) return;
      const removeChanges = changes.getByType('remove');
      const positionChanges = changes.getByType('position').filter((c) => c.position && !c.dragging);
      if (removeChanges.length === 0 && positionChanges.length === 0) return;

      const removedIds = new Set(removeChanges.map((c) => c.id));
      const movedPositions = new Map(
        positionChanges.map((c) => [c.id, { x: Math.round(c.position!.x), y: Math.round(c.position!.y) }])
      );

      const hasChange =
        activeFlow.nodes.some((n) => removedIds.has(n.id)) ||
        activeFlow.nodes.some((n) => {
          const p = movedPositions.get(n.id);
          return Boolean(p && (p.x !== n.x || p.y !== n.y));
        });
      if (!hasChange) return;

      setFlows((prev) =>
        prev.map((f) => {
          if (f.id !== activeFlowId) return f;
          const nextNodes = f.nodes
            .filter((n) => !removedIds.has(n.id))
            .map((n) => {
              const p = movedPositions.get(n.id);
              return p && (p.x !== n.x || p.y !== n.y) ? { ...n, x: p.x, y: p.y } : n;
            });
          const nextIds = new Set(nextNodes.map((n) => n.id));
          const nextEdges =
            nextNodes.length !== f.nodes.length
              ? f.edges.filter((e) => nextIds.has(e.fromNodeId) && nextIds.has(e.toNodeId))
              : f.edges;
          return { ...f, nodes: nextNodes, edges: nextEdges };
        })
      );
      setDirty(true);
    },
    [activeFlow, activeFlowId]
  );

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changes) => {
      setRfEdges((prev) => changes.applyTo(prev));

      if (!activeFlow) return;
      const removeChanges = changes.getByType('remove');
      if (removeChanges.length === 0) return;

      const removedIds = new Set(removeChanges.map((c) => c.id));
      if (!activeFlow.edges.some((e) => removedIds.has(e.id))) return;

      mutateActiveFlow((flow) => ({
        ...flow,
        edges: flow.edges.filter((e) => !removedIds.has(e.id)),
      }));
      if (selectedEdgeId && removedIds.has(selectedEdgeId)) {
        setSelectedEdgeId('');
      }
    },
    [activeFlow, mutateActiveFlow, selectedEdgeId]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!canEdit || !activeFlow || !connection.source || !connection.target) return;
      if (connection.source === connection.target) return;
      const branch = (connection.sourceHandle || 'default') as NonNullable<FlowEdgeDef['branch']>;
      const sourceNode = activeFlow.nodes.find((n) => n.id === connection.source);
      const firstCase = sourceNode?.kind === 'switch' ? sourceNode.config?.switchCases?.[0] || 'VIP' : undefined;

      mutateActiveFlow((flow) => {
        const allowMultiple = branch === 'case' || branch === 'parallel';
        const filtered = allowMultiple
          ? flow.edges
          : flow.edges.filter((e) => !(e.fromNodeId === connection.source && (e.branch || 'default') === branch));

        const nextEdge: FlowEdgeDef = {
          id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          fromNodeId: connection.source,
          toNodeId: connection.target,
          branch,
          ...(branch === 'case' && firstCase ? { caseValue: firstCase, label: firstCase } : {}),
          ...(branch === 'true' ? { label: 'True' } : branch === 'false' ? { label: 'False' } : {}),
        };
        return { ...flow, edges: [...filtered, nextEdge] };
      });
    },
    [canEdit, activeFlow, mutateActiveFlow]
  );

  if (!bundle) {
    return (
      <div className="surface">
        Select a project from Overview to design visual business flows and export runnable applications.
      </div>
    );
  }

  function handleAddFlow() {
    if (!bundle) return;
    const starter = createStarterFlow(bundle.manifest, flows.length + 1);
    setFlows((prev) => [...prev, starter]);
    setActiveFlowId(starter.id);
    setSelectedNodeId(starter.nodes[0]?.id ?? '');
    setSelectedEdgeId('');
    setDirty(true);
    setSimResult(null);
    setStatusMsg(`Created diagram '${starter.name}'. Drag operators or click Save & Generate Code.`);
  }

  async function handleGenerateFromPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !bundle || drafting || promptText.trim().length < 3) return;
    setDrafting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await draftFlowFromPrompt(session.token, bundle.project.id, promptText.trim());
      setFlows((prev) => [...prev, res.flow]);
      setActiveFlowId(res.flow.id);
      setSelectedNodeId(res.flow.nodes[0]?.id ?? '');
      setSelectedEdgeId('');
      setDirty(true);
      setSimResult(null);
      setPromptText('');
      setStatusMsg(
        `Drafted flow '${res.flow.name}' (${res.flow.nodes.length} nodes) from description. Inspect & click Save & Generate Code.`
      );
      requestAnimationFrame(() => {
        requestAnimationFrame(() => reactFlow.fitView({ padding: 0.16 }));
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDrafting(false);
    }
  }

  function spawnOperatorNode(kind: FlowOperatorKind, x: number, y: number) {
    if (!activeFlow || !bundle) return;
    const meta = operatorMap.get(kind) ?? FALLBACK_OPERATORS[0];
    const defaultEntity = activeFlow.entityId || bundle.manifest.entities[0]?.name || 'Record';
    const config: FlowNodeConfig = structuredClone(meta.defaultConfig);
    if (kind === 'start') {
      config.entityId = defaultEntity;
      config.triggerPath = `/api/${bundle.manifest.project}/${activeFlow.name.toLowerCase()}`;
    } else if (kind === 'execution') {
      config.target = defaultEntity;
    } else if (kind === 'validation' && bundle.manifest.rules?.[0]) {
      config.ruleId = bundle.manifest.rules[0].id;
    } else if (kind === 'stateTransition' && bundle.manifest.workflows?.[0]) {
      config.workflowId = bundle.manifest.workflows[0].id;
      config.triggerId = bundle.manifest.workflows[0].transitions[0]?.triggerId || '';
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
    setSelectedEdgeId('');
  }

  function handleCanvasDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!canEdit || !activeFlow) return;
    const kind = event.dataTransfer.getData('application/x-bf-operator') as FlowOperatorKind;
    if (!kind || !operatorMap.has(kind)) return;
    const pos = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    spawnOperatorNode(kind, pos.x - 100, pos.y - 45);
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
          x: 40 + col * 265,
          y: 65 + row * 155,
        };
      }),
    }));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => reactFlow.fitView({ padding: 0.16 }));
    });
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

  function updateEdgeById(edgeId: string, patch: Partial<FlowEdgeDef>) {
    mutateActiveFlow((flow) => ({
      ...flow,
      edges: flow.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
    }));
  }

  function handleDeleteEdge(edgeId: string) {
    if (!canEdit) return;
    mutateActiveFlow((flow) => ({
      ...flow,
      edges: flow.edges.filter((e) => e.id !== edgeId),
    }));
    if (selectedEdgeId === edgeId) setSelectedEdgeId('');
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
          else if (n.kind === 'stateTransition') steps.push('save');
          else if (n.kind === 'notification') steps.push(`background:${n.config?.notificationChannel || 'email'}`);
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
        const triggerMethod = startNode?.config?.triggerMethod || 'POST';
        const featureId = activeFlow.featureId || `FLOW.${activeFlow.id}`;
        const existingIdx = (nextManifest.features ?? []).findIndex((f) => f.id === featureId);
        const generatedFeat: FeatureDef = {
          id: featureId,
          name: activeFlow.name.replace(/[^A-Za-z0-9_]/g, '') || 'FlowAction',
          entityId: activeFlow.entityId || startNode?.config?.entityId || nextManifest.entities[0]?.name,
          kind: triggerMethod === 'GET' ? 'query' : 'action',
          implementation: 'custom',
          steps: Array.from(new Set(steps)),
          api: startNode?.config?.triggerPath
            ? {
                method: triggerMethod,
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
      setStatusMsg(`Saved revision #${saved.revision.revisionNumber} · IR ${saved.ir.irDigest.slice(0, 10)}`);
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

  async function handleExportZip() {
    if (!bundle || exporting) return;
    setExporting(true);
    setErrorMsg('');
    try {
      if (dirty && canEdit) {
        await handleSaveManifestFlows();
      }
      const blob = await exportProjectZip(session.token, bundle.project.id);
      triggerBlobDownload(blob, `${bundle.project.id}-standalone-app.zip`);
      setStatusMsg(`Exported ${bundle.project.id}-standalone-app.zip (.NET + React + SQL + Elsa + Docker).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  const codePreviewContent = !codegen
    ? 'Compile preview loads once the project manifest is ready...'
    : codePreviewTab === 'csharp'
    ? codegen.artifacts.csharpEndpoints
    : codePreviewTab === 'elsa'
    ? codegen.artifacts.elsaDefinitionsJson
    : codePreviewTab === 'ts'
    ? codegen.artifacts.typescriptClient
    : codePreviewTab === 'openapi'
    ? codegen.artifacts.openApiJson
    : codegen.artifacts.nunitTests;

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Business Flow & Logic Designer</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{flows.length} flows</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{operators.length} operators</span>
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
              setSelectedEdgeId('');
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
          <button className="secondary" disabled={exporting} onClick={handleExportZip}>
            {exporting ? 'Packaging...' : 'Export App (.zip)'}
          </button>
        </div>
      </div>

      {canEdit && (
        <form className="surface flow-draft-bar" onSubmit={handleGenerateFromPrompt}>
          <div style={{ display: 'grid', gap: 4, flex: 1 }}>
            <label htmlFor="nl-flow-prompt" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Natural-Language Flow Draft (generates typed nodes & edges, then compiles to C# / Elsa / OpenAPI)
            </label>
            <input
              id="nl-flow-prompt"
              placeholder="e.g. Validate customer email, if deal amount >= 1000 transition workflow and send approval email, else save..."
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
            />
          </div>
          <button type="submit" disabled={drafting || promptText.trim().length < 3}>
            {drafting ? 'Drafting Flow...' : 'Generate Flow Draft'}
          </button>
        </form>
      )}

      {errorMsg && <p role="alert" className="error-text">{errorMsg}</p>}
      {statusMsg && <p role="status" className="success-text">{statusMsg}</p>}

      {!activeFlow ? (
        <section className="surface" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>No Visual Business Flow Defined</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Create a starter flow or describe a business rule above to generate an executable React Flow diagram compiled into C#, Elsa Workflows 3.x, OpenAPI, TypeScript, and NUnit tests.
          </p>
          {canEdit && (
            <button onClick={handleAddFlow}>Create Starter Business Flow</button>
          )}
        </section>
      ) : (
        <>
          <div className="flow-studio-layout">
            {/* Left Categorized Operator Palette */}
            <aside className="operator-palette" aria-label="Flow operator palette">
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                OPERATOR REGISTRY (DRAG OR CLICK)
              </div>
              {CATEGORY_ORDER.map((category) => {
                const items = operators.filter((o) => o.category === category);
                if (items.length === 0) return null;
                return (
                  <div key={category} className="palette-group">
                    <div className="palette-group-label">{category}</div>
                    {items.map((op) => (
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
                          const offset = (activeFlow.nodes.length % 5) * 34;
                          spawnOperatorNode(op.kind, 140 + offset, 110 + offset);
                        }}
                      >
                        <span className="palette-item-title" style={{ color: op.accentColor }}>
                          + {op.title}
                        </span>
                        <span className="palette-item-desc">{op.description}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
              {canEdit && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 12, fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={syncToFeature}
                    onChange={(e) => setSyncToFeature(e.target.checked)}
                  />
                  Sync Start trigger to Feature catalog
                </label>
              )}
            </aside>

            {/* Interactive React Flow Canvas */}
            <section
              ref={canvasWrapRef}
              className="flow-rf-wrap"
              aria-label="React Flow diagram canvas"
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={handleCanvasDrop}
            >
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_ev, node) => {
                  setSelectedNodeId(node.id);
                  setSelectedEdgeId('');
                }}
                onEdgeClick={(_ev, edge) => {
                  setSelectedEdgeId(edge.id);
                  setSelectedNodeId('');
                }}
                onPaneClick={() => {
                  setSelectedNodeId('');
                  setSelectedEdgeId('');
                }}
                fitView
                fitViewOptions={{ padding: 0.16 }}
                deleteKeyCode={canEdit ? ['Backspace', 'Delete'] : []}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#cbd5e1" />
                <Controls showInteractive={false} />
                <MiniMap
                  pannable
                  zoomable
                  nodeStrokeWidth={2}
                  style={{ border: '1px solid var(--border-hairline)', borderRadius: 6 }}
                />
              </ReactFlow>
            </section>

            {/* Right Node / Edge Inspector */}
            <aside className="flow-inspector" aria-label="Node and edge inspector">
              {selectedEdge ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ margin: 0, fontSize: 15 }}>Connection Properties</h2>
                    {canEdit && (
                      <button
                        type="button"
                        className="danger"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => handleDeleteEdge(selectedEdge.id)}
                      >
                        Delete Edge
                      </button>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {selectedEdge.fromNodeId} → {selectedEdge.toNodeId} · {(selectedEdge.branch || 'default').toUpperCase()}
                  </div>
                  <label>
                    Edge Label
                    <input
                      disabled={!canEdit}
                      value={selectedEdge.label || ''}
                      onChange={(e) => updateEdgeById(selectedEdge.id, { label: e.target.value })}
                    />
                  </label>
                  {selectedEdge.branch === 'case' && (
                    <label>
                      Switch Case Match Value
                      <input
                        disabled={!canEdit}
                        className="mono"
                        value={selectedEdge.caseValue || ''}
                        onChange={(e) => updateEdgeById(selectedEdge.id, { caseValue: e.target.value, label: e.target.value })}
                      />
                    </label>
                  )}
                </>
              ) : selectedNode ? (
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
                    {selectedNode.kind.toUpperCase()} · {operatorMap.get(selectedNode.kind)?.elsaActivityType}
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

                      <div className="bf-schema-editor">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                            ROUTE &amp; QUERY PARAMS
                          </span>
                          {canEdit && (
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                type="button"
                                className="secondary"
                                style={{ padding: '2px 6px', fontSize: 11 }}
                                onClick={() => {
                                  const routeParams = [...(selectedNode.config?.routeParams ?? [])];
                                  if (!routeParams.some((p) => p.name === 'id')) {
                                    routeParams.push({ name: 'id', type: 'string', required: true });
                                  }
                                  const basePath = (selectedNode.config?.triggerPath || '/api/items').replace(/\/\{id\}$/, '');
                                  updateSelectedNode({}, {
                                    triggerMethod: 'GET',
                                    triggerPath: `${basePath}/{id}`,
                                    routeParams,
                                  });
                                }}
                              >
                                + {'{id}'} Route
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                style={{ padding: '2px 6px', fontSize: 11 }}
                                onClick={() => {
                                  const queryParams = [...(selectedNode.config?.queryParams ?? [])];
                                  for (const p of [
                                    { name: 'search', type: 'string', required: false },
                                    { name: 'page', type: 'int', required: false },
                                    { name: 'pageSize', type: 'int', required: false },
                                  ]) {
                                    if (!queryParams.some((q) => q.name === p.name)) queryParams.push(p);
                                  }
                                  updateSelectedNode({}, { triggerMethod: 'GET', queryParams });
                                }}
                              >
                                + Paging Params
                              </button>
                            </div>
                          )}
                        </div>
                        {[...(selectedNode.config?.routeParams ?? []).map((p) => ({ ...p, kind: 'route' as const })), ...(selectedNode.config?.queryParams ?? []).map((p) => ({ ...p, kind: 'query' as const }))].map((p) => (
                          <div key={`${p.kind}-${p.name}`} className="bf-schema-row">
                            <span className="mono" style={{ fontSize: 11 }}>
                              [{p.kind}] {p.name}: {p.type}
                            </span>
                            {canEdit && (
                              <button
                                type="button"
                                className="danger"
                                style={{ padding: '1px 6px', fontSize: 11 }}
                                onClick={() => {
                                  if (p.kind === 'route') {
                                    updateSelectedNode({}, {
                                      routeParams: (selectedNode.config?.routeParams ?? []).filter((x) => x.name !== p.name),
                                    });
                                  } else {
                                    updateSelectedNode({}, {
                                      queryParams: (selectedNode.config?.queryParams ?? []).filter((x) => x.name !== p.name),
                                    });
                                  }
                                }}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                        {canEdit && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <select
                              aria-label="Parameter Kind"
                              value={paramDraftKind}
                              onChange={(e) => setParamDraftKind(e.target.value as 'route' | 'query')}
                              style={{ width: 76, fontSize: 11 }}
                            >
                              <option value="query">query</option>
                              <option value="route">route</option>
                            </select>
                            <input
                              aria-label="Parameter Name"
                              placeholder="name"
                              className="mono"
                              value={paramDraftName}
                              onChange={(e) => setParamDraftName(e.target.value)}
                              style={{ flex: 1, minWidth: 70, fontSize: 11 }}
                            />
                            <select
                              aria-label="Parameter Type"
                              value={paramDraftType}
                              onChange={(e) => setParamDraftType(e.target.value)}
                              style={{ width: 74, fontSize: 11 }}
                            >
                              <option value="string">string</option>
                              <option value="int">int</option>
                              <option value="uuid">uuid</option>
                              <option value="bool">bool</option>
                            </select>
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: '2px 8px', fontSize: 11 }}
                              onClick={() => {
                                const trimmed = paramDraftName.trim();
                                if (!trimmed) return;
                                const nextField: FlowPortField = {
                                  name: trimmed,
                                  type: paramDraftType,
                                  required: paramDraftKind === 'route',
                                };
                                if (paramDraftKind === 'route') {
                                  const next = [...(selectedNode.config?.routeParams ?? []).filter((x) => x.name !== trimmed), nextField];
                                  updateSelectedNode({}, { routeParams: next });
                                } else {
                                  const next = [...(selectedNode.config?.queryParams ?? []).filter((x) => x.name !== trimmed), nextField];
                                  updateSelectedNode({}, { queryParams: next });
                                }
                                setParamDraftName('');
                              }}
                            >
                              + Param
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {(selectedNode.kind === 'variable' || selectedNode.kind === 'transform') && (
                    <>
                      <label>
                        Target Variable Name
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.varName || ''}
                          onChange={(e) => updateSelectedNode({}, { varName: e.target.value })}
                        />
                      </label>
                      {selectedNode.kind === 'variable' ? (
                        <>
                          <label>
                            Type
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
                            Expression
                            <input
                              disabled={!canEdit}
                              className="mono"
                              value={selectedNode.config?.expression || ''}
                              onChange={(e) => updateSelectedNode({}, { expression: e.target.value })}
                            />
                          </label>
                        </>
                      ) : (
                        <label>
                          Field Mapping (JSON key -&gt; expression)
                          <textarea
                            disabled={!canEdit}
                            className="mono"
                            style={{ minHeight: 72 }}
                            value={JSON.stringify(selectedNode.config?.transformMapping ?? {}, null, 2)}
                            onChange={(e) => {
                              try {
                                const parsed = JSON.parse(e.target.value) as Record<string, string>;
                                updateSelectedNode({}, { transformMapping: parsed });
                              } catch {
                                // Ignore incomplete JSON while typing
                              }
                            }}
                          />
                        </label>
                      )}
                    </>
                  )}

                  {(selectedNode.kind === 'condition' || selectedNode.kind === 'while') && (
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
                      {selectedNode.kind === 'while' && (
                        <label>
                          Max Iterations Guard
                          <input
                            disabled={!canEdit}
                            type="number"
                            min={1}
                            max={100}
                            value={selectedNode.config?.maxIterations ?? 10}
                            onChange={(e) => updateSelectedNode({}, { maxIterations: Number(e.target.value) || 10 })}
                          />
                        </label>
                      )}
                    </>
                  )}

                  {selectedNode.kind === 'switch' && (
                    <>
                      <label>
                        Switch Expression
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.leftOperand || ''}
                          onChange={(e) => updateSelectedNode({}, { leftOperand: e.target.value })}
                        />
                      </label>
                      <label>
                        Cases (comma separated)
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={(selectedNode.config?.switchCases ?? []).join(', ')}
                          onChange={(e) =>
                            updateSelectedNode(
                              {},
                              {
                                switchCases: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              }
                            )
                          }
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'forEach' && (
                    <>
                      <label>
                        Collection Expression
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.collectionExpression || ''}
                          onChange={(e) => updateSelectedNode({}, { collectionExpression: e.target.value })}
                        />
                      </label>
                      <label>
                        Item Variable Name
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.itemVarName || 'item'}
                          onChange={(e) => updateSelectedNode({}, { itemVarName: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'delay' && (
                    <label>
                      Delay Duration (ms)
                      <input
                        disabled={!canEdit}
                        type="number"
                        min={0}
                        value={selectedNode.config?.delayMs ?? 1000}
                        onChange={(e) => updateSelectedNode({}, { delayMs: Number(e.target.value) || 0 })}
                      />
                    </label>
                  )}

                  {selectedNode.kind === 'subflow' && (
                    <label>
                      Target BusinessFlow
                      <select
                        disabled={!canEdit}
                        value={selectedNode.config?.subflowId || ''}
                        onChange={(e) => updateSelectedNode({}, { subflowId: e.target.value })}
                      >
                        <option value="">Select Subflow...</option>
                        {flows
                          .filter((f) => f.id !== activeFlow.id)
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.id})
                            </option>
                          ))}
                      </select>
                    </label>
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
                      <label>
                        Error Message
                        <input
                          disabled={!canEdit}
                          value={selectedNode.config?.errorMessage || ''}
                          onChange={(e) => updateSelectedNode({}, { errorMessage: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'execution' && (
                    <>
                      <label>
                        Operation Kind
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.executionKind || 'save'}
                          onChange={(e) =>
                            updateSelectedNode({}, { executionKind: e.target.value as FlowNodeConfig['executionKind'] })
                          }
                        >
                          <option value="save">Save to Database (EF Core)</option>
                          <option value="query">Query Entity Set</option>
                          <option value="external-api">External HTTP API (Resilient)</option>
                          <option value="background">Enqueue Outbox / Background Job</option>
                          <option value="call-feature">Invoke Business Feature</option>
                          <option value="compute">Compute Service</option>
                        </select>
                      </label>
                      <label>
                        Target Entity / Service
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.target || ''}
                          onChange={(e) => updateSelectedNode({}, { target: e.target.value })}
                        />
                      </label>
                      {selectedNode.config?.executionKind === 'query' && (
                        <>
                          <label>
                            Query Mode
                            <select
                              disabled={!canEdit}
                              value={selectedNode.config?.queryMode || 'list'}
                              onChange={(e) =>
                                updateSelectedNode({}, { queryMode: e.target.value as FlowNodeConfig['queryMode'] })
                              }
                            >
                              <option value="list">List (Filter + Sort + PagedResult)</option>
                              <option value="detail">Detail (Single By Id / 404)</option>
                              <option value="count">Count (Aggregate)</option>
                            </select>
                          </label>
                          <label>
                            {selectedNode.config?.queryMode === 'detail' ? 'Lookup Key Expression' : 'Search / Filter Expression'}
                            <input
                              disabled={!canEdit}
                              className="mono"
                              placeholder={selectedNode.config?.queryMode === 'detail' ? 'input.id' : 'input.search'}
                              value={selectedNode.config?.queryFilter || ''}
                              onChange={(e) => updateSelectedNode({}, { queryFilter: e.target.value })}
                            />
                          </label>
                          {selectedNode.config?.queryMode !== 'detail' && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                              <label>
                                Page Expr
                                <input
                                  disabled={!canEdit}
                                  className="mono"
                                  placeholder="input.page"
                                  value={selectedNode.config?.queryPage || ''}
                                  onChange={(e) => updateSelectedNode({}, { queryPage: e.target.value })}
                                />
                              </label>
                              <label>
                                Page Size Expr
                                <input
                                  disabled={!canEdit}
                                  className="mono"
                                  placeholder="input.pageSize"
                                  value={selectedNode.config?.queryPageSize || ''}
                                  onChange={(e) => updateSelectedNode({}, { queryPageSize: e.target.value })}
                                />
                              </label>
                            </div>
                          )}
                          <label>
                            Sort Expression
                            <input
                              disabled={!canEdit}
                              className="mono"
                              placeholder="input.sort or Name asc"
                              value={selectedNode.config?.querySort || ''}
                              onChange={(e) => updateSelectedNode({}, { querySort: e.target.value })}
                            />
                          </label>
                        </>
                      )}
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

                  {selectedNode.kind === 'stateTransition' && (
                    <>
                      <label>
                        Workflow State Machine
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.workflowId || ''}
                          onChange={(e) => updateSelectedNode({}, { workflowId: e.target.value })}
                        >
                          <option value="">Select Workflow...</option>
                          {(bundle.manifest.workflows ?? []).map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({w.id})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Trigger ID
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.triggerId || ''}
                          onChange={(e) => updateSelectedNode({}, { triggerId: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'notification' && (
                    <>
                      <label>
                        Channel
                        <select
                          disabled={!canEdit}
                          value={selectedNode.config?.notificationChannel || 'email'}
                          onChange={(e) =>
                            updateSelectedNode(
                              {},
                              { notificationChannel: e.target.value as FlowNodeConfig['notificationChannel'] }
                            )
                          }
                        >
                          <option value="email">email</option>
                          <option value="webhook">webhook</option>
                          <option value="in-app">in-app</option>
                        </select>
                      </label>
                      <label>
                        Recipient Expression
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.recipientExpression || ''}
                          onChange={(e) => updateSelectedNode({}, { recipientExpression: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  {selectedNode.kind === 'tryCatch' && (
                    <label>
                      Retry Count
                      <input
                        disabled={!canEdit}
                        type="number"
                        min={0}
                        max={5}
                        value={selectedNode.config?.retryCount ?? 2}
                        onChange={(e) => updateSelectedNode({}, { retryCount: Number(e.target.value) || 0 })}
                      />
                    </label>
                  )}

                  {selectedNode.kind === 'end' && (
                    <>
                      <label>
                        HTTP Status Code
                        <input
                          disabled={!canEdit}
                          type="number"
                          min={200}
                          max={599}
                          value={selectedNode.config?.statusCode ?? 200}
                          onChange={(e) => updateSelectedNode({}, { statusCode: Number(e.target.value) || 200 })}
                        />
                      </label>
                      <label>
                        Output Expression
                        <input
                          disabled={!canEdit}
                          className="mono"
                          value={selectedNode.config?.outputExpression || ''}
                          onChange={(e) => updateSelectedNode({}, { outputExpression: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  <hr className="divider" />
                  <div className="bf-schema-editor">
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                      DATAFLOW I/O CONTRACT
                    </div>

                    {(() => {
                      const incomingEdges = activeFlow.edges.filter((e) => e.toNodeId === selectedNode.id);
                      const upstreamChoices: FlowPortField[] = [];
                      const seenUpstream = new Set<string>();
                      for (const inc of incomingEdges) {
                        const prevNode = activeFlow.nodes.find((n) => n.id === inc.fromNodeId);
                        if (!prevNode) continue;
                        for (const field of collectNodeDeclaredOutputs(prevNode, operatorMap.get(prevNode.kind))) {
                          if (!seenUpstream.has(field.name)) {
                            seenUpstream.add(field.name);
                            upstreamChoices.push(field);
                          }
                        }
                      }
                      const bindUpstreamField = (fieldName: string) => {
                        const expr = selectedNode.kind === 'start' ? `input.${fieldName}` : fieldName.startsWith('input.') ? fieldName : fieldName;
                        if (selectedNode.kind === 'condition' || selectedNode.kind === 'while' || selectedNode.kind === 'validation' || selectedNode.kind === 'switch') {
                          updateSelectedNode({}, { leftOperand: expr });
                        } else if (selectedNode.kind === 'variable') {
                          updateSelectedNode({}, { expression: expr });
                        } else if (selectedNode.kind === 'execution' && selectedNode.config?.executionKind === 'query') {
                          updateSelectedNode({}, { queryFilter: expr });
                        } else if (selectedNode.kind === 'end') {
                          updateSelectedNode({}, { outputExpression: expr });
                        } else if (selectedNode.kind === 'forEach') {
                          updateSelectedNode({}, { collectionExpression: expr });
                        }
                        setStatusMsg(`Bound upstream field '${expr}' onto ${selectedNode.label}.`);
                      };

                      return upstreamChoices.length > 0 ? (
                        <div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>
                            Upstream outputs (click to bind):
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {upstreamChoices.map((u) => (
                              <button
                                key={u.name}
                                type="button"
                                className="bf-io-chip"
                                disabled={!canEdit}
                                onClick={() => bindUpstreamField(u.name)}
                                title={`Bind ${u.name} (${u.type})`}
                              >
                                {u.name}: {u.type}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null;
                    })()}

                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}>Inputs ({(selectedNode.inputSchema ?? []).length})</div>
                      {(selectedNode.inputSchema ?? []).map((f) => (
                        <div key={`in-${f.name}`} className="bf-schema-row">
                          <span className="mono" style={{ fontSize: 11 }}>
                            {f.name}: {f.type} {f.source ? `← ${f.source}` : ''}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              className="danger"
                              style={{ padding: '1px 6px', fontSize: 11 }}
                              onClick={() =>
                                updateSelectedNode({
                                  inputSchema: (selectedNode.inputSchema ?? []).filter((x) => x.name !== f.name),
                                })
                              }
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}>Outputs ({(selectedNode.outputSchema ?? []).length})</div>
                      {(selectedNode.outputSchema ?? []).map((f) => (
                        <div key={`out-${f.name}`} className="bf-schema-row">
                          <span className="mono" style={{ fontSize: 11 }}>
                            {f.name}: {f.type}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              className="danger"
                              style={{ padding: '1px 6px', fontSize: 11 }}
                              onClick={() =>
                                updateSelectedNode({
                                  outputSchema: (selectedNode.outputSchema ?? []).filter((x) => x.name !== f.name),
                                })
                              }
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {canEdit && (
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <select
                          aria-label="IO Direction"
                          value={ioDraftDir}
                          onChange={(e) => setIoDraftDir(e.target.value as 'input' | 'output')}
                          style={{ width: 78, fontSize: 11 }}
                        >
                          <option value="input">Input</option>
                          <option value="output">Output</option>
                        </select>
                        <input
                          aria-label="IO Field Name"
                          placeholder="field"
                          className="mono"
                          value={ioDraftName}
                          onChange={(e) => setIoDraftName(e.target.value)}
                          style={{ flex: 1, minWidth: 68, fontSize: 11 }}
                        />
                        <select
                          aria-label="IO Field Type"
                          value={ioDraftType}
                          onChange={(e) => setIoDraftType(e.target.value)}
                          style={{ width: 76, fontSize: 11 }}
                        >
                          <option value="string">string</option>
                          <option value="number">number</option>
                          <option value="int">int</option>
                          <option value="decimal">decimal</option>
                          <option value="bool">bool</option>
                          <option value="object">object</option>
                          <option value="array">array</option>
                          <option value="uuid">uuid</option>
                        </select>
                        {ioDraftDir === 'input' && (
                          <input
                            aria-label="IO Source Expression"
                            placeholder="source expr"
                            className="mono"
                            value={ioDraftSource}
                            onChange={(e) => setIoDraftSource(e.target.value)}
                            style={{ flex: 1, minWidth: 80, fontSize: 11 }}
                          />
                        )}
                        <button
                          type="button"
                          className="secondary"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => {
                            const name = ioDraftName.trim();
                            if (!name) return;
                            const entry: FlowPortField = {
                              name,
                              type: ioDraftType,
                              ...(ioDraftDir === 'input' && ioDraftSource.trim() ? { source: ioDraftSource.trim() } : {}),
                            };
                            if (ioDraftDir === 'input') {
                              updateSelectedNode({
                                inputSchema: [...(selectedNode.inputSchema ?? []).filter((x) => x.name !== name), entry],
                              });
                            } else {
                              updateSelectedNode({
                                outputSchema: [...(selectedNode.outputSchema ?? []).filter((x) => x.name !== name), entry],
                              });
                            }
                            setIoDraftName('');
                            setIoDraftSource('');
                          }}
                        >
                          + Port
                        </button>
                      </div>
                    )}
                  </div>

                  <hr className="divider" />
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' }}>OUTGOING EDGES</div>
                  {activeFlow.edges.filter((e) => e.fromNodeId === selectedNode.id).length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Drag from right handles on this node to another node&apos;s left port to connect.
                    </div>
                  ) : (
                    activeFlow.edges
                      .filter((e) => e.fromNodeId === selectedNode.id)
                      .map((edge) => {
                        const targetNode = activeFlow.nodes.find((n) => n.id === edge.toNodeId);
                        return (
                          <div
                            key={edge.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: 12,
                              gap: 6,
                            }}
                          >
                            <span className="mono">
                              [{(edge.caseValue || edge.branch || 'default').toUpperCase()}] → {targetNode?.label ?? edge.toNodeId}
                            </span>
                            {canEdit && (
                              <button
                                type="button"
                                className="danger"
                                style={{ padding: '2px 7px', fontSize: 11 }}
                                onClick={() => handleDeleteEdge(edge.id)}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        );
                      })
                  )}
                </>
              ) : (
                <>
                  <h2 style={{ margin: 0, fontSize: 15 }}>Flow Definition Metadata</h2>
                  <label>
                    Flow Name (C# Class & Method)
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
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Select any operator node or wire on the canvas to configure parameters, or drag new operators from the left palette.
                  </div>
                </>
              )}
            </aside>
          </div>

          <div className="grid-2">
            <section className="surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Flow Execution Simulator</h2>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ page: 1, pageSize: 5, search: '' })}
                  >
                    Test List
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ id: '1' })}
                  >
                    Test Detail (Id=1)
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ amount: 2500, tier: 'VIP', email: 'vip@company.com', items: [{ sku: 'A1' }] })}
                  >
                    Test High-Value
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => handleRunFlowSimulation({ amount: 250, tier: 'Standard', email: 'std@company.com', items: [] })}
                  >
                    Test Low-Value
                  </button>
                  <button type="button" disabled={simulating} onClick={() => handleRunFlowSimulation()}>
                    {simulating ? 'Running...' : 'Run Simulation'}
                  </button>
                </div>
              </div>
              <label>
                JSON Input Payload
                <textarea
                  className="mono"
                  style={{ minHeight: 84 }}
                  value={simInputText}
                  onChange={(e) => setSimInputText(e.target.value)}
                />
              </label>

              {simResult && (
                <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
                  <div className="meta-line">
                    <span className={simResult.outcome === 'completed' ? 'status-pass' : 'status-fail'}>
                      Outcome: {simResult.outcome.toUpperCase()} (HTTP {simResult.statusCode})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="mono">Result: {JSON.stringify(simResult.output)}</span>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th className="num-col">#</th>
                        <th>Operator</th>
                        <th>Branch / Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {simResult.stepsTrace.map((st, idx) => (
                        <tr key={`${st.nodeId}-${idx}`}>
                          <td className="num-col">{idx + 1}</td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{st.label}</div>
                            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{st.kind}</div>
                          </td>
                          <td className="mono" style={{ fontSize: 12 }}>
                            {st.branchTaken ? `[${st.branchTaken}] ` : ''}
                            {st.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Compiled Application Artifacts</h2>
                <div className="segmented">
                  <button className={codePreviewTab === 'csharp' ? 'active' : ''} onClick={() => setCodePreviewTab('csharp')}>
                    C# API
                  </button>
                  <button className={codePreviewTab === 'elsa' ? 'active' : ''} onClick={() => setCodePreviewTab('elsa')}>
                    Elsa 3.x JSON
                  </button>
                  <button className={codePreviewTab === 'ts' ? 'active' : ''} onClick={() => setCodePreviewTab('ts')}>
                    TS Client
                  </button>
                  <button className={codePreviewTab === 'openapi' ? 'active' : ''} onClick={() => setCodePreviewTab('openapi')}>
                    OpenAPI
                  </button>
                  <button className={codePreviewTab === 'tests' ? 'active' : ''} onClick={() => setCodePreviewTab('tests')}>
                    NUnit Tests
                  </button>
                </div>
              </div>
              <pre className="code-block" style={{ maxHeight: 340 }}>{codePreviewContent}</pre>
              <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="secondary" onClick={() => onJumpToCodegen(codePreviewTab === 'elsa' ? 'elsa-json' : 'csharp-api')}>
                  Inspect Full Codegen Studio
                </button>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export function FlowBuilderView(props: FlowBuilderViewProps) {
  return (
    <ReactFlowProvider>
      <FlowBuilderInner {...props} />
    </ReactFlowProvider>
  );
}
