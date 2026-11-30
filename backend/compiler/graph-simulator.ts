import type { BusinessManifest, RuleDef, WorkflowDef } from './contracts.ts';

export function analyzeExecutionGraph(manifest: BusinessManifest) {
  const features = manifest.features ?? [];
  const featureByName = new Map(features.map((f) => [f.name, f]));
  const registry = features.map((f) => ({
    id: f.id,
    name: f.name,
    kind: f.kind ?? 'action',
    implementation: f.implementation,
    reusable: f.steps.includes('save') === false || f.kind === 'query',
  }));

  const nodes = features.map((f) => {
    const stepNodes = f.steps.map((step, idx) => {
      let kind: 'auth' | 'validation' | 'internal-call' | 'external-api' | 'persistence' | 'background' | 'schedule' | 'query' = 'query';
      let target: string | null = null;
      let warning: string | null = null;

      if (step === 'authorize') kind = 'auth';
      else if (step === 'validate') kind = 'validation';
      else if (step === 'save') kind = 'persistence';
      else if (step.startsWith('call-feature:')) {
        kind = 'internal-call';
        target = step.slice('call-feature:'.length);
        if (!featureByName.has(target)) {
          warning = `Target internal feature '${target}' is custom/external to manifest features.`;
        }
      } else if (step.startsWith('external-api:')) {
        kind = 'external-api';
        target = step.slice('external-api:'.length);
      } else if (step.startsWith('background:')) {
        kind = 'background';
        target = step.slice('background:'.length);
      } else if (step.startsWith('schedule:')) {
        kind = 'schedule';
        target = step.slice('schedule:'.length);
      }

      return {
        order: idx + 1,
        raw: step,
        kind,
        target,
        asyncBoundary: kind === 'external-api' || kind === 'background' || kind === 'schedule',
        parallelGroup: kind === 'external-api' ? 'async-io' : kind === 'background' || kind === 'schedule' ? 'outbox-durable' : 'sequential',
        resiliencePolicy: kind === 'external-api' ? 'Retry(3) + CircuitBreaker + Timeout(5s)' : null,
        outboxRequired: kind === 'background' || kind === 'schedule',
        scheduleEngine: kind === 'schedule' ? 'Quartz.NET Durable Trigger' : null,
        warning,
      };
    });

    return {
      featureId: f.id,
      featureName: f.name,
      entityId: f.entityId || null,
      implementation: f.implementation,
      api: f.api ?? null,
      steps: stepNodes,
      hasAsyncExternal: stepNodes.some((s) => s.kind === 'external-api'),
      hasOutboxBackground: stepNodes.some((s) => s.kind === 'background' || s.kind === 'schedule'),
      hasParallelStage: stepNodes.filter((s) => s.kind === 'external-api').length > 1,
    };
  });

  const cycles: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function dfs(name: string, stack: string[]) {
    if (visiting.has(name)) {
      cycles.push([...stack, name].join(' -> '));
      return;
    }
    if (visited.has(name)) return;
    visiting.add(name);
    const feat = featureByName.get(name);
    for (const st of feat?.steps ?? []) {
      if (st.startsWith('call-feature:')) {
        const tgt = st.slice('call-feature:'.length);
        if (featureByName.has(tgt)) dfs(tgt, [...stack, name]);
      }
    }
    visiting.delete(name);
    visited.add(name);
  }
  for (const f of features) dfs(f.name, []);

  return {
    project: manifest.project,
    featureCount: nodes.length,
    asyncFeatureCount: nodes.filter((n) => n.hasAsyncExternal || n.hasOutboxBackground).length,
    cycleCount: cycles.length,
    cycles,
    reusableRegistryCount: registry.filter((r) => r.reusable).length,
    registry,
    graphs: nodes,
  };
}

