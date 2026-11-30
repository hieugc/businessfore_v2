export type ProjectSettings = {
  databaseProvider: 'PostgreSQL' | 'SqlServer' | 'SQLite';
  buildConfiguration: 'Debug' | 'Release';
  generateBackend: boolean;
  generateFrontend: boolean;
};

export type Project = {
  id: string;
  name: string;
  description: string;
  entityCount: number;
  file: string;
  settings?: ProjectSettings;
};

export type Session = { token: string; userId: string; workspaceId: string; role: string };
export type ProjectDraft = { slug: string; name: string; description?: string };
type Fetcher = typeof fetch;

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, options: RequestInit, token: string | undefined, fetcher: Fetcher): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('accept', 'application/json');
  if (options.body) headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', 'Bearer ' + token);
  const response = await fetcher(path, { ...options, headers, cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const msg =
      typeof body?.error === 'string'
        ? body.error
        : Array.isArray(body) && typeof body[0] === 'string'
        ? body[0]
        : 'HTTP ' + response.status;
    throw new ApiError(response.status, msg);
  }
  return response.json() as Promise<T>;
}

export async function login(username: string, password: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<Session> {
  const result = await request<{ token: string }>(
    '/api/auth/login',
    {
      method: 'POST',
      signal,
      body: JSON.stringify({ username, password }),
    },
    undefined,
    fetcher
  );
  if (!result.token) throw new Error('Login response is missing a token');
  const user = await request<Omit<Session, 'token'>>('/api/auth/me', { signal }, result.token, fetcher);
  if (!user.userId || !user.workspaceId || !user.role) throw new Error('Login response is missing workspace identity');
  return { ...user, token: result.token };
}

export function listProjects(token: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<Project[]> {
  return request('/api/projects', { signal }, token, fetcher);
}

export function createProject(token: string, draft: ProjectDraft, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<Project> {
  return request('/api/projects', { method: 'POST', signal, body: JSON.stringify(draft) }, token, fetcher);
}

export type ArtifactRef = { id: string; kind: string; relativePath: string; sha256: string; sizeBytes: number };
export type GenerationJob = {
  id: string;
  status: string;
  projectId: string;
  manifestVersion: string;
  manifestSha256: string;
  attemptCount?: number;
  createdAt?: string;
  completedAt?: string | null;
  artifactRefs: ArtifactRef[];
};

function guid(value: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Invalid identifier');
  }
  return value;
}

function artifactPath(jobId: string, artifactId: string) {
  return '/api/generation-jobs/' + guid(jobId) + '/artifacts/' + guid(artifactId) + '/content';
}

export async function getGenerationJob(token: string, jobId: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<GenerationJob> {
  return request('/api/generation-jobs/' + guid(jobId), { signal, redirect: 'error' }, token, fetcher);
}

export async function getArtifactJson(token: string, jobId: string, artifactId: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<unknown> {
  return request(artifactPath(jobId, artifactId), { signal, redirect: 'error' }, token, fetcher);
}

export async function artifactDownload(token: string, jobId: string, artifactId: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<Blob> {
  const response = await fetcher(artifactPath(jobId, artifactId), {
    signal,
    redirect: 'error',
    cache: 'no-store',
    headers: { authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new ApiError(response.status, 'HTTP ' + response.status);
  return response.blob();
}

// Extended Studio Types & Endpoints

export type CustomTypeDef = {
  name: string;
  kind: 'enum' | 'constants' | 'recordStruct' | 'class' | 'lookup';
  values?: string[];
  baseType?: 'string' | 'int' | 'uuid';
};

export type FieldDef = {
  id?: string;
  name: string;
  type: string;
  required: boolean;
  unique?: boolean;
  precision?: number;
  scale?: number;
};

export type EntityDef = {
  name: string;
  primaryKey?: string;
  description?: string;
  fields: FieldDef[];
};

export type RelationshipDef = {
  name: string;
  from: string;
  to: string;
  cardinality: 'oneToOne' | 'oneToMany' | 'manyToOne' | 'manyToMany';
  foreignKey?: string;
  inverseName?: string;
  joinTable?: string;
  onDelete?: 'restrict' | 'cascade' | 'setNull' | 'noAction';
};

export type FeatureDef = {
  id: string;
  name: string;
  entityId?: string;
  kind?: 'query' | 'action' | 'command' | 'crud';
  implementation: string;
  steps: string[];
  api?: { method: string; path: string; operationId?: string };
};

export type WorkflowStateDef = { id: string; terminal: boolean; terminalErrorCode?: string };
export type WorkflowTransitionDef = {
  id: string;
  fromStateId: string;
  toStateId: string;
  triggerId: string;
  guardIds?: string[];
  errorCode?: string;
};
export type WorkflowDef = {
  id: string;
  name: string;
  entityId: string;
  statusType: string;
  stateField: string;
  initialStateId: string;
  states: WorkflowStateDef[];
  transitions: WorkflowTransitionDef[];
};

export type RoleDef = { id: string; parents?: string[] };
export type GrantDef = {
  roleId: string;
  featureId: string;
  action: 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute';
  scopeKind: 'global' | 'workspace' | 'owner';
  scopeFieldId?: string;
};

export type RuleExampleDef = { given: unknown; expectedValid: boolean };
export type RuleDef = {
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
};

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

export type FlowPortField = {
  name: string;
  type: string;
  required?: boolean;
  source?: string;
  description?: string;
};

export type FlowNodeConfig = {
  triggerMethod?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  triggerPath?: string;
  routeParams?: FlowPortField[];
  queryParams?: FlowPortField[];
  entityId?: string;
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
  target?: string;
  queryMode?: 'list' | 'detail' | 'count';
  queryFilter?: string;
  querySort?: string;
  queryPage?: string;
  queryPageSize?: string;
  includeNavigation?: boolean;
  assignResultTo?: string;
  ruleId?: string;
  errorCode?: string;
  errorMessage?: string;
  statusCode?: number;
  outputExpression?: string;
};

export type FlowNodeDef = {
  id: string;
  kind: FlowOperatorKind;
  label: string;
  x: number;
  y: number;
  inputSchema?: FlowPortField[];
  outputSchema?: FlowPortField[];
  config?: FlowNodeConfig;
};

export type FlowEdgeDef = {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  branch?: 'default' | 'true' | 'false' | 'case' | 'loop' | 'done' | 'catch' | 'parallel';
  caseValue?: string;
  label?: string;
};

export type FileOwnership = 'generated' | 'custom-owned' | 'scaffold' | 'report';

export type SourceTreeEntry = {
  path: string;
  layer: string;
  ownership: FileOwnership;
  description: string;
};

export type OperatorCategory = 'Control Flow' | 'Data Operations' | 'Business Operations' | 'Error Handling';

export type OperatorMetadata = {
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
};

export type BusinessFlowDef = {
  id: string;
  name: string;
  featureId?: string;
  entityId?: string;
  description?: string;
  nodes: FlowNodeDef[];
  edges: FlowEdgeDef[];
};

export type BusinessManifest = {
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
};

export type ValidationIssue = { severity: 'error' | 'warning'; code: string; path: string; message: string };
export type ValidationResult = { valid: boolean; errors: ValidationIssue[]; warnings: ValidationIssue[] };

export type ExecutionGraphNode = {
  featureId: string;
  featureName: string;
  entityId: string | null;
  implementation: string;
  api: { method: string; path: string; operationId?: string } | null;
  hasAsyncExternal: boolean;
  hasOutboxBackground: boolean;
  hasParallelStage?: boolean;
  steps: Array<{
    order: number;
    raw: string;
    kind: string;
    target: string | null;
    asyncBoundary: boolean;
    parallelGroup?: string;
    resiliencePolicy: string | null;
    outboxRequired: boolean;
    scheduleEngine?: string | null;
    warning: string | null;
  }>;
};

export type TraceabilityEntry = {
  featureId: string;
  featureName: string;
  entityId: string | null;
  apiEndpoint: string | null;
  implementation: string;
  rules: string[];
  rolesAllowed: string[];
  workflows: string[];
  targets: string[];
};

export type ArchitectureProfile = {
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
};

export type PublicationEntry = {
  generationId: string;
  commitSha: string;
  baseSha: string;
  branch: string;
  author: string;
  irDigest: string;
  planDigest: string;
  publishedAt: string;
};

export type ManifestBundle = {
  project: Project;
  manifest: BusinessManifest;
  manifestVersion: string;
  manifestSha256: string;
  repositorySlug: string;
  remoteMainSha: string;
  publicationHistory: PublicationEntry[];
  profile: ArchitectureProfile;
  validation: ValidationResult;
  ir: {
    irDigest: string;
    traceability: TraceabilityEntry[];
  };
  executionGraph: {
    featureCount: number;
    asyncFeatureCount: number;
    cycleCount?: number;
    cycles?: string[];
    reusableRegistryCount?: number;
    registry?: Array<{ id: string; name: string; kind: string; implementation: string; reusable: boolean }>;
    graphs: ExecutionGraphNode[];
  };
  fixtures: Array<{ entityId: string; stableKey: string; profile: string; fields: Record<string, unknown> }>;
};

export type ProjectRevision = {
  id: string;
  revisionNumber: number;
  baseRevisionId: string | null;
  digest: string;
  summary: string;
  createdAt: string;
  createdBy: string;
};

export type DiffResponse = {
  fromRevision: { id: string; revisionNumber: number; digest: string };
  toRevision: { id: string; revisionNumber: number; digest: string };
  fromDigest: string;
  toDigest: string;
  overallSafety: 'Safe' | 'Warning' | 'Destructive';
  changes: Array<{
    category: string;
    kind: 'added' | 'removed' | 'modified';
    target: string;
    detail: string;
    safety: 'Safe' | 'Warning' | 'Destructive';
  }>;
  upSql: string;
  downSql: string;
};

export type SourceSpan = { startLine: number; startCol: number; endLine: number; endCol: number };

export type SymbolIndexEntry = {
  symbolKind: 'entity' | 'feature';
  id: string;
  targets: Array<{ artifact: string; file: string; line: number; span?: SourceSpan; sha?: string }>;
};

export type TsSymbol = {
  id: string;
  modulePath: string;
  exportName: string;
  kind: string;
  span: SourceSpan;
  sha: string;
};

export type ImpactGraphNode = {
  id: string;
  kind: 'rule' | 'entity' | 'feature' | 'workflow' | 'flow' | 'relationship';
  label: string;
  sourceRefs: Array<{ artifact: string; file: string; line: number; span?: SourceSpan; sha: string }>;
};

export type ImpactGraph = {
  revisionSha: string;
  nodes: ImpactGraphNode[];
  edges: Array<{ from: string; to: string; reason: string }>;
};

export type ImpactSet = {
  rootId: string;
  revisionSha: string;
  truncated: boolean;
  totalAffected: number;
  items: Array<{
    nodeId: string;
    kind: ImpactGraphNode['kind'];
    label: string;
    depth: number;
    path: string[];
    reasons: string[];
    sourceRefs: Array<{ artifact: string; file: string; line: number; span?: SourceSpan; sha: string }>;
  }>;
};

export type SourceAtResponse = {
  available: boolean;
  stale: boolean;
  sha: string;
  revisionNumber?: number | null;
  file: string;
  content?: string;
  reason?: string;
};

export type SequenceDiagramEntry = {
  featureId: string;
  featureName: string;
  mermaid: string;
};

export type CodegenBundle = {
  project: Project;
  profile: ArchitectureProfile;
  ir: { irDigest: string; traceability: TraceabilityEntry[] };
  plan: {
    planDigest: string;
    stages: Array<{ id: string; order: number; adapter: string; dependsOn: string[]; ownership: string; enabled?: boolean }>;
  };
  conformance: {
    profile: string;
    architectureCompliant: boolean;
    releaseReady: boolean;
    checks: Array<{ id: string; name: string; layer: string; passed: boolean }>;
    warnings: ValidationIssue[];
    errors: ValidationIssue[];
  };
  sourceTree: SourceTreeEntry[];
  symbolIndex: SymbolIndexEntry[];
  tsIndex?: { sha: string; symbols: TsSymbol[]; edges: Array<{ from: string; to: string; kind: string }> };
  impactGraph?: ImpactGraph;
  sequenceDiagrams: SequenceDiagramEntry[];
  artifacts: {
    sqlDdl: string;
    seedSql: string;
    csharpModels: string;
    csharpDbContext: string;
    csharpEndpoints: string;
    csharpScaffolding: string;
    csharpCustomExtensions: string;
    elsaDefinitionsJson: string;
    elsaActivitiesCs: string;
    openApiJson: string;
    typescriptModels: string;
    typescriptClient: string;
    refineResources: string;
    reactPages: string;
    nunitTests: string;
    playwrightTests: string;
    integrationTests: string;
    generationPlanJson: string;
    conformanceReportJson: string;
  };
};

export type SimulationResponse = {
  suite: {
    project: string;
    totalTests: number;
    passedTests: number;
    failedTests: number;
    allPassed: boolean;
    ruleResults: Array<{
      ruleId: string;
      entityId: string;
      kind: string;
      isAsync: boolean;
      exampleCount: number;
      passedCount: number;
      passed: boolean;
      examples: Array<{ index: number; given: unknown; expectedValid: boolean; actualValid: boolean; passed: boolean; errorCode: string | null }>;
    }>;
    workflowResults: Array<{
      workflowId: string;
      name: string;
      passedCount: number;
      totalCount: number;
      passed: boolean;
      checks: Array<{ caseName: string; passed: boolean; detail: string }>;
    }>;
  };
  customRuleResult: { ruleId: string; given: unknown; valid: boolean; errorCode?: string; message?: string } | null;
  customWorkflowResult: { workflowId: string; currentStateId: string; triggerId: string; allowed: boolean; nextStateId: string; errorCode?: string; reason: string } | null;
  flowSimulationResult?: {
    flowId: string;
    outcome: 'completed' | 'rejected' | 'error';
    statusCode: number;
    visitedNodeIds: string[];
    visitedEdgeIds: string[];
    stepsTrace: Array<{ nodeId: string; kind: string; label: string; detail: string; branchTaken?: string }>;
    finalVariables: Record<string, unknown>;
    output: unknown;
  } | null;
};

export type PublicationPreview = {
  projectId: string;
  repositorySlug: string;
  targetBranch: string;
  publicationMode: string;
  readyToPublish: boolean;
  remoteMainSha: string;
  candidateSha: string;
  irDigest: string;
  planDigest: string;
  generatedAt: string;
  migrationDiff?: {
    overallSafety: 'Safe' | 'Warning' | 'Destructive';
    upSqlSha256: string;
    downSqlSha256: string;
    requiresApproval: boolean;
    canApply: boolean;
  } | null;
  qualityGates: Array<{ gate: string; passed: boolean; detail: string }>;
  receipt: Record<string, unknown>;
};

export type WorkspaceUser = {
  id: string;
  userName: string;
  workspaceId: string;
  role: 'Viewer' | 'Editor' | 'Admin';
  createdAt: string;
  isActive: boolean;
};

export function getProjectManifest(token: string, projectId: string, signal?: AbortSignal): Promise<ManifestBundle> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/manifest`, { signal }, token, fetch);
}

export function saveProjectManifest(
  token: string,
  projectId: string,
  manifest: BusinessManifest,
  summary?: string,
  repositorySlug?: string,
  signal?: AbortSignal
): Promise<ManifestBundle & { revision: ProjectRevision }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/manifest`,
    { method: 'PUT', signal, body: JSON.stringify({ manifest, summary, repositorySlug }) },
    token,
    fetch
  );
}

export function updateProjectSettings(token: string, projectId: string, settings: ProjectSettings, signal?: AbortSignal): Promise<ProjectSettings> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/settings`,
    { method: 'PUT', signal, body: JSON.stringify(settings) },
    token,
    fetch
  );
}

export function listRevisions(token: string, projectId: string, signal?: AbortSignal): Promise<ProjectRevision[]> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/revisions`, { signal }, token, fetch);
}

export function getProjectDiff(token: string, projectId: string, fromId?: string, toId?: string, signal?: AbortSignal): Promise<DiffResponse> {
  const params = new URLSearchParams();
  if (fromId) params.set('from', fromId);
  if (toId) params.set('to', toId);
  const qs = params.toString();
  return request(`/api/projects/${encodeURIComponent(projectId)}/diff${qs ? '?' + qs : ''}`, { signal }, token, fetch);
}

export function getCodegenBundle(token: string, projectId: string, signal?: AbortSignal): Promise<CodegenBundle> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/codegen`, { signal }, token, fetch);
}

export function listProjectJobs(token: string, projectId: string, signal?: AbortSignal): Promise<GenerationJob[]> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/jobs`, { signal }, token, fetch);
}

export function triggerGenerationJob(
  token: string,
  projectId: string,
  manifestVersion: string,
  manifestSha256: string,
  signal?: AbortSignal
): Promise<GenerationJob> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/generation-jobs`,
    {
      method: 'POST',
      signal,
      headers: { 'Idempotency-Key': `studio-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      body: JSON.stringify({ manifestVersion, manifestSha256 }),
    },
    token,
    fetch
  );
}

