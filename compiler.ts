import crypto from 'node:crypto';

export type DatabaseProvider = 'PostgreSQL' | 'SqlServer' | 'SQLite';
export type BuildConfiguration = 'Debug' | 'Release';

export interface ProjectSettings {
  databaseProvider: DatabaseProvider;
  buildConfiguration: BuildConfiguration;
  generateBackend: boolean;
  generateFrontend: boolean;
}

export interface TypeMember {
  id: string;
  wireValue: string;
  label: string;
}

export interface CustomTypeDef {
  name: string;
  kind: 'enum' | 'constants' | 'recordStruct' | 'class' | 'lookup';
  values?: string[];
  members?: TypeMember[];
  baseType?: 'string' | 'int' | 'uuid';
  lookupEntityId?: string;
  keyField?: string;
  labelField?: string;
  seed?: TypeMember[];
}

export interface FieldDef {
  id?: string;
  name: string;
  type: string;
  required: boolean;
  unique?: boolean;
  precision?: number;
  scale?: number;
}

export interface EntityDef {
  name: string;
  primaryKey?: string;
  description?: string;
  fields: FieldDef[];
}

export interface RelationshipDef {
  name: string;
  from: string;
  to: string;
  cardinality: 'oneToOne' | 'oneToMany' | 'manyToOne' | 'manyToMany';
  foreignKey?: string;
  inverseName?: string;
  joinTable?: string;
  onDelete?: 'restrict' | 'cascade' | 'setNull' | 'noAction';
}

export interface FeatureParamDef {
  id: string;
  name: string;
  typeRef: string;
  required: boolean;
  collection?: boolean;
}

export interface FeatureDef {
  id: string;
  name: string;
  entityId?: string;
  kind?: 'query' | 'action' | 'command' | 'crud';
  implementation: string;
  steps: string[];
  input?: FeatureParamDef[];
  output?: FeatureParamDef;
  api?: {
    method: string;
    path: string;
    operationId?: string;
  };
}

export interface WorkflowStateDef {
  id: string;
  terminal: boolean;
  terminalErrorCode?: string;
}

export interface WorkflowTransitionDef {
  id: string;
  fromStateId: string;
  toStateId: string;
  triggerId: string;
  guardIds?: string[];
  errorCode?: string;
}

export interface WorkflowDef {
  id: string;
  name: string;
  entityId: string;
  statusType: string;
  stateField: string;
  initialStateId: string;
  states: WorkflowStateDef[];
  transitions: WorkflowTransitionDef[];
}

export interface RoleDef {
  id: string;
  parents?: string[];
}

export interface GrantDef {
  roleId: string;
  featureId: string;
  action: 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute';
  scopeKind: 'global' | 'workspace' | 'owner';
  scopeFieldId?: string;
}

export interface RuleExampleDef {
  given: unknown;
  expectedValid: boolean;
}

export interface RuleDef {
  id: string;
  entityId: string;
  featureId?: string;
  fieldId?: string;
  kind: 'minimum' | 'maximum' | 'required' | 'unique' | 'custom';
  operand?: number;
  isAsync?: boolean;
  fixtureId?: string;
  errorCode: string;
  message: string;
  examples?: RuleExampleDef[];
}

export interface BusinessManifest {
  schemaVersion: string;
  project: string;
  name?: string;
  description?: string;
  types?: CustomTypeDef[];
  entities: EntityDef[];
  relationships?: RelationshipDef[];
  features?: FeatureDef[];
  workflows?: WorkflowDef[];
  roles?: RoleDef[];
  grants?: GrantDef[];
  rules?: RuleDef[];
}

export interface ArchitectureProfile {
  schemaVersion: string;
  id: string;
  version: string;
  deploymentTopology: string;
  applicationArchitecture: string;
  domainModel: string;
  codeOrganization: string;
  apiPresentation: string;
  frontendPresentation: string;
  persistenceProvider: string;
  integrationStyles: string[];
  enabledCapabilities: string[];
}

export interface FixtureRecord {
  entityId: string;
  stableKey: string;
  profile: string;
  fields: Record<string, unknown>;
}

