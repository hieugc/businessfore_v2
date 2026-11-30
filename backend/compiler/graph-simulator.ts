import type { BusinessManifest, FixtureFile, RuleDef, WorkflowDef } from './contracts.ts';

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

  // Support dotted path lookup: input.amount, mapped.tier, item.sku, etc.
  if (trimmed.includes('.')) {
    const parts = trimmed.split('.');
    if (parts[0] === 'input' || parts[0] in vars) {
      let cur: unknown = vars[parts[0]];
      for (let i = 1; i < parts.length; i += 1) {
        if (cur !== null && cur !== undefined && typeof cur === 'object') {
          cur = (cur as Record<string, unknown>)[parts[i]];
        } else {
          return undefined;
        }
      }
      return cur;
    }
    const inputObj = (vars.input as Record<string, unknown> | undefined) ?? {};
    if (parts[0] in inputObj) {
      let cur: unknown = inputObj[parts[0]];
      for (let i = 1; i < parts.length; i += 1) {
        if (cur !== null && cur !== undefined && typeof cur === 'object') {
          cur = (cur as Record<string, unknown>)[parts[i]];
        } else {
          return undefined;
        }
      }
      return cur;
    }
    return undefined;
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
  const rawTrimmed = leftRaw ? String(leftRaw).trim() : '';
  const inputObj = (vars.input as Record<string, unknown> | undefined) ?? {};
  const isUnboundBareIdentifier =
    (op || '==') === 'isEmpty' &&
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(rawTrimmed) &&
    !(rawTrimmed in vars) &&
    !(rawTrimmed in inputObj);
  const left = isUnboundBareIdentifier ? undefined : resolveFlowValue(leftRaw, vars);
  const right = resolveFlowValue(rightRaw, vars);
  switch (op || '==') {
    case 'isEmpty':
      return (
        left === null ||
        left === undefined ||
        (Array.isArray(left) && left.length === 0) ||
        String(left).trim() === ''
      );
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

function buildQueryRecords(
  target: string,
  manifest?: BusinessManifest,
  fixtures?: FixtureFile | null
): Array<Record<string, unknown>> {
  const fromFixtures = (fixtures?.fixtures ?? [])
    .filter((f) => f.entityId.toLowerCase() === target.toLowerCase())
    .map((f, idx) => ({
      Id: f.fields.Id ?? f.fields.id ?? f.stableKey ?? `${target.toLowerCase()}-${idx + 1}`,
      stableKey: f.stableKey,
      ...f.fields,
    }));
  if (fromFixtures.length > 0) return fromFixtures;

  const entity = manifest?.entities.find((e) => e.name.toLowerCase() === target.toLowerCase());
  const pk = entity?.primaryKey || 'Id';
  return [1, 2, 3].map((n) => {
    const rec: Record<string, unknown> = {};
    if (entity) {
      for (const f of entity.fields) {
        const t = f.type.toLowerCase();
        if (f.name === pk || f.name.toLowerCase() === 'id') {
          rec[f.name] = t === 'int' || t === 'long' ? n : `${target.toLowerCase()}-${n}`;
        } else if (t === 'decimal' || t === 'int' || t === 'long') {
          rec[f.name] = n * 100;
        } else if (t === 'bool' || t === 'boolean') {
          rec[f.name] = n % 2 === 1;
        } else {
          rec[f.name] = `${target} Sample ${n}`;
        }
      }
    }
    if (!(pk in rec)) rec[pk] = `${target.toLowerCase()}-${n}`;
    if (!('Id' in rec)) rec.Id = rec[pk];
    return rec;
  });
}

export function simulateBusinessFlow(
  flow: import('./contracts.ts').BusinessFlowDef,
  initialInput: Record<string, unknown> = {},
  manifest?: BusinessManifest,
  depth = 0,
  fixtures?: FixtureFile | null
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
  const maxSteps = Math.max(25, flow.nodes.length * 6);
  let activeCatchTargetId: string | null = null;

  const pickNextEdge = (fromId: string, preferredBranch?: string) => {
    if (preferredBranch) {
      const exact = flow.edges.find((e) => e.fromNodeId === fromId && e.branch === preferredBranch);
      if (exact) return exact;
    }
    return (
      flow.edges.find((e) => e.fromNodeId === fromId && (!e.branch || e.branch === 'default')) ??
      flow.edges.find((e) => e.fromNodeId === fromId)
    );
  };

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
      const nextEdge = pickNextEdge(current.id);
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
      const nextEdge = pickNextEdge(current.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'transform') {
      const varName = (cfg.varName || 'mappedDto').trim();
      const mapped: Record<string, unknown> = {};
      for (const [k, expr] of Object.entries(cfg.transformMapping ?? {})) {
        mapped[k] = resolveFlowValue(expr, vars);
      }
      vars[varName] = mapped;
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Transform -> ${varName} (${Object.keys(mapped).length} fields)`,
      });
      const nextEdge = pickNextEdge(current.id);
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
      } else if (cfg.operator) {
        valid = evaluateConditionNode(cfg.leftOperand, cfg.operator, cfg.rightOperand, vars);
      } else if (cfg.leftOperand) {
        const candidate = resolveFlowValue(cfg.leftOperand, vars);
        valid =
          candidate !== null &&
          candidate !== undefined &&
          String(candidate).trim() !== '' &&
          !(typeof candidate === 'number' && candidate < 0);
      }
      if (!valid) {
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: `Rejected [${errCode}]: ${errMsg}`,
        });
        if (activeCatchTargetId && nodeMap.has(activeCatchTargetId)) {
          vars.lastError = { errorCode: errCode, message: errMsg };
          const catchTarget = activeCatchTargetId;
          activeCatchTargetId = null;
          current = nodeMap.get(catchTarget);
          continue;
        }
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
      const nextEdge = pickNextEdge(current.id);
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

    if (current.kind === 'switch') {
      const actual = String(resolveFlowValue(cfg.leftOperand, vars) ?? '');
      const caseEdge =
        flow.edges.find(
          (e) =>
            e.fromNodeId === current!.id &&
            e.branch === 'case' &&
            (e.caseValue === actual || e.label === actual)
        ) ?? pickNextEdge(current.id, 'default');
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        branchTaken: caseEdge?.caseValue || caseEdge?.label || 'default',
        detail: `Switch(${cfg.leftOperand || 'value'} = ${actual}) -> ${caseEdge?.caseValue || caseEdge?.label || 'default'}`,
      });
      if (caseEdge) visitedEdgeIds.push(caseEdge.id);
      current = caseEdge ? nodeMap.get(caseEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'forEach') {
      const rawCollection = resolveFlowValue(cfg.collectionExpression, vars);
      const items = Array.isArray(rawCollection) ? rawCollection : [];
      const limit = Math.min(items.length, cfg.maxIterations ?? 25);
      const itemVar = cfg.itemVarName || 'item';
      const loopEdge = flow.edges.find((e) => e.fromNodeId === current!.id && e.branch === 'loop');
      const doneEdge =
        flow.edges.find((e) => e.fromNodeId === current!.id && (e.branch === 'done' || e.branch === 'default'));
      for (let idx = 0; idx < limit; idx += 1) {
        vars[itemVar] = items[idx];
        vars[`${itemVar}Index`] = idx;
        if (loopEdge && nodeMap.has(loopEdge.toNodeId)) {
          visitedEdgeIds.push(loopEdge.id);
          const bodyNode = nodeMap.get(loopEdge.toNodeId)!;
          visitedNodeIds.push(bodyNode.id);
          stepsTrace.push({
            nodeId: bodyNode.id,
            kind: bodyNode.kind,
            label: bodyNode.label,
            branchTaken: `item[${idx}]`,
            detail: `Loop ${itemVar}[${idx}] = ${JSON.stringify(items[idx])}`,
          });
        }
      }
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        branchTaken: 'done',
        detail: `ForEach processed ${limit} item(s) from ${cfg.collectionExpression || 'collection'}`,
      });
      if (doneEdge) visitedEdgeIds.push(doneEdge.id);
      current = doneEdge ? nodeMap.get(doneEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'while') {
      const limit = cfg.maxIterations ?? 10;
      let iter = 0;
      const loopEdge = flow.edges.find((e) => e.fromNodeId === current!.id && e.branch === 'loop');
      const doneEdge =
        flow.edges.find((e) => e.fromNodeId === current!.id && (e.branch === 'done' || e.branch === 'default'));
      while (iter < limit && evaluateConditionNode(cfg.leftOperand, cfg.operator, cfg.rightOperand, vars)) {
        iter += 1;
        vars.loopIteration = iter;
        if (loopEdge && nodeMap.has(loopEdge.toNodeId)) {
          visitedEdgeIds.push(loopEdge.id);
          visitedNodeIds.push(loopEdge.toNodeId);
        }
        // Prevent infinite loop in pure simulation if body doesn't mutate operand
        if (iter >= 3 && !loopEdge) break;
      }
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        branchTaken: 'done',
        detail: `While evaluated ${iter} iteration(s) (max ${limit})`,
      });
      if (doneEdge) visitedEdgeIds.push(doneEdge.id);
      current = doneEdge ? nodeMap.get(doneEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'parallel' || current.kind === 'merge' || current.kind === 'delay') {
      const outgoing = flow.edges.filter((e) => e.fromNodeId === current!.id);
      if (current.kind === 'parallel') {
        for (const pe of outgoing.filter((e) => e.branch === 'parallel')) {
          visitedEdgeIds.push(pe.id);
          if (nodeMap.has(pe.toNodeId)) visitedNodeIds.push(pe.toNodeId);
        }
      }
      const nextEdge = pickNextEdge(current.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail:
          current.kind === 'delay'
            ? `Delay ${cfg.delayMs ?? 1000}ms`
            : current.kind === 'parallel'
            ? `Forked ${outgoing.length} branch(es)`
            : 'Merged branches',
      });
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'subflow') {
      const targetFlow = (manifest?.flows ?? []).find((f) => f.id === cfg.subflowId);
      if (!targetFlow || depth >= 4) {
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: `Subflow '${cfg.subflowId}' unavailable or max depth reached`,
        });
      } else {
        const subResult = simulateBusinessFlow(targetFlow, initialInput, manifest, depth + 1, fixtures);
        if (cfg.assignResultTo) vars[cfg.assignResultTo] = subResult.output;
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: `Subflow ${targetFlow.name} -> HTTP ${subResult.statusCode} (${JSON.stringify(subResult.output)})`,
        });
      }
      const nextEdge = pickNextEdge(current.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'stateTransition') {
      const wf = (manifest?.workflows ?? []).find((w) => w.id === cfg.workflowId) ?? manifest?.workflows?.[0];
      const triggerId = cfg.triggerId || wf?.transitions[0]?.triggerId || '';
      const currentState = String(vars[wf?.stateField || 'Status'] ?? wf?.initialStateId ?? '');
      if (wf && triggerId) {
        const res = simulateWorkflow(wf, currentState, triggerId);
        if (cfg.assignResultTo) vars[cfg.assignResultTo] = res;
        if (res.allowed) {
          vars[wf.stateField] = res.nextStateId;
        }
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: res.reason,
        });
        if (!res.allowed) {
          if (activeCatchTargetId && nodeMap.has(activeCatchTargetId)) {
            vars.lastError = { errorCode: res.errorCode, message: res.reason };
            const catchTarget = activeCatchTargetId;
            activeCatchTargetId = null;
            current = nodeMap.get(catchTarget);
            continue;
          }
          return {
            flowId: flow.id,
            outcome: 'rejected' as const,
            statusCode: 409,
            visitedNodeIds,
            visitedEdgeIds,
            stepsTrace,
            finalVariables: vars,
            output: { errorCode: res.errorCode, message: res.reason },
          };
        }
      } else {
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: 'State transition skipped (no workflow bound)',
        });
      }
      const nextEdge = pickNextEdge(current.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'notification') {
      const channel = cfg.notificationChannel || 'email';
      const recipient = resolveFlowValue(cfg.recipientExpression, vars) ?? 'user@example.com';
      const message = resolveFlowValue(cfg.expression, vars) ?? 'Notification sent';
      vars.lastNotification = { channel, recipient, message };
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Notify [${channel}] -> ${String(recipient)}: ${String(message)}`,
      });
      const nextEdge = pickNextEdge(current.id);
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'tryCatch') {
      const catchEdge = flow.edges.find((e) => e.fromNodeId === current!.id && e.branch === 'catch');
      activeCatchTargetId = catchEdge?.toNodeId ?? null;
      if (catchEdge) visitedEdgeIds.push(catchEdge.id);
      stepsTrace.push({
        nodeId: current.id,
        kind: current.kind,
        label: current.label,
        detail: `Entered Try block (retries=${cfg.retryCount ?? 0}${activeCatchTargetId ? ', catch handler wired' : ''})`,
      });
      const nextEdge = pickNextEdge(current.id, 'default');
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      current = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;
      continue;
    }

    if (current.kind === 'execution') {
      const kind = cfg.executionKind || 'save';
      const target = cfg.target || flow.entityId || manifest?.entities[0]?.name || 'Entity';
      const nextEdge = pickNextEdge(current.id);
      const nextNode = nextEdge ? nodeMap.get(nextEdge.toNodeId) : undefined;

      if (kind === 'query') {
        const records = buildQueryRecords(target, manifest, fixtures);
        const inputMap = (vars.input as Record<string, unknown> | undefined) ?? {};
        const inferredDetail =
          cfg.queryMode === 'detail' ||
          (!cfg.queryMode && (vars.id !== undefined || inputMap.id !== undefined) && !String(cfg.queryPage || cfg.queryFilter || '').includes('search'));
        const mode = cfg.queryMode || (inferredDetail ? 'detail' : 'list');
        const assignKey = (cfg.assignResultTo || 'queryResult').trim();

        if (mode === 'detail') {
          const rawLookup =
            (cfg.queryFilter ? resolveFlowValue(cfg.queryFilter, vars) : undefined) ??
            inputMap.id ??
            vars.id;
          const lookupStr =
            rawLookup !== undefined && rawLookup !== null && String(rawLookup) !== 'input.id'
              ? String(rawLookup).trim().toLowerCase()
              : '';
          const entityDef = manifest?.entities.find((e) => e.name.toLowerCase() === target.toLowerCase());
          const pkField = entityDef?.primaryKey || 'Id';
          const matched = lookupStr
            ? records.find((r) =>
                [pkField, 'Id', 'id', 'stableKey', 'Sku', 'Code', 'Email', 'Name'].some(
                  (k) => r[k] !== undefined && String(r[k]).toLowerCase() === lookupStr
                )
              ) ?? null
            : null;
          vars[assignKey] = matched;
          stepsTrace.push({
            nodeId: current.id,
            kind: current.kind,
            label: current.label,
            detail: matched
              ? `query[detail] ${target}(${lookupStr || '*'}) -> 1 record (${assignKey})`
              : `query[detail] ${target}(${lookupStr || 'empty'}) -> null (${assignKey})`,
          });

          if (!matched && nextNode?.kind === 'end' && (nextNode.config?.statusCode ?? 200) < 400) {
            return {
              flowId: flow.id,
              outcome: 'rejected' as const,
              statusCode: 404,
              visitedNodeIds,
              visitedEdgeIds,
              stepsTrace,
              finalVariables: vars,
              output: { errorCode: 'NOT_FOUND', message: `${target} '${lookupStr}' not found.` },
            };
          }
        } else {
          const rawFilter =
            (cfg.queryFilter ? resolveFlowValue(cfg.queryFilter, vars) : undefined) ??
            inputMap.search ??
            inputMap.q ??
            inputMap.filter;
          const filterStr =
            rawFilter !== undefined &&
            rawFilter !== null &&
            !String(rawFilter).startsWith('input.')
              ? String(rawFilter).trim().toLowerCase()
              : '';
          let filtered = filterStr
            ? records.filter((r) => JSON.stringify(r).toLowerCase().includes(filterStr))
            : [...records];

          const rawSort =
            (cfg.querySort ? resolveFlowValue(cfg.querySort, vars) : undefined) ?? inputMap.sort;
          const sortStr =
            rawSort !== undefined && rawSort !== null && !String(rawSort).startsWith('input.')
              ? String(rawSort).trim()
              : '';
          if (sortStr) {
            const desc = sortStr.startsWith('-') || sortStr.toLowerCase().endsWith(' desc');
            const sortKey = sortStr.replace(/^-/, '').replace(/\s+(asc|desc)$/i, '').trim();
            filtered.sort((a, b) => {
              const av = a[sortKey];
              const bv = b[sortKey];
              const cmp =
                typeof av === 'number' && typeof bv === 'number'
                  ? av - bv
                  : String(av ?? '').localeCompare(String(bv ?? ''));
              return desc ? -cmp : cmp;
            });
          }

          if (mode === 'count') {
            const countResult = { count: filtered.length, target };
            vars[assignKey] = countResult;
            stepsTrace.push({
              nodeId: current.id,
              kind: current.kind,
              label: current.label,
              detail: `query[count] ${target} -> ${filtered.length} (${assignKey})`,
            });
          } else {
            const rawPage = (cfg.queryPage ? resolveFlowValue(cfg.queryPage, vars) : undefined) ?? inputMap.page;
            const rawPageSize =
              (cfg.queryPageSize ? resolveFlowValue(cfg.queryPageSize, vars) : undefined) ?? inputMap.pageSize;
            const page = Math.max(1, Number(rawPage) || 1);
            const pageSize = Math.max(1, Math.min(100, Number(rawPageSize) || 10));
            const totalCount = filtered.length;
            const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
            const startIdx = (page - 1) * pageSize;
            const items = filtered.slice(startIdx, startIdx + pageSize);
            const pageObj = { items, totalCount, page, pageSize, totalPages };
            vars[assignKey] = pageObj;
            stepsTrace.push({
              nodeId: current.id,
              kind: current.kind,
              label: current.label,
              detail: `query[list] ${target} page=${page}/${totalPages} -> ${items.length} of ${totalCount} (${assignKey})`,
            });
          }
        }
      } else {
        const resultObj = { executed: kind, target, ok: true };
        if (cfg.assignResultTo) vars[cfg.assignResultTo] = resultObj;
        stepsTrace.push({
          nodeId: current.id,
          kind: current.kind,
          label: current.label,
          detail: `${kind} -> ${target}${cfg.assignResultTo ? ` (assigned to ${cfg.assignResultTo})` : ''}`,
        });
      }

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