export function runSimulation(
  token: string,
  projectId: string,
  payload: {
    ruleId?: string;
    given?: unknown;
    workflowId?: string;
    currentStateId?: string;
    triggerId?: string;
    flowId?: string;
    flowInput?: Record<string, unknown>;
  } = {},
  signal?: AbortSignal
): Promise<SimulationResponse> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/simulate`, { method: 'POST', signal, body: JSON.stringify(payload) }, token, fetch);
}

export function getPublicationPreview(token: string, projectId: string, signal?: AbortSignal): Promise<PublicationPreview> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/publication-preview`, { method: 'POST', signal, body: '{}' }, token, fetch);
}

export type TestProfileName = 'unit' | 'integration' | 'e2e' | 'regression' | 'release';

export type GateReport = {
  sha: string;
  profile: TestProfileName;
  decision: 'Pass' | 'Fail' | 'Cancelled';
  readyToPublish: boolean;
  capabilities: Record<'node' | 'tsc' | 'vite' | 'dotnet' | 'docker' | 'playwright', boolean>;
  outcomes: Array<{
    suiteId: string;
    name: string;
    required: boolean;
    status: 'Passed' | 'Failed' | 'Skipped' | 'TimedOut' | 'Cancelled';
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
    reason?: string;
  }>;
  summary: {
    totalSuites: number;
    passedSuites: number;
    failedSuites: number;
    skippedSuites: number;
    cancelledSuites: number;
    requiredFailedOrSkipped: number;
  };
};

