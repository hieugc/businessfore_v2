import type { BusinessFlowDef, FlowEdgeDef, FlowNodeDef } from './contracts.ts';

export interface ExecutionStage {
  id: string;
  mode: 'sequential' | 'parallel';
  maxDegree: number;
  nodeIds: string[];
  outputSlots: string[];
  dependsOn: string[];
}

export interface StepFailure {
  nodeId: string;
  code: string;
  retryable: boolean;
  message: string;
}

function isIndependentReadNode(node: FlowNodeDef): boolean {
  if (node.kind === 'execution') {
    const ek = node.config?.executionKind || 'save';
    return ek === 'query' || ek === 'external-api' || ek === 'compute';
  }
  return node.kind === 'variable' || node.kind === 'transform' || node.kind === 'validation';
}

function isStatefulWriteNode(node: FlowNodeDef): boolean {
  if (node.kind === 'execution') {
    const ek = node.config?.executionKind || 'save';
    return ek === 'save' || ek === 'background' || ek === 'call-feature';
  }
  return node.kind === 'stateTransition' || node.kind === 'notification';
}

export const AsyncPipelineEmitter = {
  partition(flow: BusinessFlowDef, defaultMaxDegree = 4): ExecutionStage[] {
    const nodeMap = new Map(flow.nodes.map((n) => [n.id, n]));
    const inEdges = new Map<string, FlowEdgeDef[]>();
    const outEdges = new Map<string, FlowEdgeDef[]>();
    for (const node of flow.nodes) {
      inEdges.set(node.id, []);
      outEdges.set(node.id, []);
    }
    for (const edge of flow.edges) {
      outEdges.get(edge.fromNodeId)?.push(edge);
      inEdges.get(edge.toNodeId)?.push(edge);
    }

    const startNode = flow.nodes.find((n) => n.kind === 'start');
    if (!startNode) return [];

    // Compute longest-path topological level from Start via Kahn BFS (cycle-guarded).
    const reachable = new Set<string>();
    const queue = [startNode.id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (reachable.has(cur)) continue;
      reachable.add(cur);
      for (const e of outEdges.get(cur) ?? []) {
        if (nodeMap.has(e.toNodeId) && !reachable.has(e.toNodeId)) queue.push(e.toNodeId);
      }
    }

    const levelOf = new Map<string, number>();
    const inDegree = new Map<string, number>();
    for (const id of reachable) inDegree.set(id, 0);
    for (const id of reachable) {
      for (const e of outEdges.get(id) ?? []) {
        if (reachable.has(e.toNodeId)) {
          inDegree.set(e.toNodeId, (inDegree.get(e.toNodeId) ?? 0) + 1);
        }
      }
    }

    const ready: string[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) {
        levelOf.set(id, 0);
        ready.push(id);
      }
    }
    ready.sort();

    while (ready.length > 0) {
      const cur = ready.shift()!;
      const curLevel = levelOf.get(cur) ?? 0;
      const outgoing = [...(outEdges.get(cur) ?? [])].sort((a, b) => a.toNodeId.localeCompare(b.toNodeId));
      for (const e of outgoing) {
        if (!reachable.has(e.toNodeId)) continue;
        levelOf.set(e.toNodeId, Math.max(levelOf.get(e.toNodeId) ?? 0, curLevel + 1));
        const rem = (inDegree.get(e.toNodeId) ?? 0) - 1;
        inDegree.set(e.toNodeId, rem);
        if (rem <= 0) {
          ready.push(e.toNodeId);
          ready.sort();
        }
      }
    }

    // Group reachable nodes by topological level.
    const nodesByLevel = new Map<number, FlowNodeDef[]>();
    for (const id of reachable) {
      const node = nodeMap.get(id)!;
      const lvl = levelOf.get(id) ?? 0;
      const bucket = nodesByLevel.get(lvl) ?? [];
      bucket.push(node);
      nodesByLevel.set(lvl, bucket);
    }

    const stages: ExecutionStage[] = [];
    const stageIdByNode = new Map<string, string>();
    const sortedLevels = [...nodesByLevel.keys()].sort((a, b) => a - b);

    let stageSeq = 1;
    for (const lvl of sortedLevels) {
      const nodes = [...(nodesByLevel.get(lvl) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
      const parallelReads = nodes.filter((n) => isIndependentReadNode(n));
      const sequentialOthers = nodes.filter((n) => !isIndependentReadNode(n));

      // Group 2+ independent reads at the same level into one bounded parallel stage.
      // Singletons or DbContext/stateful mutations run in sequential stages so EF DbContext is never accessed concurrently.
      if (parallelReads.length >= 2) {
        const deps = new Set<string>();
        const outputSlots: string[] = [];
        for (const n of parallelReads) {
          for (const ie of inEdges.get(n.id) ?? []) {
            const upstreamStage = stageIdByNode.get(ie.fromNodeId);
            if (upstreamStage) deps.add(upstreamStage);
          }
          outputSlots.push(n.config?.assignResultTo?.trim() || `${n.id}_result`);
        }
        const stageId = `stage-${String(stageSeq++).padStart(2, '0')}`;
        for (const n of parallelReads) stageIdByNode.set(n.id, stageId);
        stages.push({
          id: stageId,
          mode: 'parallel',
          maxDegree: Math.min(defaultMaxDegree, parallelReads.length),
          nodeIds: parallelReads.map((n) => n.id),
          outputSlots,
          dependsOn: [...deps].sort(),
        });
      } else if (parallelReads.length === 1) {
        sequentialOthers.unshift(parallelReads[0]);
      }

      // Emit each stateful write or single non-parallel node in deterministic sequential order
      for (const n of sequentialOthers) {
        const deps = new Set<string>();
        for (const ie of inEdges.get(n.id) ?? []) {
          const upstreamStage = stageIdByNode.get(ie.fromNodeId);
          if (upstreamStage) deps.add(upstreamStage);
        }
        // Any EF/DbContext mutation must wait for preceding stages cleanly
        if (isStatefulWriteNode(n) && stages.length > 0 && deps.size === 0) {
          deps.add(stages[stages.length - 1].id);
        }
        const stageId = `stage-${String(stageSeq++).padStart(2, '0')}`;
        stageIdByNode.set(n.id, stageId);
        stages.push({
          id: stageId,
          mode: 'sequential',
          maxDegree: 1,
          nodeIds: [n.id],
          outputSlots: [n.config?.assignResultTo?.trim() || `${n.id}_result`],
          dependsOn: [...deps].sort(),
        });
      }
    }

    return stages;
  },
};

export async function executeAsyncPipelineStages<T = unknown>(
  stages: ReadonlyArray<ExecutionStage>,
  runner: (nodeId: string, signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  resultsByNodeId: Record<string, T>;
  executedNodeIds: string[];
  failure?: StepFailure;
}> {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener('abort', forwardAbort, { once: true });

  const resultsByNodeId: Record<string, T> = {};
  const executedNodeIds: string[] = [];

  try {
    for (const stage of stages) {
      if (controller.signal.aborted) {
        return {
          ok: false,
          resultsByNodeId,
          executedNodeIds,
          failure: {
            nodeId: stage.nodeIds[0] ?? stage.id,
            code: 'STAGE_CANCELLED',
            retryable: false,
            message: `Pipeline cancelled before stage '${stage.id}'.`,
          },
        };
      }

      if (stage.mode === 'parallel') {
        const active: Array<Promise<void>> = [];
        const limit = Math.max(1, stage.maxDegree);
        let idx = 0;
        const runNext = async (): Promise<void> => {
          while (idx < stage.nodeIds.length) {
            const nodeId = stage.nodeIds[idx++];
            if (controller.signal.aborted) {
              throw new DOMException(`Cancelled before node ${nodeId}`, 'AbortError');
            }
            const res = await runner(nodeId, controller.signal);
            resultsByNodeId[nodeId] = res;
            executedNodeIds.push(nodeId);
          }
        };
        for (let w = 0; w < Math.min(limit, stage.nodeIds.length); w++) {
          active.push(runNext());
        }
        await Promise.all(active);
      } else {
        for (const nodeId of stage.nodeIds) {
          if (controller.signal.aborted) {
            throw new DOMException(`Cancelled before node ${nodeId}`, 'AbortError');
          }
          const res = await runner(nodeId, controller.signal);
          resultsByNodeId[nodeId] = res;
          executedNodeIds.push(nodeId);
        }
      }
    }

    return { ok: true, resultsByNodeId, executedNodeIds };
  } catch (err) {
    controller.abort(err);
    const isAbort = (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
    return {
      ok: false,
      resultsByNodeId,
      executedNodeIds,
      failure: {
        nodeId: executedNodeIds[executedNodeIds.length - 1] ?? stages[0]?.id ?? 'unknown',
        code: isAbort ? 'BRANCH_CANCELLED' : 'BRANCH_FAILED',
        retryable: !isAbort,
        message: err instanceof Error ? err.message : String(err),
      },
    };
  } finally {
    signal?.removeEventListener('abort', forwardAbort);
  }
}
