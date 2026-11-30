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

export type FlowOperatorKind =
  | 'start'
  | 'variable'
  | 'transform'
  | 'condition'
  | 'switch'
  | 'forEach'
  | 'while'
  | 'parallel'
  | 'merge'
  | 'delay'
  | 'subflow'
  | 'validation'
  | 'execution'
  | 'stateTransition'
  | 'notification'
  | 'tryCatch'
  | 'end';

export interface FlowPortField {
  name: string;
  type: string;
  required?: boolean;
  description?: string;
  source?: string;
}

export interface FlowNodeConfig {
  triggerMethod?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  triggerPath?: string;
  entityId?: string;
  routeParams?: FlowPortField[];
  queryParams?: FlowPortField[];
  varName?: string;
  varType?: string;
  expression?: string;
  leftOperand?: string;
  operator?: '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'isEmpty';
  rightOperand?: string;
  switchCases?: string[];
  collectionExpression?: string;
  itemVarName?: string;
  loopCondition?: string;
  maxIterations?: number;
  delayMs?: number;
  subflowId?: string;
  workflowId?: string;
  triggerId?: string;
  notificationChannel?: 'email' | 'webhook' | 'in-app';
  recipientExpression?: string;
  retryCount?: number;
  transformMapping?: Record<string, string>;
  executionKind?: 'save' | 'query' | 'call-feature' | 'external-api' | 'background' | 'compute';
  queryMode?: 'list' | 'detail' | 'count';
  queryFilter?: string;
  querySort?: string;
  queryPage?: string;
  queryPageSize?: string;
  includeNavigation?: boolean;
  target?: string;
  assignResultTo?: string;
  ruleId?: string;
  errorCode?: string;
  errorMessage?: string;
  statusCode?: number;
  outputExpression?: string;
}

export interface FlowNodeDef {
  id: string;
  kind: FlowOperatorKind;
  label: string;
  x: number;
  y: number;
  config?: FlowNodeConfig;
  inputSchema?: FlowPortField[];
  outputSchema?: FlowPortField[];
}

export interface FlowEdgeDef {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  branch?: 'default' | 'true' | 'false' | 'case' | 'loop' | 'done' | 'catch' | 'parallel';
  caseValue?: string;
  label?: string;
}

export interface BusinessFlowDef {
  id: string;
  name: string;
  featureId?: string;
  entityId?: string;
  description?: string;
  nodes: FlowNodeDef[];
  edges: FlowEdgeDef[];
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
  flows?: BusinessFlowDef[];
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

export type FileOwnership = 'generated' | 'custom-owned' | 'scaffold' | 'report';

export interface SourceTreeEntry {
  path: string;
  layer: string;
  ownership: FileOwnership;
  description: string;
}

export type OperatorCategory = 'Control Flow' | 'Data Operations' | 'Business Operations' | 'Error Handling';

export interface OperatorMetadata {
  kind: FlowOperatorKind;
  category: OperatorCategory;
  title: string;
  description: string;
  accentColor: string;
  defaultLabel: string;
  inputPorts: string[];
  outputPorts: Array<{ id: string; label: string; branch: NonNullable<FlowEdgeDef['branch']> }>;
  elsaActivityType: string;
  csharpPattern: string;
  defaultConfig: FlowNodeConfig;
  defaultInputSchema?: FlowPortField[];
  defaultOutputSchema?: FlowPortField[];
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

export interface DiffChange {
  category: 'entity' | 'field' | 'type' | 'relationship' | 'feature' | 'workflow' | 'rule' | 'grant' | 'flow';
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
  upSqlSha256: string;
  downSqlSha256: string;
}

export function sqlType(field: FieldDef, provider: DatabaseProvider): string {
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

export function csType(field: FieldDef, customTypeNames: Set<string>): string {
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

export function tsType(field: FieldDef, prefix: string, customTypeNames: Set<string>): string {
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