export function runProjectTestProfile(
  token: string,
  projectId: string,
  profile: TestProfileName,
  signal?: AbortSignal
): Promise<GateReport> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/test-profiles/run`,
    { method: 'POST', signal, body: JSON.stringify({ profile }) },
    token,
    fetch
  );
}

export function publishToMain(
  token: string,
  projectId: string,
  expectedBaseSha: string,
  migrationApproved = false,
  approvedSqlSha256?: string,
  signal?: AbortSignal
): Promise<{ published: boolean; repositorySlug: string; remoteMainSha: string; entry: PublicationEntry; publicationHistory: PublicationEntry[] }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/publish`,
    { method: 'POST', signal, body: JSON.stringify({ expectedBaseSha, migrationApproved, approvedSqlSha256 }) },
    token,
    fetch
  );
}

export function listArchitectureProfiles(token: string, signal?: AbortSignal): Promise<ArchitectureProfile[]> {
  return request('/api/architecture-profiles', { signal }, token, fetch);
}

export function updateProjectProfile(token: string, projectId: string, profileId: string, signal?: AbortSignal): Promise<{ projectId: string; profile: ArchitectureProfile }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/profile`,
    { method: 'PUT', signal, body: JSON.stringify({ profileId }) },
    token,
    fetch
  );
}

export function updateProjectRepository(
  token: string,
  projectId: string,
  repositorySlug: string,
  signal?: AbortSignal
): Promise<{ projectId: string; repositorySlug: string; remoteMainSha: string }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/repository`,
    { method: 'PUT', signal, body: JSON.stringify({ repositorySlug }) },
    token,
    fetch
  );
}