export function simulateRule(rule: RuleDef, given: unknown): { valid: boolean; errorCode?: string; message?: string } {
  if (rule.kind === 'minimum') {
    const num = typeof given === 'number' ? given : Number(given);
    const ok = !Number.isNaN(num) && num >= (rule.operand ?? 0);
    return ok ? { valid: true } : { valid: false, errorCode: rule.errorCode, message: rule.message };
  }
  if (rule.kind === 'maximum') {
    const num = typeof given === 'number' ? given : Number(given);
    const ok = !Number.isNaN(num) && num <= (rule.operand ?? Number.MAX_SAFE_INTEGER);
    return ok ? { valid: true } : { valid: false, errorCode: rule.errorCode, message: rule.message };
  }
  if (rule.kind === 'required') {
    const ok = given !== null && given !== undefined && String(given).trim().length > 0;
    return ok ? { valid: true } : { valid: false, errorCode: rule.errorCode, message: rule.message };
  }
  if (rule.kind === 'unique') {
    const ok = typeof given === 'string' ? given.trim().length > 0 : given !== null && given !== undefined;
    return ok ? { valid: true } : { valid: false, errorCode: rule.errorCode, message: rule.message };
  }
  const str = String(given ?? '').toLowerCase();
  if (!str || str.includes('invalid') || str.includes('blocked')) {
    return { valid: false, errorCode: rule.errorCode, message: rule.message };
  }
  return { valid: true };
}

export function simulateWorkflow(workflow: WorkflowDef, currentStateId: string, triggerId: string) {
  const currentState = workflow.states.find((s) => s.id === currentStateId);
  if (!currentState) {
    return { allowed: false, nextStateId: currentStateId, errorCode: 'UNKNOWN_STATE', reason: `State '${currentStateId}' not found.` };
  }
  if (currentState.terminal) {
    return {
      allowed: false,
      nextStateId: currentStateId,
      errorCode: currentState.terminalErrorCode || 'TERMINAL_STATE',
      reason: `State '${currentStateId}' is terminal and rejects further transitions.`,
    };
  }
  const transition = workflow.transitions.find(
    (t) => t.fromStateId === currentStateId && (t.triggerId === triggerId || t.id === triggerId)
  );
  if (!transition) {
    return {
      allowed: false,
      nextStateId: currentStateId,
      errorCode: 'TRANSITION_NOT_ALLOWED',
      reason: `No transition from '${currentStateId}' for trigger '${triggerId}'.`,
    };
  }
  return {
    allowed: true,
    nextStateId: transition.toStateId,
    transitionId: transition.id,
    reason: `Transitioned ${currentStateId} -> ${transition.toStateId} via ${transition.id}.`,
  };
}

export function runTestSuite(manifest: BusinessManifest) {
  const ruleResults = (manifest.rules ?? []).map((rule) => {
    const examples = (rule.examples ?? []).map((ex, idx) => {
      const actual = simulateRule(rule, ex.given);
      return {
        index: idx + 1,
        given: ex.given,
        expectedValid: ex.expectedValid,
        actualValid: actual.valid,
        passed: actual.valid === ex.expectedValid,
        errorCode: actual.errorCode ?? null,
      };
    });
    return {
      ruleId: rule.id,
      entityId: rule.entityId,
      kind: rule.kind,
      isAsync: Boolean(rule.isAsync),
      exampleCount: examples.length,
      passedCount: examples.filter((e) => e.passed).length,
      passed: examples.every((e) => e.passed),
      examples,
    };
  });

  const workflowResults = (manifest.workflows ?? []).map((wf) => {
    const checks = [
      ...wf.transitions.map((t) => {
        const res = simulateWorkflow(wf, t.fromStateId, t.triggerId);
        return {
          caseName: `${t.fromStateId} -> ${t.toStateId} (${t.id})`,
          passed: res.allowed && res.nextStateId === t.toStateId,
          detail: res.reason,
        };
      }),
      ...wf.states
        .filter((s) => s.terminal && wf.transitions.length > 0)
        .map((s) => {
          const anyTrigger = wf.transitions[0].triggerId;
          const res = simulateWorkflow(wf, s.id, anyTrigger);
          return {
            caseName: `Terminal state '${s.id}' rejects transition`,
            passed: !res.allowed && res.errorCode === (s.terminalErrorCode || 'TERMINAL_STATE'),
            detail: res.reason,
          };
        }),
    ];
    return {
      workflowId: wf.id,
      name: wf.name,
      passedCount: checks.filter((c) => c.passed).length,
      totalCount: checks.length,
      passed: checks.every((c) => c.passed),
      checks,
    };
  });

  const totalTests =
    ruleResults.reduce((acc, r) => acc + r.exampleCount, 0) +
    workflowResults.reduce((acc, w) => acc + w.totalCount, 0);
  const passedTests =
    ruleResults.reduce((acc, r) => acc + r.passedCount, 0) +
    workflowResults.reduce((acc, w) => acc + w.passedCount, 0);

  return {
    project: manifest.project,
    totalTests,
    passedTests,
    failedTests: totalTests - passedTests,
    allPassed: totalTests === passedTests,
    ruleResults,
    workflowResults,
  };
}

