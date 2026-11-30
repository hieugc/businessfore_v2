import type {
  BusinessFlowDef,
  BusinessManifest,
  FlowEdgeDef,
  FlowNodeDef,
  FlowOperatorKind,
  OperatorMetadata,
} from './contracts.ts';
import { toPascal, toSnake } from '../shared/hash.ts';

export const OPERATOR_REGISTRY: OperatorMetadata[] = [
  // Control Flow
  {
    kind: 'start',
    category: 'Control Flow',
    title: 'Start Trigger',
    description: 'HTTP / Webhook entry point & input payload schema',
    accentColor: '#1d4ed8',
    defaultLabel: 'Start Trigger',
    inputPorts: [],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.HttpEndpoint',
    csharpPattern: 'app.Map{Method}("{path}", ...)',
    defaultConfig: { triggerMethod: 'POST', triggerPath: '/api/flows/execute', entityId: '' },
  },
  {
    kind: 'condition',
    category: 'Control Flow',
    title: 'If / Else',
    description: 'Branch True or False based on comparison rule',
    accentColor: '#d97706',
    defaultLabel: 'If Condition',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'true', label: 'True', branch: 'true' },
      { id: 'false', label: 'False', branch: 'false' },
    ],
    elsaActivityType: 'Elsa.If',
    csharpPattern: 'if ({left} {op} {right}) { ... } else { ... }',
    defaultConfig: { leftOperand: 'totalAmount', operator: '>=', rightOperand: '1000' },
  },
  {
    kind: 'switch',
    category: 'Control Flow',
    title: 'Switch / Case',
    description: 'Multi-way branch by status, tier, or category',
    accentColor: '#b45309',
    defaultLabel: 'Switch Case',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'case', label: 'Case', branch: 'case' },
      { id: 'default', label: 'Default', branch: 'default' },
    ],
    elsaActivityType: 'Elsa.Switch',
    csharpPattern: 'switch ({left}) { case ...: default: ... }',
    defaultConfig: { leftOperand: 'input.tier', switchCases: ['VIP', 'Standard'] },
  },
  {
    kind: 'forEach',
    category: 'Control Flow',
    title: 'For Each',
    description: 'Iterate items in a collection or line-item list',
    accentColor: '#0369a1',
    defaultLabel: 'For Each Item',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'loop', label: 'Body', branch: 'loop' },
      { id: 'done', label: 'Done', branch: 'done' },
    ],
    elsaActivityType: 'Elsa.ForEach',
    csharpPattern: 'foreach (var {item} in {collection}) { ... }',
    defaultConfig: { collectionExpression: 'input.items', itemVarName: 'item', maxIterations: 50 },
  },
  {
    kind: 'while',
    category: 'Control Flow',
    title: 'While Loop',
    description: 'Repeat step while guard condition holds',
    accentColor: '#0284c7',
    defaultLabel: 'While Condition',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'loop', label: 'Loop', branch: 'loop' },
      { id: 'done', label: 'Exit', branch: 'done' },
    ],
    elsaActivityType: 'Elsa.While',
    csharpPattern: 'while ({condition}) { ... }',
    defaultConfig: { leftOperand: 'counter', operator: '<', rightOperand: '3', maxIterations: 10 },
  },
  {
    kind: 'parallel',
    category: 'Control Flow',
    title: 'Parallel Fork',
    description: 'Dispatch concurrent async branches',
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
    description: 'Converge multiple conditional branches into one step',
    accentColor: '#475569',
    defaultLabel: 'Merge Branches',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.Join',
    csharpPattern: '// Converged branch continuation',
    defaultConfig: {},
  },
  {
    kind: 'delay',
    category: 'Control Flow',
    title: 'Delay / Wait',
    description: 'Pause execution or schedule delayed continuation',
    accentColor: '#64748b',
    defaultLabel: 'Wait Timer',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Resume', branch: 'default' }],
    elsaActivityType: 'Elsa.Delay',
    csharpPattern: 'await Task.Delay(TimeSpan.FromMilliseconds({ms}), ct)',
    defaultConfig: { delayMs: 1000 },
  },
  {
    kind: 'subflow',
    category: 'Control Flow',
    title: 'Call Subflow',
    description: 'Invoke another reusable BusinessFlow by ID',
    accentColor: '#4338ca',
    defaultLabel: 'Run Subflow',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.RunWorkflow',
    csharpPattern: 'await _subflowDispatcher.RunAsync("{subflowId}", input, ct)',
    defaultConfig: { subflowId: '', assignResultTo: 'subflowResult' },
  },
  {
    kind: 'end',
    category: 'Control Flow',
    title: 'End / Return',
    description: 'Terminate flow and return typed HTTP status & payload',
    accentColor: '#dc2626',
    defaultLabel: 'Return Response',
    inputPorts: ['in'],
    outputPorts: [],
    elsaActivityType: 'Elsa.WriteHttpResponse',
    csharpPattern: 'return Results.Json(result, statusCode: {statusCode});',
    defaultConfig: { statusCode: 200, outputExpression: '"Completed"' },
  },

  // Data Operations
  {
    kind: 'variable',
    category: 'Data Operations',
    title: 'Set Variable',
    description: 'Assign or compute typed scalar flow variable',
    accentColor: '#0284c7',
    defaultLabel: 'Set Variable',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.SetVariable',
    csharpPattern: 'var {varName} = {expression};',
    defaultConfig: { varName: 'totalAmount', varType: 'decimal', expression: 'input.amount' },
  },
  {
    kind: 'transform',
    category: 'Data Operations',
    title: 'Map / Transform',
    description: 'Map entity fields or DTO properties cleanly',
    accentColor: '#0891b2',
    defaultLabel: 'Transform Data',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.TransformObject',
    csharpPattern: 'var {varName} = mapper.Map(...);',
    defaultConfig: { varName: 'mappedDto', transformMapping: { status: '"Pending"', source: '"Flow"' } },
  },

  // Business Operations
  {
    kind: 'validation',
    category: 'Business Operations',
    title: 'Validation Guard',
    description: 'Evaluate Business Rule or abort with HTTP 422',
    accentColor: '#7c3aed',
    defaultLabel: 'Validate Rule',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Valid', branch: 'default' }],
    elsaActivityType: 'BusinessForge.ValidateRule',
    csharpPattern: 'if (!ValidateRule(...)) return Results.ValidationProblem(...);',
    defaultConfig: { ruleId: '', leftOperand: 'input.amount', errorCode: 'VALIDATION_FAILED', errorMessage: 'Validation rule failed' },
  },
  {
    kind: 'execution',
    category: 'Business Operations',
    title: 'Business Action',
    description: 'Save/Query DB, call Feature, External HTTP API, or Outbox',
    accentColor: '#0f766e',
    defaultLabel: 'Execute Action',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.ExecuteAction',
    csharpPattern: 'await _db.SaveChangesAsync(ct);',
    defaultConfig: { executionKind: 'save', target: '', assignResultTo: 'execResult' },
  },
  {
    kind: 'stateTransition',
    category: 'Business Operations',
    title: 'Transition State',
    description: 'Fire Stateless state machine transition on entity',
    accentColor: '#15803d',
    defaultLabel: 'Transition State',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'BusinessForge.StateTransition',
    csharpPattern: 'await stateMachine.FireAsync("{triggerId}");',
    defaultConfig: { workflowId: '', triggerId: '', assignResultTo: 'transitionResult' },
  },
  {
    kind: 'notification',
    category: 'Business Operations',
    title: 'Send Notification',
    description: 'Send email, webhook, or in-app notification via Outbox',
    accentColor: '#059669',
    defaultLabel: 'Send Notification',
    inputPorts: ['in'],
    outputPorts: [{ id: 'default', label: 'Next', branch: 'default' }],
    elsaActivityType: 'Elsa.SendEmail',
    csharpPattern: 'await _notifier.SendAsync("{channel}", {recipient}, ct);',
    defaultConfig: { notificationChannel: 'email', recipientExpression: 'input.email', expression: '"Action completed"' },
  },

  // Error Handling
  {
    kind: 'tryCatch',
    category: 'Error Handling',
    title: 'Try / Catch / Retry',
    description: 'Wrap downstream step with retry policy & error branch',
    accentColor: '#be123c',
    defaultLabel: 'Try / Catch',
    inputPorts: ['in'],
    outputPorts: [
      { id: 'default', label: 'Try', branch: 'default' },
      { id: 'catch', label: 'Catch Error', branch: 'catch' },
    ],
    elsaActivityType: 'Elsa.Try',
    csharpPattern: 'try { ... } catch (Exception ex) { ... }',
    defaultConfig: { retryCount: 2, errorCode: 'FLOW_ERROR', errorMessage: 'Handled execution error' },
  },
];