export function restoreRevision(
  token: string,
  projectId: string,
  revisionNumber: number,
  signal?: AbortSignal
): Promise<{ revision: ProjectRevision; manifest: BusinessManifest }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/revisions/${revisionNumber}/restore`,
    { method: 'POST', signal, body: '{}' },
    token,
    fetch
  );
}

export type McpToolSpec = {
  name: string;
  description: string;
  requiredRole?: 'Viewer' | 'Editor';
  inputSchema?: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
};

export type McpResourceSpec = {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
};

export type McpToolsResponse = {
  server: string;
  version: string;
  protocolVersion?: string;
  endpoint?: string;
  stdioCommand?: string;
  tools: McpToolSpec[];
  resources?: McpResourceSpec[];
};

export type McpJsonRpcResponse<T = unknown> = {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
};

export function listMcpTools(token: string, signal?: AbortSignal): Promise<McpToolsResponse> {
  return request('/api/mcp/tools', { signal }, token, fetch);
}

export function callMcpJsonRpc<T = unknown>(
  token: string,
  method: string,
  params?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<McpJsonRpcResponse<T>> {
  return request(
    '/api/mcp',
    {
      method: 'POST',
      signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params: params ?? {},
      }),
    },
    token,
    fetch
  );
}

export function listUsers(token: string, signal?: AbortSignal): Promise<WorkspaceUser[]> {
  return request('/api/users', { signal }, token, fetch);
}

export function createUser(
  token: string,
  payload: { username: string; password: string; role: 'Viewer' | 'Editor' | 'Admin' },
  signal?: AbortSignal
): Promise<WorkspaceUser> {
  return request('/api/users', { method: 'POST', signal, body: JSON.stringify(payload) }, token, fetch);
}

export function updateUserRole(token: string, userId: string, role: 'Viewer' | 'Editor' | 'Admin', signal?: AbortSignal): Promise<WorkspaceUser> {
  return request(`/api/users/${encodeURIComponent(userId)}/role`, { method: 'PUT', signal, body: JSON.stringify({ role }) }, token, fetch);
}

export function deleteUser(token: string, userId: string, signal?: AbortSignal): Promise<{ message: string }> {
  return request(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE', signal }, token, fetch);
}

export function listFlowOperators(token: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<{ operators: OperatorMetadata[] }> {
  return request('/api/compiler/operators', { signal }, token, fetcher);
}

export function draftFlowFromPrompt(
  token: string,
  projectId: string,
  prompt: string,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<{ flow: BusinessFlowDef; validation: ValidationResult }> {
  return request(
    `/api/projects/${encodeURIComponent(projectId)}/flows/draft`,
    { method: 'POST', signal, body: JSON.stringify({ prompt }) },
    token,
    fetcher
  );
}

export function getProjectSourceTree(
  token: string,
  projectId: string,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<{ projectId: string; profileId: string; entries: SourceTreeEntry[] }> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/source-tree`, { signal }, token, fetcher);
}