function resolveFlowValue(expr: string | undefined, vars: Record<string, unknown>): unknown {
  if (expr === undefined || expr === null) return undefined;
  const trimmed = String(expr).trim();
  if (!trimmed) return '';
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (!Number.isNaN(Number(trimmed)) && trimmed !== '') return Number(trimmed);

  // Support simple binary arithmetic: a + b, a - b, a * b
  const arithMatch = trimmed.match(/^([A-Za-z0-9_.]+)\s*([+\-*])\s*([A-Za-z0-9_.]+)$/);
  if (arithMatch) {
    const l = Number(resolveFlowValue(arithMatch[1], vars));
    const r = Number(resolveFlowValue(arithMatch[3], vars));
    if (!Number.isNaN(l) && !Number.isNaN(r)) {
      if (arithMatch[2] === '+') return l + r;
      if (arithMatch[2] === '-') return l - r;
      if (arithMatch[2] === '*') return l * r;
    }
  }

  // Support simple path lookup: input.amount, leadAmount, etc.
  if (trimmed.startsWith('input.')) {
    const key = trimmed.slice('input.'.length);
    const inputObj = (vars.input as Record<string, unknown> | undefined) ?? {};
    return inputObj[key];
  }
  if (trimmed in vars) return vars[trimmed];
  const inputObj = (vars.input as Record<string, unknown> | undefined) ?? {};
  if (trimmed in inputObj) return inputObj[trimmed];

  return trimmed;
}

function evaluateConditionNode(
  leftRaw: string | undefined,
  op: string | undefined,
  rightRaw: string | undefined,
  vars: Record<string, unknown>
): boolean {
  const left = resolveFlowValue(leftRaw, vars);
  const right = resolveFlowValue(rightRaw, vars);
  switch (op || '==') {
    case 'isEmpty':
      return left === null || left === undefined || String(left).trim() === '';
    case 'contains':
      return String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case '>':
      return Number(left) > Number(right);
    case '>=':
      return Number(left) >= Number(right);
    case '<':
      return Number(left) < Number(right);
    case '<=':
      return Number(left) <= Number(right);
    case '!=':
      return String(left ?? '') !== String(right ?? '');
    case '==':
    default:
      return String(left ?? '') === String(right ?? '');
  }
}

export interface FlowTraceStep {
  nodeId: string;
  kind: string;
  label: string;
  detail: string;
  branchTaken?: string;
}

