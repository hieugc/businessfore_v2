import type { BusinessManifest } from './contracts.ts';
import type { ResourceSymbolMap, SourceSpan } from './ts-indexer.ts';

export interface SourceRef {
  artifact: string;
  file: string;
  line: number;
  span?: SourceSpan;
  sha: string;
}

export interface ImpactGraphNode {
  id: string;
  kind: 'rule' | 'entity' | 'feature' | 'workflow' | 'flow' | 'relationship';
  label: string;
  sourceRefs: SourceRef[];
}

export interface ImpactGraphEdge {
  from: string;
  to: string;
  reason: string;
}

export interface ImpactGraph {
  revisionSha: string;
  nodes: ImpactGraphNode[];
  edges: ImpactGraphEdge[];
}

export interface ImpactItem {
  nodeId: string;
  kind: ImpactGraphNode['kind'];
  label: string;
  depth: number;
  path: string[];
  reasons: string[];
  sourceRefs: SourceRef[];
}

export interface ImpactSet {
  rootId: string;
  revisionSha: string;
  truncated: boolean;
  totalAffected: number;
  items: ImpactItem[];
}

export interface SymbolIndexEntryLike {
  symbolKind: 'entity' | 'feature';
  id: string;
  targets: Array<{ artifact: string; file: string; line: number; span?: SourceSpan; sha?: string }>;
}

export function buildImpactGraph(
  manifest: BusinessManifest,
  symbolIndex: SymbolIndexEntryLike[],
  resourceMaps: ResourceSymbolMap[],
  revisionSha: string
): ImpactGraph {
  const nodesMap = new Map<string, ImpactGraphNode>();
  const edges: ImpactGraphEdge[] = [];
  const seenEdge = new Set<string>();

  const symById = new Map<string, SourceRef[]>();
  for (const s of symbolIndex) {
    symById.set(
      `${s.symbolKind}:${s.id}`,
      s.targets.map((t) => ({
        artifact: t.artifact,
        file: t.file,
        line: t.line,
        span: t.span,
        sha: t.sha || revisionSha,
      }))
    );
  }
  for (const rm of resourceMaps) {
    const key = rm.kind === 'entity' ? `entity:${manifest.entities.find((e) => e.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') === rm.resourceId || e.name.toLowerCase() === rm.resourceId)?.name ?? rm.resourceId}` : `feature:${rm.resourceId}`;
    const existing = symById.get(key) ?? [];
    for (const r of rm.refs) {
      if (!existing.some((e) => e.file === r.file && e.line === r.span.startLine)) {
        existing.push({
          artifact: r.artifact,
          file: r.file,
          line: r.span.startLine,
          span: r.span,
          sha: r.sha,
        });
      }
    }
    symById.set(key, existing);
  }

  const ensureNode = (id: string, kind: ImpactGraphNode['kind'], label: string) => {
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        kind,
        label,
        sourceRefs: symById.get(id) ?? [],
      });
    }
  };

  const addEdge = (from: string, to: string, reason: string) => {
    const k = `${from}->${to}|${reason}`;
    if (seenEdge.has(k)) return;
    seenEdge.add(k);
    edges.push({ from, to, reason });
  };

  for (const ent of manifest.entities) {
    ensureNode(`entity:${ent.name}`, 'entity', ent.name);
  }

  for (const rel of manifest.relationships ?? []) {
    const relId = `relationship:${rel.name}`;
    ensureNode(relId, 'relationship', `${rel.from} -> ${rel.to} (${rel.cardinality})`);
    addEdge(`entity:${rel.from}`, relId, `declares relationship ${rel.name}`);
    addEdge(relId, `entity:${rel.to}`, `references ${rel.to}`);
    addEdge(`entity:${rel.to}`, `entity:${rel.from}`, `referenced by ${rel.from} (${rel.name})`);
  }

  for (const feat of manifest.features ?? []) {
    const featId = `feature:${feat.id}`;
    ensureNode(featId, 'feature', `${feat.id} (${feat.name})`);
    if (feat.entityId) {
      ensureNode(`entity:${feat.entityId}`, 'entity', feat.entityId);
      addEdge(`entity:${feat.entityId}`, featId, `persists / queries ${feat.entityId}`);
    }
    for (const step of feat.steps) {
      if (step.startsWith('call-feature:')) {
        const targetFeatId = step.slice('call-feature:'.length).trim();
        addEdge(`feature:${targetFeatId}`, featId, `invoked by ${feat.id}`);
      }
    }
  }

  for (const rule of manifest.rules ?? []) {
    const ruleId = `rule:${rule.id}`;
    ensureNode(ruleId, 'rule', `${rule.id} (${rule.kind})`);
    if (rule.entityId) {
      ensureNode(`entity:${rule.entityId}`, 'entity', rule.entityId);
      addEdge(ruleId, `entity:${rule.entityId}`, `validates ${rule.entityId}.${rule.fieldId || '*'}`);
    }
    if (rule.featureId) {
      addEdge(ruleId, `feature:${rule.featureId}`, `enforced in feature ${rule.featureId}`);
    } else if (rule.entityId) {
      for (const feat of manifest.features ?? []) {
        if (feat.entityId === rule.entityId && (feat.kind === 'command' || feat.kind === 'action' || feat.steps.includes('validate'))) {
          addEdge(ruleId, `feature:${feat.id}`, `entity rule enforced by ${feat.id}`);
        }
      }
    }
  }

  for (const wf of manifest.workflows ?? []) {
    const wfId = `workflow:${wf.id}`;
    ensureNode(wfId, 'workflow', `${wf.name} (${wf.entityId})`);
    addEdge(`entity:${wf.entityId}`, wfId, `state machine for ${wf.entityId}.${wf.stateField}`);
    for (const tr of wf.transitions) {
      addEdge(wfId, `feature:${tr.triggerId}`, `transition ${tr.fromStateId} -> ${tr.toStateId}`);
      for (const gId of tr.guardIds ?? []) {
        addEdge(`rule:${gId}`, wfId, `guards transition ${tr.id}`);
        addEdge(`rule:${gId}`, `feature:${tr.triggerId}`, `guards trigger ${tr.triggerId}`);
      }
    }
  }

  for (const flow of manifest.flows ?? []) {
    const flowId = `flow:${flow.id}`;
    ensureNode(flowId, 'flow', `${flow.name}`);
    if (flow.featureId) {
      addEdge(flowId, `feature:${flow.featureId}`, `implements feature ${flow.featureId}`);
    }
    if (flow.entityId) {
      addEdge(`entity:${flow.entityId}`, flowId, `operates on ${flow.entityId}`);
    }
    for (const n of flow.nodes) {
      if (n.kind === 'validation' && n.config?.ruleId) {
        addEdge(`rule:${n.config.ruleId}`, flowId, `checked by node "${n.label}"`);
      }
      if (n.kind === 'subflow' && n.config?.subflowId) {
        addEdge(`flow:${n.config.subflowId}`, flowId, `called as subflow in "${n.label}"`);
      }
      if (n.kind === 'execution' && n.config?.executionKind === 'call-feature' && n.config.target) {
        addEdge(`feature:${n.config.target}`, flowId, `called by flow node "${n.label}"`);
      }
      if (n.kind === 'stateTransition' && n.config?.workflowId) {
        addEdge(`workflow:${n.config.workflowId}`, flowId, `transitioned by "${n.label}"`);
      }
    }
  }

  return {
    revisionSha,
    nodes: [...nodesMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
    edges,
  };
}