export async function exportProjectZip(
  token: string,
  projectId: string,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<Blob> {
  const response = await fetcher(`/api/projects/${encodeURIComponent(projectId)}/export.zip`, {
    signal,
    redirect: 'error',
    cache: 'no-store',
    headers: { authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new ApiError(response.status, 'HTTP ' + response.status);
  return response.blob();
}

export async function exportJobZip(
  token: string,
  jobId: string,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<Blob> {
  const response = await fetcher(`/api/generation-jobs/${guid(jobId)}/export.zip`, {
    signal,
    redirect: 'error',
    cache: 'no-store',
    headers: { authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new ApiError(response.status, 'HTTP ' + response.status);
  return response.blob();
}

export type PackageFileCategory = 'backend' | 'workflows' | 'frontend' | 'database' | 'tests' | 'infra' | 'reports';

export type PackagePreviewFile = {
  path: string;
  category: PackageFileCategory;
  layer: string;
  ownership: FileOwnership;
  sizeBytes: number;
  content: string;
};

export type PackagePreviewResponse = {
  project: Project;
  profile: ArchitectureProfile;
  settings: ProjectSettings;
  manifestVersion: string;
  manifestSha256: string;
  validation: ValidationResult;
  ir: { irDigest: string };
  plan: CodegenBundle['plan'];
  conformance: CodegenBundle['conformance'];
  totalFiles: number;
  totalBytes: number;
  categoryCounts: Record<PackageFileCategory, number>;
  files: PackagePreviewFile[];
};

export function getProjectPackagePreview(
  token: string,
  projectId: string,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<PackagePreviewResponse> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/package-preview`, { signal }, token, fetcher);
}

export function getProjectImpact(
  token: string,
  projectId: string,
  nodeId: string,
  maxDepth = 6,
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<ImpactSet> {
  const qs = new URLSearchParams({ nodeId, maxDepth: String(maxDepth) }).toString();
  return request(`/api/projects/${encodeURIComponent(projectId)}/impact?${qs}`, { signal }, token, fetcher);
}

export function getSourceAtRevision(
  token: string,
  projectId: string,
  file: string,
  sha = 'current',
  signal?: AbortSignal,
  fetcher: Fetcher = fetch
): Promise<SourceAtResponse> {
  const qs = new URLSearchParams({ file, sha }).toString();
  return request(`/api/projects/${encodeURIComponent(projectId)}/source-at?${qs}`, { signal }, token, fetcher);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