export function simulateBusinessFlow(
  flow: import('./contracts.ts').BusinessFlowDef,
  initialInput: Record<string, unknown> = {},
  manifest?: BusinessManifest
) {
  const vars: Record<string, unknown> = { input: structuredClone(initialInput) };
  for (const [k, v] of Object.entries(initialInput)) {
    if (!(k in vars)) vars[k] = v;
  }

  const nodeMap = new Map(flow.nodes.map((n) => [n.id, n]));
  const startNode = flow.nodes.find((n) => n.kind === 'start');
  if (!startNode) {
    return {
      flowId: flow.id,
      outcome: 'error' as const,
      statusCode: 500,
      visitedNodeIds: [] as string[],
      visitedEdgeIds: [] as string[],
      stepsTrace: [] as FlowTraceStep[],
      finalVariables: vars,
      output: { error: 'Flow has no Start operator.' },
    };
  }

  const visitedNodeIds: string[] = [];
  const visitedEdgeIds: string[] = [];
  const stepsTrace: FlowTraceStep[] = [];
  let current: import('./contracts.ts').FlowNodeDef | undefined = startNode;
  let guardCounter = 0;
  const maxSteps = Math.max(25, flow.nodes.length * 4);

  while (current && guardCounter < maxSteps) {
    guardCounter += 1;
    visitedNodeIds.push(current.id);
    const cfg = current.config ?? {};

    if (current.kind === 'start') {
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Trigger ${cfg.triggerMethod || 'POST'} ${cfg.triggerPath || '/api/' + flow.id}`,
      });
      const nextEdge = flow.edges.find((e) => e.fromNodeId === current!.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'variable') {
      const varName = (cfg.varName || 'tempVar').trim();
      const val = resolveFlowValue(cfg.expression, vars);
      vars[varName] = val;
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Set ${varName} = ${JSON.stringify(val)}`,
      });
      const nextEdge = flow.edges.find((e) => e.fromNodeId === current!.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'validation') {
      const rule = (manifest?.rules ?? []).find((r) => r.id === cfg.ruleId);
      let valid = true;
      let errMsg = cfg.errorMessage || 'Validation guard failed.';
      let errCode = cfg.errorCode || 'VALIDATION_FAILED';
      if (rule) {
        const candidate =
          resolveFlowValue(cfg.leftOperand || rule.fieldId, vars) ??
          initialInput[rule.fieldId || ''] ??
          Object.values(initialInput)[0];
        const res = simulateRule(rule, candidate);
        valid = res.valid;
        if (!valid) {
          errCode = res.errorCode || errCode;
          errMsg = res.message || errMsg;
        }
      }
      if (!valid) {
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: `Rejected [${errCode}]: ${errMsg}`,
        });
        return {
          flowId: flow.id,
          outcome: 'rejected' as const,
          statusCode: 422,
          visitedNodeIds,
          visitedEdgeIds,
          stepsTrace,
          finalVariables: vars,
          output: { errorCode: errCode, message: errMsg },
        };
      }
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Validation guard passed (${cfg.ruleId || 'inline'})`,
      });
      const nextEdge = flow.edges.find((e) => e.fromNodeId === current!.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'condition') {
      const result = evaluateConditionNode(cfg.leftOperand, cfg.operator, cfg.rightOperand, vars);
      const branch = result ? 'true' : 'false';
      const nextEdge =
        flow.edges.find((e) => e.fromNodeId === current!.id && e.branch === branch) ??
        flow.edges.find((e) => e.fromNodeId === current!.id && (!e.branch || e.branch === 'default'));
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        branchTaken: branch,
        detail: `${cfg.leftOperand || 'value'} ${cfg.operator || '=='} ${cfg.rightOperand ?? ''} => ${branch.toUpperCase()}`,
      });
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'execution') {
      const kind = cfg.executionKind || 'save';
      const target = cfg.target || flow.entityId || 'Entity';
      const resultObj = { executed: kind, target, ok: true };
      if (cfg.assignResultTo) vars[cfg.assignResultTo] = resultObj;
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `${kind} -> ${target}${cfg.assignResultTo ? ` (assigned to ${cfg.assignResultTo})` : ''}`,
      });
      const nextEdge = flow.edges.find((e) => e.fromNodeId === current!.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'end') {
      const statusCode = cfg.statusCode ?? 200;
      const resolvedOutput = cfg.outputExpression ? resolveFlowValue(cfg.outputExpression, vars) : vars;
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Return HTTP ${statusCode}`,
      });
      return {
        flowId: flow.id,
        outcome: statusCode >= 400 ? ('rejected' as const) : ('completed' as const),
        statusCode,
        visitedNodeIds,
        visitedEdgeIds,
        stepsTrace,
        finalVariables: vars,
        output: resolvedOutput,
      };
    }

    break;
  }

  return {
    flowId: flow.id,
    outcome: guardCounter >= maxSteps ? ('error' as const) : ('completed' as const),
    statusCode: guardCounter >= maxSteps ? 500 : 200,
    visitedNodeIds,
    visitedEdgeIds,
    stepsTrace,
    finalVariables: vars,
    output: guardCounter >= maxSteps ? { error: 'Cycle or step limit exceeded in flow execution.' } : vars,
  };
}