export function getImpact(
  graph: ImpactGraph,
  rootId: string,
  revisionSha = graph.revisionSha,
  maxDepth = 6,
  maxNodes = 100
): ImpactSet {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, ImpactGraphEdge[]>();
  for (const e of graph.edges) {
    const arr = adj.get(e.from) ?? [];
    arr.push(e);
    adj.set(e.from, arr);
  }

  const visited = new Set<string>([rootId]);
  const items: ImpactItem[] = [];
  let truncated = false;

  const queue: Array<{ id: string; depth: number; path: string[]; reasons: string[] }> = [
    { id: rootId, depth: 0, path: [rootId], reasons: [] },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) {
      if ((adj.get(current.id) ?? []).length > 0) truncated = true;
      continue;
    }
    for (const edge of adj.get(current.id) ?? []) {
      if (visited.has(edge.to)) continue;
      if (items.length >= maxNodes) {
        truncated = true;
        return {
          rootId,
          revisionSha,
          truncated,
          totalAffected: items.length,
          items,
        };
      }
      visited.add(edge.to);
      const targetNode = nodeById.get(edge.to);
      const nextPath = [...current.path, edge.to];
      const nextReasons = [...current.reasons, edge.reason];
      items.push({
        nodeId: edge.to,
        kind: targetNode?.kind ?? 'feature',
        label: targetNode?.label ?? edge.to,
        depth: current.depth + 1,
        path: nextPath,
        reasons: nextReasons,
        sourceRefs: targetNode?.sourceRefs ?? [],
      });
      queue.push({
        id: edge.to,
        depth: current.depth + 1,
        path: nextPath,
        reasons: nextReasons,
      });
    }
  }

  return {
    rootId,
    revisionSha,
    truncated,
    totalAffected: items.length,
    items,
  };
}