export function getOperatorMetadata(kind: FlowOperatorKind): OperatorMetadata {
  return OPERATOR_REGISTRY.find((o) => o.kind === kind) ?? OPERATOR_REGISTRY[0];
}

export function buildFlowDraftFromPrompt(promptText: string, manifest: BusinessManifest): BusinessFlowDef {
  const prompt = promptText.trim();
  const lower = prompt.toLowerCase();
  const firstEntity = manifest.entities[0]?.name || 'Record';
  const matchedEntity =
    manifest.entities.find((e) => lower.includes(e.name.toLowerCase()))?.name || firstEntity;
  const firstRule = manifest.rules?.find((r) => r.entityId === matchedEntity) || manifest.rules?.[0];
  const firstWorkflow = manifest.workflows?.find((w) => w.entityId === matchedEntity) || manifest.workflows?.[0];

  const baseIdx = (manifest.flows?.length ?? 0) + 1;
  const slugWords = prompt
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  const flowName = slugWords.length > 0 ? `${slugWords.map(toPascal).join('')}Flow` : `GeneratedFlow${baseIdx}`;
  const flowId = `FLOW_${toSnake(flowName).toUpperCase()}_${baseIdx}`;
  const apiPath = `/api/${manifest.project}/${toSnake(matchedEntity)}/process-${baseIdx}`;

  const nodes: FlowNodeDef[] = [];
  const edges: FlowEdgeDef[] = [];
  let seq = 1;
  const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${seq++}`;
  const link = (
    fromNodeId: string,
    toNodeId: string,
    branch: FlowEdgeDef['branch'] = 'default',
    label?: string,
    caseValue?: string
  ) => {
    edges.push({
      id: uid('edge'),
      fromNodeId,
      toNodeId,
      branch,
      ...(label ? { label } : {}),
      ...(caseValue ? { caseValue } : {}),
    });
  };

  let x = 40;
  const yMid = 190;

  const startId = uid('n_start');
  nodes.push({
    id: startId,
    kind: 'start',
    label: `Start (${matchedEntity})`,
    x,
    y: yMid,
    config: { triggerMethod: 'POST', triggerPath: apiPath, entityId: matchedEntity },
  });
  let tailId = startId;

  // Detect email / validation / duplicate check
  if (/(email|validate|kiểm tra|trùng|duplicate|rule|hợp lệ)/i.test(prompt)) {
    x += 250;
    const valId = uid('n_val');
    nodes.push({
      id: valId,
      kind: 'validation',
      label: firstRule ? `Check ${firstRule.id}` : 'Validate Input & Uniqueness',
      x,
      y: yMid,
      config: {
        ruleId: firstRule?.id || '',
        leftOperand: lower.includes('email') ? 'input.email' : 'input.amount',
        errorCode: firstRule?.errorCode || 'VALIDATION_FAILED',
        errorMessage: firstRule?.message || 'Input validation failed.',
      },
    });
    link(tailId, valId, 'default');
    tailId = valId;
  }

  // Detect loop / items
  if (/(loop|for each|mỗi|từng|danh sách|items)/i.test(prompt)) {
    x += 250;
    const loopId = uid('n_loop');
    nodes.push({
      id: loopId,
      kind: 'forEach',
      label: 'Iterate Line Items',
      x,
      y: yMid,
      config: { collectionExpression: 'input.items', itemVarName: 'item', maxIterations: 25 },
    });
    link(tailId, loopId, 'default');

    const bodyId = uid('n_calc');
    nodes.push({
      id: bodyId,
      kind: 'execution',
      label: `Process ${matchedEntity} Item`,
      x: x + 230,
      y: yMid + 160,
      config: { executionKind: 'compute', target: matchedEntity, assignResultTo: 'itemResult' },
    });
    link(loopId, bodyId, 'loop', 'Body');
    tailId = loopId;
  }

  // Detect threshold / if-else condition
  const numMatch = prompt.match(/(\d[\d.,]*)/);
  const rawNum = numMatch ? numMatch[1].replace(/[.,]/g, '') : '1000';
  const hasBranch = /(if|nếu|ngược lại|else|phê duyệt|approval|duyệt|>|>=|<)/i.test(prompt);

  if (hasBranch) {
    x += 250;
    const condVarId = uid('n_var');
    const operandKey = lower.includes('hợp đồng') || lower.includes('contract') || lower.includes('amount') ? 'amount' : 'value';
    nodes.push({
      id: condVarId,
      kind: 'variable',
      label: `Set ${operandKey}`,
      x,
      y: yMid,
      config: { varName: operandKey, varType: 'decimal', expression: `input.${operandKey}` },
    });
    link(tailId, condVarId, 'default');

    x += 250;
    const condId = uid('n_cond');
    nodes.push({
      id: condId,
      kind: 'condition',
      label: `If ${operandKey} >= ${rawNum}`,
      x,
      y: yMid,
      config: { leftOperand: operandKey, operator: '>=', rightOperand: rawNum },
    });
    link(condVarId, condId, 'default');

    // True branch: approval / state transition / save
    const trueExecId = uid('n_true_exec');
    if (firstWorkflow && /(duyệt|approve|trạng thái|state|status)/i.test(prompt)) {
      const tr = firstWorkflow.transitions[0];
      nodes.push({
        id: trueExecId,
        kind: 'stateTransition',
        label: `Transition (${tr?.triggerId || 'Approve'})`,
        x: x + 260,
        y: yMid - 110,
        config: {
          workflowId: firstWorkflow.id,
          triggerId: tr?.triggerId || '',
          assignResultTo: 'approvalState',
        },
      });
    } else {
      nodes.push({
        id: trueExecId,
        kind: 'execution',
        label: `Require Manager Approval`,
        x: x + 260,
        y: yMid - 110,
        config: { executionKind: 'background', target: 'ApprovalReview', assignResultTo: 'approvalTask' },
      });
    }
    link(condId, trueExecId, 'true', 'True');

    let trueTail = trueExecId;
    if (/(email|notify|thông báo|gửi)/i.test(prompt)) {
      const notifyId = uid('n_notify');
      nodes.push({
        id: notifyId,
        kind: 'notification',
        label: 'Send Approval Email',
        x: x + 520,
        y: yMid - 110,
        config: {
          notificationChannel: 'email',
          recipientExpression: 'input.email',
          expression: '"Approval requested"',
        },
      });
      link(trueTail, notifyId, 'default');
      trueTail = notifyId;
    }

    const trueEndId = uid('n_end_true');
    nodes.push({
      id: trueEndId,
      kind: 'end',
      label: 'End 202 (Pending Approval)',
      x: x + 780,
      y: yMid - 110,
      config: { statusCode: 202, outputExpression: '"Pending Manager Approval"' },
    });
    link(trueTail, trueEndId, 'default');

    // False branch: auto-confirm & save
    const falseExecId = uid('n_false_exec');
    nodes.push({
      id: falseExecId,
      kind: 'execution',
      label: `Auto Confirm & Save ${matchedEntity}`,
      x: x + 260,
      y: yMid + 110,
      config: { executionKind: 'save', target: matchedEntity, assignResultTo: 'savedRecord' },
    });
    link(condId, falseExecId, 'false', 'False');

    const falseEndId = uid('n_end_false');
    nodes.push({
      id: falseEndId,
      kind: 'end',
      label: 'End 200 (Confirmed)',
      x: x + 540,
      y: yMid + 110,
      config: { statusCode: 200, outputExpression: '"Confirmed"' },
    });
    link(falseExecId, falseEndId, 'default');
  } else {
    x += 250;
    const saveId = uid('n_save');
    nodes.push({
      id: saveId,
      kind: 'execution',
      label: `Save ${matchedEntity}`,
      x,
      y: yMid,
      config: { executionKind: 'save', target: matchedEntity, assignResultTo: 'savedRecord' },
    });
    link(tailId, saveId, tailId.startsWith('n_loop') ? 'done' : 'default');
    tailId = saveId;

    if (/(email|notify|thông báo|gửi)/i.test(prompt)) {
      x += 250;
      const notifyId = uid('n_notify');
      nodes.push({
        id: notifyId,
        kind: 'notification',
        label: 'Send Notification',
        x,
        y: yMid,
        config: {
          notificationChannel: 'email',
          recipientExpression: 'input.email',
          expression: '"Completed"',
        },
      });
      link(tailId, notifyId, 'default');
      tailId = notifyId;
    }

    x += 250;
    const endId = uid('n_end');
    nodes.push({
      id: endId,
      kind: 'end',
      label: 'End 200 (Completed)',
      x,
      y: yMid,
      config: { statusCode: 200, outputExpression: '"Completed"' },
    });
    link(tailId, endId, 'default');
  }

  return {
    id: flowId,
    name: flowName,
    entityId: matchedEntity,
    description: `Drafted from prompt: ${prompt.slice(0, 180)}`,
    nodes,
    edges,
  };
}
