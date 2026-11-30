import type {
  BusinessManifest,
  CustomTypeDef,
  EntityDef,
  FeatureDef,
  FieldDef,
  ValidationIssue,
  ValidationResult,
} from './contracts.ts';
import { FeatureMethodRegistry, FeatureRegistryError } from './feature-registry.ts';

const PRIMITIVE_TYPES = new Set([
  'uuid',
  'string',
  'int',
  'long',
  'decimal',
  'bool',
  'boolean',
  'date',
  'datetime',
  'timestamp',
]);

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function validateManifest(manifest: BusinessManifest): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (manifest.schemaVersion !== '1.0') {
    errors.push({
      severity: 'error',
      code: 'SCHEMA_VERSION',
      path: 'schemaVersion',
      message: `Unsupported schemaVersion '${manifest.schemaVersion}'. Expected '1.0'.`,
    });
  }

  if (!manifest.project || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(manifest.project)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_PROJECT_ID',
      path: 'project',
      message: 'Project id must be a valid lowercase slug.',
    });
  }

  const customTypes = new Map<string, CustomTypeDef>();
  for (const [idx, t] of (manifest.types ?? []).entries()) {
    if (!IDENTIFIER_RE.test(t.name)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_TYPE_NAME',
        path: `types[${idx}].name`,
        message: `Type name '${t.name}' must be a valid identifier.`,
      });
    }
    if (customTypes.has(t.name)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_TYPE',
        path: `types[${idx}].name`,
        message: `Duplicate type '${t.name}'.`,
      });
    }
    customTypes.set(t.name, t);
    if ((t.kind === 'enum' || t.kind === 'constants') && !(t.values?.length || t.members?.length)) {
      errors.push({
        severity: 'error',
        code: 'EMPTY_ENUM_VALUES',
        path: `types[${idx}]`,
        message: `Type '${t.name}' (${t.kind}) requires at least one value or member.`,
      });
    }
  }

  const entitiesByName = new Map<string, EntityDef>();
  const fieldsById = new Map<string, { entity: string; field: FieldDef }>();

  for (const [eIdx, entity] of (manifest.entities ?? []).entries()) {
    if (!IDENTIFIER_RE.test(entity.name)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ENTITY_NAME',
        path: `entities[${eIdx}].name`,
        message: `Entity name '${entity.name}' must be a valid identifier.`,
      });
    }
    if (entitiesByName.has(entity.name)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_ENTITY',
        path: `entities[${eIdx}].name`,
        message: `Duplicate entity '${entity.name}'.`,
      });
    }
    entitiesByName.set(entity.name, entity);

    const fieldNames = new Set<string>();
    for (const [fIdx, field] of (entity.fields ?? []).entries()) {
      if (!IDENTIFIER_RE.test(field.name)) {
        errors.push({
          severity: 'error',
          code: 'INVALID_FIELD_NAME',
          path: `entities[${eIdx}].fields[${fIdx}].name`,
          message: `Field name '${field.name}' on '${entity.name}' is invalid.`,
        });
      }
      if (fieldNames.has(field.name)) {
        errors.push({
          severity: 'error',
          code: 'DUPLICATE_FIELD',
          path: `entities[${eIdx}].fields[${fIdx}].name`,
          message: `Duplicate field '${field.name}' on entity '${entity.name}'.`,
        });
      }
      fieldNames.add(field.name);

      if (!PRIMITIVE_TYPES.has(field.type) && !customTypes.has(field.type)) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_FIELD_TYPE',
          path: `entities[${eIdx}].fields[${fIdx}].type`,
          message: `Field '${entity.name}.${field.name}' references unknown type '${field.type}'.`,
        });
      }
      if (field.id) {
        fieldsById.set(field.id, { entity: entity.name, field });
      }
    }

    if (!entity.fields.some((f) => f.name === (entity.primaryKey || 'Id'))) {
      warnings.push({
        severity: 'warning',
        code: 'MISSING_PRIMARY_KEY',
        path: `entities[${eIdx}]`,
        message: `Entity '${entity.name}' does not explicitly declare primary key field '${entity.primaryKey || 'Id'}'.`,
      });
    }
  }

  for (const [rIdx, rel] of (manifest.relationships ?? []).entries()) {
    const fromEnt = entitiesByName.get(rel.from);
    const toEnt = entitiesByName.get(rel.to);
    if (!fromEnt) {
      errors.push({
        severity: 'error',
        code: 'REL_UNKNOWN_FROM',
        path: `relationships[${rIdx}].from`,
        message: `Relationship '${rel.name}' references unknown source entity '${rel.from}'.`,
      });
    }
    if (!toEnt) {
      errors.push({
        severity: 'error',
        code: 'REL_UNKNOWN_TO',
        path: `relationships[${rIdx}].to`,
        message: `Relationship '${rel.name}' references unknown target entity '${rel.to}'.`,
      });
    }
    if (rel.cardinality === 'manyToMany' && !rel.joinTable) {
      errors.push({
        severity: 'error',
        code: 'REL_MISSING_JOIN_TABLE',
        path: `relationships[${rIdx}].joinTable`,
        message: `Many-to-many relationship '${rel.name}' requires joinTable.`,
      });
    }
    if (rel.cardinality !== 'manyToMany') {
      if (!rel.foreignKey) {
        errors.push({
          severity: 'error',
          code: 'REL_MISSING_FK',
          path: `relationships[${rIdx}].foreignKey`,
          message: `Relationship '${rel.name}' requires foreignKey.`,
        });
      } else if (toEnt && rel.cardinality === 'oneToMany' && !toEnt.fields.some((f) => f.name === rel.foreignKey)) {
        errors.push({
          severity: 'error',
          code: 'REL_FK_FIELD_MISSING',
          path: `relationships[${rIdx}].foreignKey`,
          message: `Foreign key '${rel.foreignKey}' not found on target entity '${rel.to}'.`,
        });
      }
    }
  }

  const featuresById = new Map<string, FeatureDef>();
  for (const [idx, feat] of (manifest.features ?? []).entries()) {
    if (featuresById.has(feat.id)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_FEATURE',
        path: `features[${idx}].id`,
        message: `Duplicate feature ID '${feat.id}'.`,
      });
    }
    featuresById.set(feat.id, feat);
    if (feat.entityId && !entitiesByName.has(feat.entityId)) {
      errors.push({
        severity: 'error',
        code: 'FEATURE_UNKNOWN_ENTITY',
        path: `features[${idx}].entityId`,
        message: `Feature '${feat.id}' references unknown entity '${feat.entityId}'.`,
      });
    }
  }

  let featureRegistry: FeatureMethodRegistry | null = null;
  try {
    featureRegistry = FeatureMethodRegistry.Build(manifest.features ?? []);
  } catch (err) {
    if (err instanceof FeatureRegistryError) {
      errors.push({
        severity: 'error',
        code: err.code,
        path: err.path,
        message: err.message,
      });
    }
  }

  for (const [wIdx, wf] of (manifest.workflows ?? []).entries()) {
    const ent = entitiesByName.get(wf.entityId);
    if (!ent) {
      errors.push({
        severity: 'error',
        code: 'WF_UNKNOWN_ENTITY',
        path: `workflows[${wIdx}].entityId`,
        message: `Workflow '${wf.id}' references unknown entity '${wf.entityId}'.`,
      });
    } else if (!ent.fields.some((f) => f.name === wf.stateField)) {
      errors.push({
        severity: 'error',
        code: 'WF_UNKNOWN_STATE_FIELD',
        path: `workflows[${wIdx}].stateField`,
        message: `Workflow '${wf.id}' stateField '${wf.stateField}' missing on '${wf.entityId}'.`,
      });
    }

    const stateIds = new Set(wf.states.map((s) => s.id));
    if (!stateIds.has(wf.initialStateId)) {
      errors.push({
        severity: 'error',
        code: 'WF_INVALID_INITIAL',
        path: `workflows[${wIdx}].initialStateId`,
        message: `Initial state '${wf.initialStateId}' is not declared in workflow '${wf.id}'.`,
      });
    }
    for (const [tIdx, tr] of wf.transitions.entries()) {
      if (!stateIds.has(tr.fromStateId) || !stateIds.has(tr.toStateId)) {
        errors.push({
          severity: 'error',
          code: 'WF_INVALID_TRANSITION_STATE',
          path: `workflows[${wIdx}].transitions[${tIdx}]`,
          message: `Transition '${tr.id}' references undeclared state.`,
        });
      }
      if (!featuresById.has(tr.triggerId)) {
        warnings.push({
          severity: 'warning',
          code: 'WF_UNBOUND_TRIGGER',
          path: `workflows[${wIdx}].transitions[${tIdx}].triggerId`,
          message: `Transition '${tr.id}' trigger '${tr.triggerId}' has no matching feature.`,
        });
      }
    }
  }

  const rolesById = new Set((manifest.roles ?? []).map((r) => r.id));
  for (const [gIdx, grant] of (manifest.grants ?? []).entries()) {
    if (!rolesById.has(grant.roleId)) {
      errors.push({
        severity: 'error',
        code: 'GRANT_UNKNOWN_ROLE',
        path: `grants[${gIdx}].roleId`,
        message: `Grant references undeclared role '${grant.roleId}'.`,
      });
    }
    if (!featuresById.has(grant.featureId)) {
      errors.push({
        severity: 'error',
        code: 'GRANT_UNKNOWN_FEATURE',
        path: `grants[${gIdx}].featureId`,
        message: `Grant references undeclared feature '${grant.featureId}'.`,
      });
    }
  }

  for (const [rIdx, rule] of (manifest.rules ?? []).entries()) {
    if (!entitiesByName.has(rule.entityId)) {
      errors.push({
        severity: 'error',
        code: 'RULE_UNKNOWN_ENTITY',
        path: `rules[${rIdx}].entityId`,
        message: `Rule '${rule.id}' references unknown entity '${rule.entityId}'.`,
      });
    }
    if (rule.fieldId && !fieldsById.has(rule.fieldId)) {
      const entity = entitiesByName.get(rule.entityId);
      if (!entity || !entity.fields.some((f) => f.name === rule.fieldId)) {
        warnings.push({
          severity: 'warning',
          code: 'RULE_FIELD_UNRESOLVED',
          path: `rules[${rIdx}].fieldId`,
          message: `Rule '${rule.id}' fieldId '${rule.fieldId}' did not match a field id or name.`,
        });
      }
    }
    if (rule.isAsync) {
      warnings.push({
        severity: 'warning',
        code: 'ASYNC_RULE_REVIEW',
        path: `rules[${rIdx}]`,
        message: `Async custom rule '${rule.id}' relies on fixture '${rule.fixtureId || 'unassigned'}' for verification.`,
      });
    }
  }

  const flowIds = new Set<string>();
  for (const [flIdx, flow] of (manifest.flows ?? []).entries()) {
    if (flowIds.has(flow.id)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_FLOW',
        path: `flows[${flIdx}].id`,
        message: `Duplicate flow ID '${flow.id}'.`,
      });
    }
    flowIds.add(flow.id);

    const nodeMap = new Map(flow.nodes.map((n) => [n.id, n]));
    const starts = flow.nodes.filter((n) => n.kind === 'start');
    const ends = flow.nodes.filter((n) => n.kind === 'end');

    if (starts.length !== 1) {
      errors.push({
        severity: 'error',
        code: 'FLOW_START_COUNT',
        path: `flows[${flIdx}].nodes`,
        message: `Flow '${flow.name}' must have exactly 1 Start operator (found ${starts.length}).`,
      });
    }
    if (ends.length < 1) {
      errors.push({
        severity: 'error',
        code: 'FLOW_MISSING_END',
        path: `flows[${flIdx}].nodes`,
        message: `Flow '${flow.name}' requires at least 1 End operator.`,
      });
    }

    for (const [eIdx, edge] of flow.edges.entries()) {
      if (!nodeMap.has(edge.fromNodeId) || !nodeMap.has(edge.toNodeId)) {
        errors.push({
          severity: 'error',
          code: 'FLOW_DANGLING_EDGE',
          path: `flows[${flIdx}].edges[${eIdx}]`,
          message: `Edge '${edge.id}' in flow '${flow.name}' references missing node.`,
        });
      }
    }

    const workflowsById = new Set((manifest.workflows ?? []).map((w) => w.id));
    const allFlowIds = new Set((manifest.flows ?? []).map((f) => f.id));
    const reachable = new Set<string>();
    if (starts[0]) {
      const q = [starts[0].id];
      while (q.length > 0) {
        const cur = q.shift()!;
        if (reachable.has(cur)) continue;
        reachable.add(cur);
        for (const edge of flow.edges.filter((e) => e.fromNodeId === cur)) {
          if (nodeMap.has(edge.toNodeId) && !reachable.has(edge.toNodeId)) q.push(edge.toNodeId);
        }
      }
    }

    for (const node of flow.nodes) {
      if (starts.length === 1 && !reachable.has(node.id)) {
        warnings.push({
          severity: 'warning',
          code: 'FLOW_UNREACHABLE_NODE',
          path: `flows[${flIdx}].nodes.${node.id}`,
          message: `Node '${node.label}' in '${flow.name}' is unreachable from Start.`,
        });
      }
      if (node.kind === 'condition') {
        const out = flow.edges.filter((e) => e.fromNodeId === node.id);
        const hasTrue = out.some((e) => e.branch === 'true' || !e.branch || e.branch === 'default');
        const hasFalse = out.some((e) => e.branch === 'false');
        if (!hasTrue || !hasFalse) {
          warnings.push({
            severity: 'warning',
            code: 'FLOW_INCOMPLETE_BRANCH',
            path: `flows[${flIdx}].nodes.${node.id}`,
            message: `If/Else node '${node.label}' in '${flow.name}' should connect both True and False branches.`,
          });
        }
      } else if (node.kind === 'switch') {
        const out = flow.edges.filter((e) => e.fromNodeId === node.id);
        if (out.length === 0) {
          warnings.push({
            severity: 'warning',
            code: 'FLOW_SWITCH_NO_CASES',
            path: `flows[${flIdx}].nodes.${node.id}`,
            message: `Switch node '${node.label}' in '${flow.name}' has no outgoing case edges.`,
          });
        }
      } else if (node.kind === 'subflow') {
        const subId = node.config?.subflowId;
        if (!subId) {
          errors.push({
            severity: 'error',
            code: 'FLOW_MISSING_SUBFLOW_ID',
            path: `flows[${flIdx}].nodes.${node.id}.config.subflowId`,
            message: `Subflow node '${node.label}' requires a target subflowId.`,
          });
        } else if (subId === flow.id) {
          errors.push({
            severity: 'error',
            code: 'FLOW_SELF_RECURSIVE_SUBFLOW',
            path: `flows[${flIdx}].nodes.${node.id}.config.subflowId`,
            message: `Subflow node '${node.label}' cannot invoke its own flow '${flow.id}'.`,
          });
        } else if (!allFlowIds.has(subId)) {
          errors.push({
            severity: 'error',
            code: 'FLOW_UNKNOWN_SUBFLOW',
            path: `flows[${flIdx}].nodes.${node.id}.config.subflowId`,
            message: `Subflow node '${node.label}' references unknown flow '${subId}'.`,
          });
        }
      } else if (node.kind === 'stateTransition') {
        const wfId = node.config?.workflowId;
        if (wfId && !workflowsById.has(wfId)) {
          errors.push({
            severity: 'error',
            code: 'FLOW_UNKNOWN_WORKFLOW',
            path: `flows[${flIdx}].nodes.${node.id}.config.workflowId`,
            message: `StateTransition node '${node.label}' references unknown workflow '${wfId}'.`,
          });
        }
      } else if (node.kind === 'execution' && node.config?.executionKind === 'query') {
        const tgt = node.config?.target || flow.entityId || '';
        if (tgt && !entitiesByName.has(tgt)) {
          warnings.push({
            severity: 'warning',
            code: 'FLOW_IO_MISSING_TARGET',
            path: `flows[${flIdx}].nodes.${node.id}.config.target`,
            message: `Query node '${node.label}' targets '${tgt}' which is not in manifest entities.`,
          });
        }
      } else if (node.kind === 'execution' && node.config?.executionKind === 'call-feature' && node.config?.target) {
        if (featureRegistry) {
          const resolution = featureRegistry.tryResolve(node.config.target, {
            params: (node.inputSchema ?? []).map((p) => ({
              name: p.name,
              typeRef: p.type,
              required: p.required,
            })),
            sourcePath: `flows[${flIdx}].nodes.${node.id}`,
          });
          for (const issue of resolution.issues) {
            if (issue.code === 'CALLABLE_NOT_FOUND') {
              warnings.push({
                severity: 'warning',
                code: issue.code,
                path: issue.path,
                message: issue.message,
              });
            } else {
              errors.push({
                severity: 'error',
                code: issue.code === 'SIGNATURE_TYPE_MISMATCH' || issue.code === 'SIGNATURE_PARAM_MISSING' ? 'FLOW_SIGNATURE_MISMATCH' : issue.code,
                path: issue.path,
                message: issue.message,
              });
            }
          }
        }
      } else if (node.kind === 'forEach' && !node.config?.collectionExpression) {
        warnings.push({
          severity: 'warning',
          code: 'FLOW_FOREACH_COLLECTION',
          path: `flows[${flIdx}].nodes.${node.id}.config.collectionExpression`,
          message: `ForEach node '${node.label}' should specify collectionExpression.`,
        });
      } else if (node.kind === 'tryCatch') {
        const hasCatch = flow.edges.some((e) => e.fromNodeId === node.id && e.branch === 'catch');
        if (!hasCatch) {
          warnings.push({
            severity: 'warning',
            code: 'FLOW_TRYCATCH_NO_CATCH',
            path: `flows[${flIdx}].nodes.${node.id}`,
            message: `Try/Catch node '${node.label}' has no 'catch' error handler branch.`,
          });
        }
      }

      // DF-01: validate declared node inputSchema / outputSchema field names
      for (const [pIdx, port] of (node.inputSchema ?? []).entries()) {
        if (!port.name || !IDENTIFIER_RE.test(port.name)) {
          errors.push({
            severity: 'error',
            code: 'FLOW_INVALID_IO_FIELD',
            path: `flows[${flIdx}].nodes.${node.id}.inputSchema[${pIdx}].name`,
            message: `Input schema field '${port.name}' on '${node.label}' must be a valid identifier.`,
          });
        }
      }
      for (const [pIdx, port] of (node.outputSchema ?? []).entries()) {
        if (!port.name || !IDENTIFIER_RE.test(port.name)) {
          errors.push({
            severity: 'error',
            code: 'FLOW_INVALID_IO_FIELD',
            path: `flows[${flIdx}].nodes.${node.id}.outputSchema[${pIdx}].name`,
            message: `Output schema field '${port.name}' on '${node.label}' must be a valid identifier.`,
          });
        }
      }
    }

    // DF-01: Variable scope & upstream dataflow check along reachable paths
    if (starts.length === 1) {
      const flowEntity = entitiesByName.get(starts[0].config?.entityId || flow.entityId || '');
      const declaredVars = new Set<string>(['input', 'lastError', 'lastNotification', 'loopIteration']);
      for (const p of starts[0].config?.routeParams ?? []) declaredVars.add(p.name);
      for (const p of starts[0].config?.queryParams ?? []) declaredVars.add(p.name);
      for (const f of flowEntity?.fields ?? []) declaredVars.add(f.name);
      for (const node of flow.nodes) {
        if (node.kind === 'variable' && node.config?.varName) declaredVars.add(node.config.varName.trim());
        if (node.kind === 'transform' && node.config?.varName) declaredVars.add(node.config.varName.trim());
        if (node.kind === 'forEach' && node.config?.itemVarName) {
          declaredVars.add(node.config.itemVarName.trim());
          declaredVars.add(`${node.config.itemVarName.trim()}Index`);
        }
        if (node.config?.assignResultTo) declaredVars.add(node.config.assignResultTo.trim());
        for (const outP of node.outputSchema ?? []) {
          if (outP.name) declaredVars.add(outP.name.trim());
        }
      }

      const extractRootIdent = (expr?: string): string | null => {
        if (!expr) return null;
        const trimmed = expr.trim();
        if (!trimmed) return null;
        if (
          (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
          (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
          trimmed === 'true' ||
          trimmed === 'false' ||
          trimmed === 'null' ||
          !Number.isNaN(Number(trimmed))
        ) {
          return null;
        }
        const firstToken = trimmed.split(/[\s+\-*/()[\]]+/)[0];
        if (!firstToken) return null;
        const root = firstToken.split('.')[0];
        return IDENTIFIER_RE.test(root) ? root : null;
      };

      for (const node of flow.nodes) {
        if (!reachable.has(node.id)) continue;
        const refs: Array<{ label: string; expr?: string }> = [];
        if (node.kind === 'condition' || node.kind === 'while' || node.kind === 'switch') {
          refs.push({ label: 'leftOperand', expr: node.config?.leftOperand });
        } else if (node.kind === 'variable') {
          refs.push({ label: 'expression', expr: node.config?.expression });
        } else if (node.kind === 'forEach') {
          refs.push({ label: 'collectionExpression', expr: node.config?.collectionExpression });
        } else if (node.kind === 'end') {
          refs.push({ label: 'outputExpression', expr: node.config?.outputExpression });
        }

        for (const ref of refs) {
          const root = extractRootIdent(ref.expr);
          if (root && !declaredVars.has(root)) {
            warnings.push({
              severity: 'warning',
              code: 'FLOW_UNBOUND_VARIABLE',
              path: `flows[${flIdx}].nodes.${node.id}.config.${ref.label}`,
              message: `Node '${node.label}' references '${root}' which is not declared in Start params, upstream outputs, or entity fields.`,
            });
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