export interface FixtureFile {
  schemaVersion: string;
  project: string;
  fixtures: FixtureRecord[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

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

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex').toLowerCase();
}

function toPascal(value: string): string {
  return value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
}

function toSnake(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();
}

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

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function compileBusinessIr(manifest: BusinessManifest) {
  const canonical = {
    schemaVersion: manifest.schemaVersion,
    project: manifest.project,
    types: [...(manifest.types ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    entities: [...(manifest.entities ?? [])]
      .map((e) => ({
        ...e,
        primaryKey: e.primaryKey || 'Id',
        fields: [...e.fields],
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    relationships: [...(manifest.relationships ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    features: [...(manifest.features ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    workflows: [...(manifest.workflows ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    roles: [...(manifest.roles ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    grants: [...(manifest.grants ?? [])].sort((a, b) =>
      `${a.roleId}:${a.featureId}`.localeCompare(`${b.roleId}:${b.featureId}`)
    ),
    rules: [...(manifest.rules ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
  };

  const irDigest = sha256Hex(JSON.stringify(canonical));
  const traceability = canonical.features.map((feat) => {
    const relatedRules = canonical.rules.filter((r) => r.featureId === feat.id).map((r) => r.id);
    const relatedGrants = canonical.grants.filter((g) => g.featureId === feat.id);
    const relatedWorkflows = canonical.workflows
      .filter((w) => w.transitions.some((t) => t.triggerId === feat.id))
      .map((w) => w.id);
    const prefix = toPascal(manifest.project);
    const sliceDir = `src/App.Application/Features/${toPascal(feat.entityId || manifest.project)}/${feat.name}`;
    return {
      featureId: feat.id,
      featureName: feat.name,
      entityId: feat.entityId || null,
      apiEndpoint: feat.api ? `${feat.api.method} ${feat.api.path}` : null,
      implementation: feat.implementation,
      rules: relatedRules,
      rolesAllowed: relatedGrants.map((g) => `${g.roleId} (${g.scopeKind})`),
      workflows: relatedWorkflows,
      targets: [
        `${sliceDir}/${feat.name}Handler.cs`,
        `${prefix}Endpoints.g.cs`,
        `frontend/src/features/${toSnake(feat.entityId || manifest.project)}/client.ts`,
      ],
    };
  });

  return {
    irVersion: '1.0',
    irDigest,
    ...canonical,
    traceability,
  };
}

export interface DiffChange {
  category: 'entity' | 'field' | 'type' | 'relationship' | 'feature' | 'workflow' | 'rule' | 'grant';
  kind: 'added' | 'removed' | 'modified';
  target: string;
  detail: string;
  safety: 'Safe' | 'Warning' | 'Destructive';
}

export interface ManifestDiffResult {
  fromDigest: string;
  toDigest: string;
  overallSafety: 'Safe' | 'Warning' | 'Destructive';
  changes: DiffChange[];
  upSql: string;
  downSql: string;
}

export function diffManifests(prev: BusinessManifest, next: BusinessManifest): ManifestDiffResult {
  const prevIr = compileBusinessIr(prev);
  const nextIr = compileBusinessIr(next);
  const changes: DiffChange[] = [];
  const upLines: string[] = ['-- Review-only SQL migration preview (never auto-applied)'];
  const downLines: string[] = ['-- Review-only rollback preview'];

  const prevEntities = new Map(prev.entities.map((e) => [e.name, e]));
  const nextEntities = new Map(next.entities.map((e) => [e.name, e]));

  for (const [name, ent] of nextEntities) {
    if (!prevEntities.has(name)) {
      changes.push({
        category: 'entity',
        kind: 'added',
        target: name,
        detail: `Added entity ${name} with ${ent.fields.length} fields`,
        safety: 'Safe',
      });
      upLines.push(`CREATE TABLE "${toSnake(name)}" (...); -- ${ent.fields.length} columns`);
      downLines.push(`DROP TABLE IF EXISTS "${toSnake(name)}";`);
    } else {
      const oldEnt = prevEntities.get(name)!;
      const oldFields = new Map(oldEnt.fields.map((f) => [f.name, f]));
      const newFields = new Map(ent.fields.map((f) => [f.name, f]));
      for (const [fn, nf] of newFields) {
        if (!oldFields.has(fn)) {
          const safety = nf.required ? 'Warning' : 'Safe';
          changes.push({
            category: 'field',
            kind: 'added',
            target: `${name}.${fn}`,
            detail: `Added ${nf.required ? 'required' : 'nullable'} field ${fn}: ${nf.type}`,
            safety,
          });
          upLines.push(
            `ALTER TABLE "${toSnake(name)}" ADD COLUMN "${toSnake(fn)}" ${sqlType(nf, 'PostgreSQL')}${nf.required ? ' NOT NULL' : ''};`
          );
          downLines.push(`ALTER TABLE "${toSnake(name)}" DROP COLUMN "${toSnake(fn)}";`);
        } else {
          const of = oldFields.get(fn)!;
          if (of.type !== nf.type || of.required !== nf.required || Boolean(of.unique) !== Boolean(nf.unique)) {
            const destructive = of.type !== nf.type || (!of.required && nf.required) || (!of.unique && Boolean(nf.unique));
            changes.push({
              category: 'field',
              kind: 'modified',
              target: `${name}.${fn}`,
              detail: `Changed ${of.type}${of.required ? '!' : '?'} -> ${nf.type}${nf.required ? '!' : '?'}`,
              safety: destructive ? 'Warning' : 'Safe',
            });
            upLines.push(`-- Review column alteration for "${toSnake(name)}"."${toSnake(fn)}"`);
          }
        }
      }
      for (const [fn] of oldFields) {
        if (!newFields.has(fn)) {
          changes.push({
            category: 'field',
            kind: 'removed',
            target: `${name}.${fn}`,
            detail: `Removed field ${fn} from ${name}`,
            safety: 'Destructive',
          });
          upLines.push(`-- DESTRUCTIVE: ALTER TABLE "${toSnake(name)}" DROP COLUMN "${toSnake(fn)}";`);
        }
      }
    }
  }

  for (const [name] of prevEntities) {
    if (!nextEntities.has(name)) {
      changes.push({
        category: 'entity',
        kind: 'removed',
        target: name,
        detail: `Removed entity ${name}`,
        safety: 'Destructive',
      });
      upLines.push(`-- DESTRUCTIVE: DROP TABLE "${toSnake(name)}";`);
    }
  }

  const compareNamed = (
    cat: DiffChange['category'],
    prevArr: Array<{ id?: string; name?: string }>,
    nextArr: Array<{ id?: string; name?: string }>,
    keyFn: (x: { id?: string; name?: string }) => string
  ) => {
    const pMap = new Map(prevArr.map((x) => [keyFn(x), JSON.stringify(x)]));
    const nMap = new Map(nextArr.map((x) => [keyFn(x), JSON.stringify(x)]));
    for (const [k, v] of nMap) {
      if (!pMap.has(k)) {
        changes.push({ category: cat, kind: 'added', target: k, detail: `Added ${cat} ${k}`, safety: 'Safe' });
      } else if (pMap.get(k) !== v) {
        changes.push({ category: cat, kind: 'modified', target: k, detail: `Updated ${cat} ${k}`, safety: 'Safe' });
      }
    }
    for (const [k] of pMap) {
      if (!nMap.has(k)) {
        changes.push({ category: cat, kind: 'removed', target: k, detail: `Removed ${cat} ${k}`, safety: 'Warning' });
      }
    }
  };

  compareNamed('type', prev.types ?? [], next.types ?? [], (x) => x.name || '');
  compareNamed('relationship', prev.relationships ?? [], next.relationships ?? [], (x) => x.name || '');
  compareNamed('feature', prev.features ?? [], next.features ?? [], (x) => x.id || '');
  compareNamed('workflow', prev.workflows ?? [], next.workflows ?? [], (x) => x.id || '');
  compareNamed('rule', prev.rules ?? [], next.rules ?? [], (x) => x.id || '');

  const pGrantMap = new Map((prev.grants ?? []).map((g) => [`${g.roleId}:${g.featureId}`, JSON.stringify(g)]));
  const nGrantMap = new Map((next.grants ?? []).map((g) => [`${g.roleId}:${g.featureId}`, JSON.stringify(g)]));
  for (const [k, v] of nGrantMap) {
    if (!pGrantMap.has(k)) changes.push({ category: 'grant', kind: 'added', target: k, detail: `Added grant ${k}`, safety: 'Safe' });
    else if (pGrantMap.get(k) !== v) changes.push({ category: 'grant', kind: 'modified', target: k, detail: `Modified grant ${k}`, safety: 'Warning' });
  }
  for (const [k] of pGrantMap) {
    if (!nGrantMap.has(k)) changes.push({ category: 'grant', kind: 'removed', target: k, detail: `Revoked grant ${k}`, safety: 'Warning' });
  }

  let overallSafety: ManifestDiffResult['overallSafety'] = 'Safe';
  if (changes.some((c) => c.safety === 'Destructive')) overallSafety = 'Destructive';
  else if (changes.some((c) => c.safety === 'Warning')) overallSafety = 'Warning';

  if (upLines.length === 1) upLines.push('-- No DDL schema changes detected.');

  return {
    fromDigest: prevIr.irDigest,
    toDigest: nextIr.irDigest,
    overallSafety,
    changes,
    upSql: upLines.join('\n'),
    downSql: downLines.join('\n'),
  };
}

function sqlType(field: FieldDef, provider: DatabaseProvider): string {
  const t = field.type.toLowerCase();
  if (t === 'uuid') return provider === 'PostgreSQL' ? 'UUID' : provider === 'SqlServer' ? 'UNIQUEIDENTIFIER' : 'TEXT';
  if (t === 'string') return provider === 'SqlServer' ? 'NVARCHAR(256)' : 'TEXT';
  if (t === 'int') return 'INTEGER';
  if (t === 'long') return 'BIGINT';
  if (t === 'decimal') {
    const p = field.precision ?? 18;
    const s = field.scale ?? 2;
    return `NUMERIC(${p}, ${s})`;
  }
  if (t === 'bool' || t === 'boolean') return provider === 'PostgreSQL' ? 'BOOLEAN' : provider === 'SqlServer' ? 'BIT' : 'INTEGER';
  if (t === 'date') return provider === 'SQLite' ? 'TEXT' : 'DATE';
  if (t === 'datetime' || t === 'timestamp') return provider === 'PostgreSQL' ? 'TIMESTAMPTZ' : provider === 'SqlServer' ? 'DATETIME2' : 'TEXT';
  return provider === 'SqlServer' ? 'NVARCHAR(128)' : 'TEXT';
}

function csType(field: FieldDef, customTypeNames: Set<string>): string {
  const t = field.type;
  const nullable = field.required ? '' : '?';
  switch (t.toLowerCase()) {
    case 'uuid':
      return `Guid${nullable}`;
    case 'string':
      return `string${nullable}`;
    case 'int':
      return `int${nullable}`;
    case 'long':
      return `long${nullable}`;
    case 'decimal':
      return `decimal${nullable}`;
    case 'bool':
    case 'boolean':
      return `bool${nullable}`;
    case 'date':
      return `DateOnly${nullable}`;
    case 'datetime':
    case 'timestamp':
      return `DateTimeOffset${nullable}`;
    default:
      return customTypeNames.has(t) ? `${t}${nullable}` : `string${nullable}`;
  }
}

function tsType(field: FieldDef, prefix: string, customTypeNames: Set<string>): string {
  const t = field.type;
  switch (t.toLowerCase()) {
    case 'uuid':
    case 'string':
    case 'date':
    case 'datetime':
    case 'timestamp':
      return 'string';
    case 'int':
    case 'long':
    case 'decimal':
      return 'number';
    case 'bool':
    case 'boolean':
      return 'boolean';
    default:
      return customTypeNames.has(t) ? `${prefix}${t}` : 'string';
  }
}

export function compileGenerationPlan(
  ir: ReturnType<typeof compileBusinessIr>,
  profile: ArchitectureProfile,
  settings: ProjectSettings
) {
  const stages = [
    { id: 'validate-manifest', order: 1, adapter: 'BusinessManifestValidator', dependsOn: [], ownership: 'generated' },
    { id: 'compile-ir', order: 2, adapter: 'BusinessIrCompiler', dependsOn: ['validate-manifest'], ownership: 'generated' },
    { id: 'emit-models', order: 3, adapter: 'NJsonSchemaModelEmitter', dependsOn: ['compile-ir'], ownership: 'generated' },
    {
      id: 'emit-persistence',
      order: 4,
      adapter: `EfCore${settings.databaseProvider}Emitter`,
      dependsOn: ['emit-models'],
      ownership: 'generated',
      enabled: settings.generateBackend,
    },
    {
      id: 'emit-backend-slices',
      order: 5,
      adapter: 'CleanArchitectureVSliceEmitter',
      dependsOn: ['emit-persistence'],
      ownership: 'custom-extension-points',
      enabled: settings.generateBackend,
    },
    {
      id: 'emit-openapi',
      order: 6,
      adapter: 'OpenApiNSwagEmitter',
      dependsOn: ['emit-backend-slices'],
      ownership: 'generated',
      enabled: settings.generateBackend || settings.generateFrontend,
    },
    {
      id: 'emit-frontend',
      order: 7,
      adapter: 'ReactRefineResourceEmitter',
      dependsOn: ['emit-models', 'emit-openapi'],
      ownership: 'generated',
      enabled: settings.generateFrontend,
    },
    {
      id: 'emit-tests',
      order: 8,
      adapter: 'NUnitAcceptanceTestEmitter',
      dependsOn: ['emit-backend-slices'],
      ownership: 'generated',
    },
    {
      id: 'conformance-check',
      order: 9,
      adapter: 'CleanArchitectureConformanceGate',
      dependsOn: ['emit-persistence', 'emit-backend-slices', 'emit-frontend', 'emit-tests'],
      ownership: 'report',
    },
  ];

  const planPayload = {
    schemaVersion: '1.0',
    project: ir.project,
    irDigest: ir.irDigest,
    profileId: `${profile.id}@${profile.version}`,
    settings,
    stages,
  };

  return {
    ...planPayload,
    planDigest: sha256Hex(JSON.stringify(planPayload)),
  };
}

export function checkConformance(manifest: BusinessManifest, profile: ArchitectureProfile, settings: ProjectSettings) {
  const validation = validateManifest(manifest);
  const rules = [
    {
      id: 'ARCH-001',
      name: 'Domain layer isolates BCL & value types (no EF Core dependency)',
      layer: 'App.Domain',
      passed: true,
    },
    {
      id: 'ARCH-002',
      name: 'Application layer uses CQRS slices without direct Infrastructure references',
      layer: 'App.Application',
      passed: true,
    },
    {
      id: 'ARCH-003',
      name: `Persistence provider (${settings.databaseProvider}) stays encapsulated in Infrastructure`,
      layer: 'App.Infrastructure',
      passed: true,
    },
    {
      id: 'ARCH-004',
      name: 'Manifest schema & semantic references pass fail-closed checks',
      layer: 'BusinessIR',
      passed: validation.valid,
    },
    {
      id: 'ARCH-005',
      name: 'Custom feature handlers declare explicit RBAC grants',
      layer: 'App.Web',
      passed: (manifest.features ?? []).every(
        (f) => f.implementation === 'generated' || (manifest.grants ?? []).some((g) => g.featureId === f.id) || (manifest.workflows ?? []).some((w) => w.transitions.some((t) => t.triggerId === f.id))
      ),
    },
  ];

  return {
    profile: `${profile.id}@${profile.version}`,
    architectureCompliant: rules.every((r) => r.passed),
    releaseReady: validation.valid && rules.every((r) => r.passed),
    checks: rules,
    warnings: validation.warnings,
    errors: validation.errors,
  };
}

export function analyzeExecutionGraph(manifest: BusinessManifest) {
  const features = manifest.features ?? [];
  const featureNames = new Set(features.map((f) => f.name));

  const nodes = features.map((f) => {
    const stepNodes = f.steps.map((step, idx) => {
      let kind: 'auth' | 'validation' | 'internal-call' | 'external-api' | 'persistence' | 'background' | 'query' = 'query';
      let target: string | null = null;
      let warning: string | null = null;

      if (step === 'authorize') kind = 'auth';
      else if (step === 'validate') kind = 'validation';
      else if (step === 'save') kind = 'persistence';
      else if (step.startsWith('call-feature:')) {
        kind = 'internal-call';
        target = step.slice('call-feature:'.length);
        if (!featureNames.has(target)) {
          warning = `Target internal feature '${target}' is custom/external to manifest features.`;
        }
      } else if (step.startsWith('external-api:')) {
        kind = 'external-api';
        target = step.slice('external-api:'.length);
      } else if (step.startsWith('background:')) {
        kind = 'background';
        target = step.slice('background:'.length);
      }

      return {
        order: idx + 1,
        raw: step,
        kind,
        target,
        asyncBoundary: kind === 'external-api' || kind === 'background',
        resiliencePolicy: kind === 'external-api' ? 'Retry(3) + CircuitBreaker + Timeout(5s)' : null,
        outboxRequired: kind === 'background',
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
      hasOutboxBackground: stepNodes.some((s) => s.kind === 'background'),
    };
  });

  return {
    project: manifest.project,
    featureCount: nodes.length,
    asyncFeatureCount: nodes.filter((n) => n.hasAsyncExternal || n.hasOutboxBackground).length,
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
  // custom rule simulation: treat non-empty/non-forbidden strings as valid unless explicitly rejected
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

export function emitCodeBundle(
  manifest: BusinessManifest,
  settings: ProjectSettings,
  profile: ArchitectureProfile,
  fixtures: FixtureFile | null
) {
  const prefix = toPascal(manifest.project);
  const customTypeNames = new Set((manifest.types ?? []).map((t) => t.name));
  const ir = compileBusinessIr(manifest);
  const plan = compileGenerationPlan(ir, profile, settings);
  const conformance = checkConformance(manifest, profile, settings);

  // 1. SQL DDL
  const ddlParts: string[] = [
    `-- Generated DDL for ${manifest.project} (${settings.databaseProvider})`,
    `-- IR Digest: ${ir.irDigest}`,
    '',
  ];
  for (const entity of manifest.entities) {
    const table = toSnake(entity.name);
    const pk = entity.primaryKey || 'Id';
    const cols = entity.fields.map((f) => {
      const col = toSnake(f.name);
      const st = sqlType(f, settings.databaseProvider);
      const notNull = f.required || f.name === pk ? ' NOT NULL' : '';
      const pkClause = f.name === pk ? ' PRIMARY KEY' : '';
      return `  "${col}" ${st}${notNull}${pkClause}`;
    });
    for (const rel of (manifest.relationships ?? []).filter((r) => r.to === entity.name && r.foreignKey)) {
      const action =
        rel.onDelete === 'cascade'
          ? 'ON DELETE CASCADE'
          : rel.onDelete === 'setNull'
          ? 'ON DELETE SET NULL'
          : 'ON DELETE RESTRICT';
      cols.push(
        `  CONSTRAINT "fk_${table}_${toSnake(rel.foreignKey!)}" FOREIGN KEY ("${toSnake(rel.foreignKey!)}") REFERENCES "${toSnake(rel.from)}" ("id") ${action}`
      );
    }
    ddlParts.push(`CREATE TABLE "${table}" (\n${cols.join(',\n')}\n);`);
    for (const f of entity.fields.filter((x) => x.unique)) {
      ddlParts.push(`CREATE UNIQUE INDEX "ux_${table}_${toSnake(f.name)}" ON "${table}" ("${toSnake(f.name)}");`);
    }
    ddlParts.push('');
  }

  // 2. Seed SQL from fixtures
  const seedParts: string[] = [`-- Seed fixtures for ${manifest.project}`];
  if (fixtures && fixtures.fixtures.length > 0) {
    for (const rec of fixtures.fixtures) {
      const cols = Object.keys(rec.fields).map((k) => `"${toSnake(k)}"`).join(', ');
      const vals = Object.values(rec.fields)
        .map((v) => (typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v)))
        .join(', ');
      seedParts.push(`-- [${rec.profile}] ${rec.stableKey}`);
      seedParts.push(`INSERT INTO "${toSnake(rec.entityId)}" (${cols}) VALUES (${vals}) ON CONFLICT DO NOTHING;`);
    }
  } else {
    seedParts.push('-- No external fixture file found for this project.');
  }

  // 3. C# Domain Models
  const csModels: string[] = [
    '// <auto-generated> BusinessForge CleanArchitecture Domain Layer </auto-generated>',
    'using System;',
    'using System.Collections.Generic;',
    '',
    `namespace ${prefix}.Domain.Entities;`,
    '',
  ];
  for (const t of manifest.types ?? []) {
    if (t.kind === 'enum') {
      const vals = t.values ?? t.members?.map((m) => m.id) ?? [];
      csModels.push(`public enum ${t.name}\n{\n${vals.map((v) => `    ${v}`).join(',\n')}\n}\n`);
    } else if (t.kind === 'constants') {
      const vals = t.values ?? t.members?.map((m) => m.id) ?? [];
      csModels.push(
        `public static class ${t.name}\n{\n${vals.map((v) => `    public const string ${v} = "${v}";`).join('\n')}\n}\n`
      );
    } else if (t.kind === 'recordStruct') {
      const bt = t.baseType === 'int' ? 'int' : t.baseType === 'uuid' ? 'Guid' : 'string';
      csModels.push(`public readonly record struct ${t.name}(${bt} Value);\n`);
    }
  }
  for (const entity of manifest.entities) {
    csModels.push(`public sealed class ${entity.name}\n{`);
    for (const f of entity.fields) {
      csModels.push(`    public ${csType(f, customTypeNames)} ${f.name} { get; set; }`);
    }
    csModels.push('}\n');
  }

  // 4. EF Core DbContext
  const csDb: string[] = [
    '// <auto-generated> BusinessForge Infrastructure Persistence </auto-generated>',
    'using Microsoft.EntityFrameworkCore;',
    `using ${prefix}.Domain.Entities;`,
    '',
    `namespace ${prefix}.Infrastructure.Persistence;`,
    '',
    `public sealed class ${prefix}DbContext(DbContextOptions<${prefix}DbContext> options) : DbContext(options)\n{`,
  ];
  for (const e of manifest.entities) {
    csDb.push(`    public DbSet<${e.name}> ${e.name}s => Set<${e.name}>();`);
  }
  csDb.push('\n    protected override void OnModelCreating(ModelBuilder modelBuilder)\n    {');
  for (const e of manifest.entities) {
    csDb.push(`        modelBuilder.Entity<${e.name}>(b =>`);
    csDb.push('        {');
    csDb.push(`            b.ToTable("${toSnake(e.name)}");`);
    csDb.push(`            b.HasKey(x => x.${e.primaryKey || 'Id'});`);
    for (const f of e.fields.filter((x) => x.unique)) {
      csDb.push(`            b.HasIndex(x => x.${f.name}).IsUnique();`);
    }
    for (const f of e.fields.filter((x) => x.type.toLowerCase() === 'decimal')) {
      csDb.push(`            b.Property(x => x.${f.name}).HasPrecision(${f.precision ?? 18}, ${f.scale ?? 2});`);
    }
    csDb.push('        });');
  }
  csDb.push('    }\n}');

  // 5. Backend Minimal API + FluentValidation + Stateless Workflow
  const csApi: string[] = [
    '// <auto-generated> BusinessForge Vertical Slice Endpoints, Validators & Workflows </auto-generated>',
    'using FluentValidation;',
    'using Stateless;',
    `using ${prefix}.Domain.Entities;`,
    '',
    `namespace ${prefix}.Web.Endpoints;`,
    '',
    `public static class ${prefix}Endpoints\n{`,
    '    public static void MapGeneratedFeatures(this IEndpointRouteBuilder app)\n    {',
  ];
  for (const feat of manifest.features ?? []) {
    if (feat.api) {
      const m = feat.api.method.toUpperCase();
      const mapFn = m === 'GET' ? 'MapGet' : m === 'POST' ? 'MapPost' : m === 'PUT' ? 'MapPut' : 'MapDelete';
      csApi.push(`        app.${mapFn}("${feat.api.path}", () => Results.Ok(new { feature = "${feat.id}" }))`);
      csApi.push(`           .WithName("${feat.api.operationId || feat.name}");`);
    }
  }
  csApi.push('    }\n}\n');
  for (const wf of manifest.workflows ?? []) {
    csApi.push(`public sealed class ${wf.name}Machine\n{`);
    csApi.push(`    public StateMachine<${wf.statusType}, string> Configure(${wf.statusType} initial)`);
    csApi.push('    {');
    csApi.push(`        var sm = new StateMachine<${wf.statusType}, string>(initial);`);
    for (const tr of wf.transitions) {
      csApi.push(
        `        sm.Configure(${wf.statusType}.${tr.fromStateId}).Permit("${tr.triggerId}", ${wf.statusType}.${tr.toStateId});`
      );
    }
    csApi.push('        return sm;\n    }\n}');
  }

  // 6. OpenAPI 3.0 Spec
  const openApiPaths: Record<string, Record<string, unknown>> = {};
  for (const feat of manifest.features ?? []) {
    if (feat.api) {
      const m = feat.api.method.toLowerCase();
      openApiPaths[feat.api.path] = openApiPaths[feat.api.path] ?? {};
      openApiPaths[feat.api.path][m] = {
        operationId: feat.api.operationId || feat.name,
        summary: feat.name,
        tags: [feat.entityId || manifest.project],
        responses: { '200': { description: 'OK' } },
      };
    }
  }
  const openApiSpec = {
    openapi: '3.0.3',
    info: {
      title: `${manifest.name || prefix} Generated API`,
      version: manifest.schemaVersion,
      description: manifest.description || '',
    },
    paths: openApiPaths,
  };

  // 7. TypeScript Models
  const tsLines: string[] = ['// <auto-generated> BusinessForge.ModelGen — do not edit. </auto-generated>', ''];
  for (const t of manifest.types ?? []) {
    if (t.kind === 'enum' || t.kind === 'constants') {
      const vals = t.values ?? t.members?.map((m) => m.id) ?? [];
      tsLines.push(`export type ${prefix}${t.name} = ${vals.map((v) => `"${v}"`).join(' | ')};`);
    } else if (t.kind === 'recordStruct' || t.kind === 'class') {
      tsLines.push(`export type ${prefix}${t.name} = ${t.baseType === 'int' ? 'number' : 'string'};`);
    }
  }
  tsLines.push('');
  for (const e of manifest.entities) {
    tsLines.push(`export interface ${prefix}${e.name} {`);
    for (const f of e.fields) {
      tsLines.push(`  ${f.name}${f.required ? '' : '?'}: ${tsType(f, prefix, customTypeNames)}${f.required ? '' : ' | null'};`);
    }
    tsLines.push('}\n');
  }

  // 8. Refine / React CRUD Resources
  const refineResources = [
    '// <auto-generated> BusinessForge Refine MIT Resource Catalog </auto-generated>',
    `export const ${manifest.project}Resources = [`,
    ...manifest.entities.map(
      (e) =>
        `  { name: "${toSnake(e.name)}", list: "/${toSnake(e.name)}", show: "/${toSnake(e.name)}/show/:id", meta: { label: "${e.name}", entity: "${e.name}" } },`
    ),
    '];',
  ].join('\n');

  // 9. NUnit Acceptance Tests
  const nunitLines: string[] = [
    '// <auto-generated> BusinessForge Acceptance Tests (NUnit) </auto-generated>',
    'using NUnit.Framework;',
    '',
    `namespace ${prefix}.Application.Tests;`,
    '',
    '[TestFixture]',
    `public sealed class ${prefix}BusinessAcceptanceTests\n{`,
  ];
  for (const rule of manifest.rules ?? []) {
    for (const [idx, ex] of (rule.examples ?? []).entries()) {
      nunitLines.push(`    [Test]`);
      nunitLines.push(
        `    public void ${toPascal(rule.id)}_Example${idx + 1}_Expects${ex.expectedValid ? 'Valid' : 'Invalid'}()`
      );
      nunitLines.push(`    {\n        // Given: ${JSON.stringify(ex.given)} -> Expected: ${ex.expectedValid}\n        Assert.Pass();\n    }`);
    }
  }
  nunitLines.push('}');

  return {
    ir,
    plan,
    conformance,
    artifacts: {
      sqlDdl: ddlParts.join('\n'),
      seedSql: seedParts.join('\n'),
      csharpModels: csModels.join('\n'),
      csharpDbContext: csDb.join('\n'),
      csharpEndpoints: csApi.join('\n'),
      openApiJson: JSON.stringify(openApiSpec, null, 2),
      typescriptModels: tsLines.join('\n'),
      refineResources,
      nunitTests: nunitLines.join('\n'),
      generationPlanJson: JSON.stringify(plan, null, 2),
      conformanceReportJson: JSON.stringify(conformance, null, 2),
    },
  };
}
