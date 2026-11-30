import { toPascal, toSnake } from '../../shared/hash.ts';
import { tsType } from '../contracts.ts';
import type { BusinessManifest } from '../contracts.ts';

function extractPathParams(routePath: string): Array<{ name: string; in: 'path'; required: true; schema: { type: 'string' } }> {
  const matches = routePath.match(/\{([A-Za-z0-9_]+)\}/g) ?? [];
  return matches.map((m) => ({
    name: m.slice(1, -1),
    in: 'path' as const,
    required: true as const,
    schema: { type: 'string' as const },
  }));
}

function mapOpenApiType(bfType: string): { type: string; format?: string } {
  const t = bfType.toLowerCase();
  if (t === 'int' || t === 'long') return { type: 'integer', format: t === 'long' ? 'int64' : 'int32' };
  if (t === 'decimal') return { type: 'number', format: 'decimal' };
  if (t === 'bool' || t === 'boolean') return { type: 'boolean' };
  if (t === 'uuid') return { type: 'string', format: 'uuid' };
  if (t === 'date') return { type: 'string', format: 'date' };
  if (t === 'datetime' || t === 'timestamp') return { type: 'string', format: 'date-time' };
  return { type: 'string' };
}

export function emitFrontendArtifacts(manifest: BusinessManifest) {
  const prefix = toPascal(manifest.project);
  const customTypeNames = new Set((manifest.types ?? []).map((t) => t.name));

  // OpenAPI 3.0 Components & Paths
  const schemas: Record<string, unknown> = {
    PagedResult: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        totalCount: { type: 'integer' },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
      },
    },
  };
  for (const e of manifest.entities) {
    const props: Record<string, unknown> = {};
    const required: string[] = [];
    for (const f of e.fields) {
      props[f.name] = mapOpenApiType(f.type);
      if (f.required) required.push(f.name);
    }
    schemas[e.name] = {
      type: 'object',
      properties: props,
      ...(required.length > 0 ? { required } : {}),
    };
  }

  const openApiPaths: Record<string, Record<string, unknown>> = {};
  for (const feat of manifest.features ?? []) {
    if (feat.api) {
      const m = feat.api.method.toLowerCase();
      const pathParams = extractPathParams(feat.api.path);
      const isListGet = m === 'get' && pathParams.length === 0;
      const queryParams = isListGet
        ? [
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', default: 1 } },
            { name: 'pageSize', in: 'query', required: false, schema: { type: 'integer', default: 20 } },
            { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
          ]
        : [];
      const parameters = [...pathParams, ...queryParams];
      const entityRef = feat.entityId && schemas[feat.entityId] ? { $ref: `#/components/schemas/${feat.entityId}` } : { type: 'object' };

      openApiPaths[feat.api.path] = openApiPaths[feat.api.path] ?? {};
      openApiPaths[feat.api.path][m] = {
        operationId: feat.api.operationId || feat.name,
        summary: feat.name,
        tags: [feat.entityId || manifest.project],
        ...(parameters.length > 0 ? { parameters } : {}),
        ...(m === 'post' || m === 'put'
          ? {
              requestBody: {
                required: true,
                content: { 'application/json': { schema: entityRef } },
              },
            }
          : {}),
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: isListGet ? { $ref: '#/components/schemas/PagedResult' } : entityRef,
              },
            },
          },
          ...(pathParams.length > 0 ? { '404': { description: 'Record Not Found' } } : {}),
          ...(m === 'post' || m === 'put' ? { '409': { description: 'Concurrency Conflict' } } : {}),
        },
      };
    }
  }
  for (const flow of manifest.flows ?? []) {
    const startNode = flow.nodes.find((n) => n.kind === 'start');
    const path = startNode?.config?.triggerPath || `/api/flows/${toSnake(flow.id)}`;
    const method = (startNode?.config?.triggerMethod || 'POST').toLowerCase();
    const pathParams = extractPathParams(path);
    const declaredRouteParams = (startNode?.config?.routeParams ?? [])
      .filter((rp) => !pathParams.some((pp) => pp.name === rp.name))
      .map((rp) => ({ name: rp.name, in: 'path', required: true, schema: mapOpenApiType(rp.type) }));
    const declaredQueryParams = (startNode?.config?.queryParams ?? []).map((qp) => ({
      name: qp.name,
      in: 'query',
      required: Boolean(qp.required),
      schema: mapOpenApiType(qp.type),
      ...(qp.description ? { description: qp.description } : {}),
    }));
    const hasQueryNode = flow.nodes.some((n) => n.kind === 'execution' && n.config?.executionKind === 'query');
    const autoListParams =
      method === 'get' && hasQueryNode && declaredQueryParams.length === 0 && pathParams.length === 0
        ? [
            { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', default: 1 } },
            { name: 'pageSize', in: 'query', required: false, schema: { type: 'integer', default: 20 } },
          ]
        : [];
    const parameters = [...pathParams, ...declaredRouteParams, ...declaredQueryParams, ...autoListParams];

    openApiPaths[path] = openApiPaths[path] ?? {};
    openApiPaths[path][method] = {
      operationId: `flow_${toSnake(flow.id)}`,
      summary: `${flow.name} (Business Flow Diagram)`,
      tags: [flow.entityId || manifest.project],
      ...(parameters.length > 0 ? { parameters } : {}),
      responses: {
        '200': { description: 'Flow Completed' },
        '404': { description: 'Record Not Found' },
        '422': { description: 'Validation Guard Rejected' },
      },
    };
  }
  const openApiSpec = {
    openapi: '3.0.3',
    info: {
      title: `${manifest.name || prefix} Generated API`,
      version: manifest.schemaVersion,
      description: manifest.description || '',
    },
    paths: openApiPaths,
    components: { schemas },
  };

  // TypeScript Models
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
  tsLines.push('export interface PagedResult<T> {\n  items: T[];\n  totalCount: number;\n  page: number;\n  pageSize: number;\n}\n');

  // Refine / React CRUD Resources + Permissions + Workflow Transition Metadata (FE-01 / FE-04)
  const actionFromHttpMethod = (method?: string, pathStr?: string): 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute' => {
    const m = (method || '').toUpperCase();
    if (m === 'GET') return pathStr && pathStr.includes('{') ? 'Read' : 'List';
    if (m === 'POST') return 'Create';
    if (m === 'PUT' || m === 'PATCH') return 'Update';
    if (m === 'DELETE') return 'Delete';
    return 'Execute';
  };

  const resourceDescriptors = manifest.entities.map((e) => {
    const slugName = toSnake(e.name);
    const entityFeatures = (manifest.features ?? []).filter((f) => f.entityId === e.name);
    const permissions = entityFeatures.map((f) => ({
      featureId: f.id,
      action: actionFromHttpMethod(f.api?.method, f.api?.path),
    }));
    return {
      name: slugName,
      entityId: e.name,
      list: `/${slugName}`,
      show: `/${slugName}/show/:id`,
      create: `/${slugName}/create`,
      edit: `/${slugName}/edit/:id`,
      iconKey: slugName,
      permissions,
      meta: { label: e.name, entity: e.name, entityId: e.name },
    };
  });

  const workflowTransitionsByEntity: Record<
    string,
    Array<{ id: string; triggerId: string; fromStateId: string; toStateId: string; label: string; requiresConfirmation: boolean }>
  > = {};
  for (const wf of manifest.workflows ?? []) {
    const terminalSet = new Set(wf.states.filter((s) => s.terminal).map((s) => s.id));
    workflowTransitionsByEntity[wf.entityId] = wf.transitions.map((tr) => ({
      id: tr.id,
      triggerId: tr.triggerId,
      fromStateId: tr.fromStateId,
      toStateId: tr.toStateId,
      label: tr.triggerId,
      requiresConfirmation: terminalSet.has(tr.toStateId),
    }));
  }

  const customTypesByName = new Map((manifest.types ?? []).map((t) => [t.name, t]));
  const entityFieldsMeta: Record<
    string,
    Array<{
      id: string;
      label: string;
      kind: 'uuid' | 'string' | 'number' | 'decimal' | 'boolean' | 'date' | 'datetime' | 'enum' | 'lookup';
      required: boolean;
      readOnly: boolean;
      nullable: boolean;
      targetEntity?: string;
      choices?: string[];
      precision?: number;
      scale?: number;
    }>
  > = {};

  for (const e of manifest.entities) {
    const pk = e.primaryKey || 'Id';
    const fkMap = new Map<string, string>();
    for (const rel of manifest.relationships ?? []) {
      if (rel.foreignKey && (rel.to === e.name || rel.from === e.name)) {
        const target = rel.from === e.name ? rel.to : rel.from;
        if (target !== e.name) fkMap.set(rel.foreignKey, target);
      }
    }
    entityFieldsMeta[e.name] = e.fields.map((f) => {
      const targetEntity = fkMap.get(f.name);
      const customType = customTypesByName.get(f.type);
      const lower = f.type.toLowerCase();
      let kind: 'uuid' | 'string' | 'number' | 'decimal' | 'boolean' | 'date' | 'datetime' | 'enum' | 'lookup' = 'string';
      if (targetEntity || customType?.kind === 'lookup') kind = 'lookup';
      else if (customType?.kind === 'enum' || customType?.kind === 'constants') kind = 'enum';
      else if (lower === 'decimal') kind = 'decimal';
      else if (lower === 'int' || lower === 'long') kind = 'number';
      else if (lower === 'bool' || lower === 'boolean') kind = 'boolean';
      else if (lower === 'date') kind = 'date';
      else if (lower === 'datetime' || lower === 'timestamp') kind = 'datetime';
      else if (lower === 'uuid') kind = 'uuid';

      return {
        id: f.name,
        label: f.name,
        kind,
        required: Boolean(f.required),
        readOnly: f.name === pk,
        nullable: !f.required,
        ...(targetEntity || customType?.lookupEntityId ? { targetEntity: targetEntity || customType?.lookupEntityId } : {}),
        ...(customType ? { choices: customType.values ?? customType.members?.map((m) => m.wireValue) ?? [] } : {}),
        ...(lower === 'decimal' ? { precision: f.precision ?? 18, scale: f.scale ?? 2 } : {}),
      };
    });
  }

  const refineResources = [
    '// <auto-generated> BusinessForge Refine MIT Resource Catalog & Field Specs </auto-generated>',
    `export interface ResourcePermissionRef {`,
    `  featureId: string;`,
    `  action: 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute';`,
    `}`,
    `export interface ResourceDescriptor {`,
    `  name: string;`,
    `  entityId: string;`,
    `  list: string;`,
    `  show?: string;`,
    `  create?: string;`,
    `  edit?: string;`,
    `  iconKey?: string;`,
    `  permissions: ResourcePermissionRef[];`,
    `  meta: { label: string; entity: string; entityId: string };`,
    `}`,
    `export interface WorkflowTransitionMeta {`,
    `  id: string;`,
    `  triggerId: string;`,
    `  fromStateId: string;`,
    `  toStateId: string;`,
    `  label: string;`,
    `  requiresConfirmation: boolean;`,
    `}`,
    `export interface FieldSpec {`,
    `  id: string;`,
    `  label: string;`,
    `  kind: 'uuid' | 'string' | 'number' | 'decimal' | 'boolean' | 'date' | 'datetime' | 'enum' | 'lookup';`,
    `  required: boolean;`,
    `  readOnly: boolean;`,
    `  nullable: boolean;`,
    `  targetEntity?: string;`,
    `  choices?: string[];`,
    `  precision?: number;`,
    `  scale?: number;`,
    `}`,
    `export function buildFieldView(field: FieldSpec, mode: 'list' | 'create' | 'edit' | 'detail'): FieldSpec & { visible: boolean; step?: string } {`,
    `  const visible = mode === 'create' ? !field.readOnly : true;`,
    `  const readOnly = mode === 'detail' || (mode === 'edit' && field.readOnly);`,
    `  const step = field.kind === 'decimal' ? String(10 ** -(field.scale ?? 2)) : undefined;`,
    `  return { ...field, label: field.label, visible, readOnly, step };`,
    `}`,
    `export function encodeWritableDraft(draft: Record<string, string>, fields: FieldSpec[]): Record<string, unknown> {`,
    `  const dto: Record<string, unknown> = {};`,
    `  for (const field of fields) {`,
    `    if (field.readOnly) continue;`,
    `    const raw = draft[field.id];`,
    `    if (raw === undefined || raw.trim() === '') {`,
    `      if (field.nullable) dto[field.id] = null;`,
    `      continue;`,
    `    }`,
    `    if (field.kind === 'number' || field.kind === 'decimal') {`,
    `      const num = Number(raw);`,
    `      dto[field.id] = Number.isFinite(num) ? num : raw;`,
    `    } else if (field.kind === 'boolean') {`,
    `      dto[field.id] = raw === 'true' || raw === '1';`,
    `    } else {`,
    `      dto[field.id] = raw;`,
    `    }`,
    `  }`,
    `  return dto;`,
    `}`,
    `export const ${manifest.project}Resources: ResourceDescriptor[] = ${JSON.stringify(resourceDescriptors, null, 2)};`,
    `export const ${manifest.project}WorkflowTransitions: Record<string, WorkflowTransitionMeta[]> = ${JSON.stringify(workflowTransitionsByEntity, null, 2)};`,
    `export const ${manifest.project}EntityFields: Record<string, FieldSpec[]> = ${JSON.stringify(entityFieldsMeta, null, 2)};`,
  ].join('\n');

  const declaredSlots = manifest.entities.flatMap((e) => [
    { id: `${e.name}.list-toolbar`, resourceId: e.name, kind: 'list-toolbar', propsVersion: 1 },
    { id: `${e.name}.detail-actions`, resourceId: e.name, kind: 'detail-actions', propsVersion: 1 },
    { id: `${e.name}.form-footer`, resourceId: e.name, kind: 'form-footer', propsVersion: 1 },
  ]);

  const extensionRegistryTs = [
    '// <auto-generated> BusinessForge Custom UI Extension Registry (FE-05) </auto-generated>',
    `import React from 'react';`,
    '',
    `export type ExtensionSlotKind = 'list-toolbar' | 'detail-actions' | 'form-footer' | 'field';`,
    '',
    `export interface ExtensionSlotDef {`,
    `  id: string;`,
    `  resourceId: string;`,
    `  kind: ExtensionSlotKind;`,
    `  propsVersion: number;`,
    `}`,
    '',
    `export interface ExtensionOverrideEntry<P = Record<string, unknown>> {`,
    `  slotId: string;`,
    `  propsVersion?: number;`,
    `  component: React.ComponentType<P>;`,
    `}`,
    '',
    `export type ExtensionOverridesMap = Record<string, ExtensionOverrideEntry<Record<string, unknown>>>;`,
    '',
    `export interface ExtensionDiagnostic {`,
    `  severity: 'error' | 'warning';`,
    `  code: 'DUPLICATE_EXTENSION_SLOT' | 'MISSING_DECLARED_SLOT' | 'INCOMPATIBLE_PROPS_VERSION';`,
    `  slotId: string;`,
    `  message: string;`,
    `}`,
    '',
    `export interface ExtensionValidationResult {`,
    `  valid: boolean;`,
    `  diagnostics: ExtensionDiagnostic[];`,
    `}`,
    '',
    `export const ${manifest.project}ExtensionSlots: ExtensionSlotDef[] = ${JSON.stringify(declaredSlots, null, 2)};`,
    '',
    `export function resolveExtension<P = Record<string, unknown>>(`,
    `  slotId: string,`,
    `  overrides: Record<string, ExtensionOverrideEntry<Record<string, unknown>>> | undefined,`,
    `  fallback: React.ComponentType<P>,`,
    `  slots: ExtensionSlotDef[] = ${manifest.project}ExtensionSlots`,
    `): React.ComponentType<P> {`,
    `  const entry = overrides?.[slotId];`,
    `  if (!entry) return fallback;`,
    `  const declared = slots.find((s) => s.id === slotId);`,
    `  if (!declared) return fallback;`,
    `  if (entry.propsVersion !== undefined && entry.propsVersion !== declared.propsVersion) {`,
    `    return fallback;`,
    `  }`,
    `  return entry.component as unknown as React.ComponentType<P>;`,
    `}`,
    '',
    `export function validateExtensions(`,
    `  entries: ReadonlyArray<ExtensionOverrideEntry<Record<string, unknown>>>,`,
    `  slots: ReadonlyArray<ExtensionSlotDef> = ${manifest.project}ExtensionSlots`,
    `): ExtensionValidationResult {`,
    `  const diagnostics: ExtensionDiagnostic[] = [];`,
    `  const seen = new Set<string>();`,
    `  const slotById = new Map(slots.map((s) => [s.id, s]));`,
    `  for (const entry of entries) {`,
    `    if (seen.has(entry.slotId)) {`,
    `      diagnostics.push({`,
    `        severity: 'error',`,
    `        code: 'DUPLICATE_EXTENSION_SLOT',`,
    `        slotId: entry.slotId,`,
    `        message: \`Duplicate override registered for slot '\${entry.slotId}'.\`,`,
    `      });`,
    `      continue;`,
    `    }`,
    `    seen.add(entry.slotId);`,
    `    const declared = slotById.get(entry.slotId);`,
    `    if (!declared) {`,
    `      diagnostics.push({`,
    `        severity: 'error',`,
    `        code: 'MISSING_DECLARED_SLOT',`,
    `        slotId: entry.slotId,`,
    `        message: \`Extension references slot '\${entry.slotId}' which was removed or does not exist.\`,`,
    `      });`,
    `      continue;`,
    `    }`,
    `    if (entry.propsVersion !== undefined && entry.propsVersion !== declared.propsVersion) {`,
    `      diagnostics.push({`,
    `        severity: 'error',`,
    `        code: 'INCOMPATIBLE_PROPS_VERSION',`,
    `        slotId: entry.slotId,`,
    `        message: \`Extension slot '\${entry.slotId}' expects propsVersion \${declared.propsVersion} but override targets \${entry.propsVersion}.\`,`,
    `      });`,
    `    }`,
    `  }`,
    `  return { valid: diagnostics.every((d) => d.severity !== 'error'), diagnostics };`,
    `}`,
    '',
    `interface BoundaryState {`,
    `  hasError: boolean;`,
    `}`,
    '',
    `class ExtensionErrorBoundary extends React.Component<{ slotId: string; children: React.ReactNode }, BoundaryState> {`,
    `  constructor(props: { slotId: string; children: React.ReactNode }) {`,
    `    super(props);`,
    `    this.state = { hasError: false };`,
    `  }`,
    `  static getDerivedStateFromError(): BoundaryState {`,
    `    return { hasError: true };`,
    `  }`,
    `  render() {`,
    `    if (this.state.hasError) {`,
    `      return React.createElement(`,
    `        'div',`,
    `        { role: 'status', 'data-extension-error': this.props.slotId, style: { padding: 8, border: '1px solid #dfe5ee', borderRadius: 6, color: '#b42318', fontSize: 12 } },`,
    `        \`Extension unavailable (\${this.props.slotId})\``,
    `      );`,
    `    }`,
    `    return this.props.children;`,
    `  }`,
    `}`,
    '',
    `export function ExtensionSlotBoundary({`,
    `  slotId,`,
    `  overrides,`,
    `  slotProps,`,
    `}: {`,
    `  slotId: string;`,
    `  overrides?: ExtensionOverridesMap;`,
    `  slotProps?: Record<string, unknown>;`,
    `}) {`,
    `  const entry = overrides?.[slotId];`,
    `  if (!entry) return null;`,
    `  const Comp = resolveExtension(slotId, overrides, () => null);`,
    `  return React.createElement(`,
    `    ExtensionErrorBoundary,`,
    `    { slotId, children: React.createElement(Comp, slotProps ?? {}) }`,
    `  );`,
    `}`,
  ].join('\n');

  const customOverridesTs = [
    '// <businessforge-custom-owned> Safe from generator overwrite across regenerations </businessforge-custom-owned>',
    `import type { ExtensionOverrideEntry, ExtensionOverridesMap } from '../generated/extensionRegistry';`,
    '',
    '// Register custom resource/slot overrides below; BusinessForge preserves this file byte-for-byte.',
    'export const customExtensionEntries: ExtensionOverrideEntry[] = [];',
    '',
    'export const customExtensionOverrides: ExtensionOverridesMap = Object.fromEntries(',
    '  customExtensionEntries.map((entry) => [entry.slotId, entry])',
    ');',
  ].join('\n');

  // OpenAPI TypeScript Typed API Client (FE-02 / DF-05)
  const tsClientLines: string[] = [
    '// <auto-generated> BusinessForge OpenAPI Typed Client — do not edit. </auto-generated>',
    `import type * as Models from './${manifest.project}.generated';`,
    '',
    `export class ${prefix}ApiError extends Error {`,
    '  readonly status: number;',
    '  readonly code?: string;',
    '  readonly details: unknown;',
    '  constructor(status: number, message: string, details?: unknown, code?: string) {',
    '    super(message);',
    '    this.status = status;',
    '    this.code = code;',
    '    this.details = details;',
    `    this.name = '${prefix}ApiError';`,
    '  }',
    '}',
    '',
    'export interface ApiClientOptions {',
    '  onUnauthorized?: () => Promise<string | null>;',
    '  onForbidden?: (status: number, err: unknown) => void;',
    '}',
    '',
    'export function isAbortError(err: unknown): boolean {',
    '  return Boolean(err && typeof err === "object" && (err as { name?: string }).name === "AbortError");',
    '}',
    '',
    `export class ${prefix}ApiClient {`,
    '  private refreshInFlight: Promise<string | null> | null = null;',
    '  private overrideToken: string | null = null;',
    '  constructor(',
    '    private readonly baseUrl: string,',
    '    private readonly getToken: () => string | null,',
    '    private readonly options?: ApiClientOptions',
    '  ) {}',
    '',
    '  private buildUrl(template: string, params?: Record<string, unknown>, includeQuery = false): string {',
    '    const remaining: Record<string, unknown> = params ? { ...params } : {};',
    '    const resolvedPath = template.replace(/\\{([A-Za-z0-9_]+)\\}/g, (_m, key: string) => {',
    '      const val = remaining[key];',
    '      delete remaining[key];',
    '      return val !== undefined && val !== null ? encodeURIComponent(String(val)) : "";',
    '    });',
    '    if (!includeQuery) return `${this.baseUrl}${resolvedPath}`;',
    '    const qs = new URLSearchParams();',
    '    for (const [k, v] of Object.entries(remaining)) {',
    '      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));',
    '    }',
    '    const queryStr = qs.toString();',
    '    return `${this.baseUrl}${resolvedPath}${queryStr ? "?" + queryStr : ""}`;',
    '  }',
    '',
    '  private async refreshTokenOnce(): Promise<string | null> {',
    '    if (!this.options?.onUnauthorized) return null;',
    '    if (!this.refreshInFlight) {',
    '      this.refreshInFlight = this.options.onUnauthorized().finally(() => {',
    '        this.refreshInFlight = null;',
    '      });',
    '    }',
    '    const next = await this.refreshInFlight;',
    '    if (next) this.overrideToken = next;',
    '    return next;',
    '  }',
    '',
    '  private async parseError(res: Response, fallback: string): Promise<never> {',
    '    const details = await res.json().catch(() => null);',
    '    const rec = details && typeof details === "object" ? (details as Record<string, unknown>) : null;',
    '    const msg = rec && ("detail" in rec || "message" in rec || "title" in rec || "error" in rec)',
    '      ? String(rec.detail ?? rec.message ?? rec.title ?? rec.error)',
    '      : `${fallback} (${res.status})`;',
    '    const code = rec && typeof rec.code === "string" ? rec.code : undefined;',
    `    const err = new ${prefix}ApiError(res.status, msg, details, code);`,
    '    if (res.status === 403) this.options?.onForbidden?.(res.status, err);',
    '    throw err;',
    '  }',
    '',
    '  private async sendJson<T>(url: string, init: RequestInit, fallback: string): Promise<T> {',
    '    const exec = async (tok: string | null) => {',
    '      const headers = new Headers(init.headers);',
    '      headers.set("Content-Type", "application/json");',
    '      if (tok) headers.set("Authorization", `Bearer ${tok}`);',
    '      return fetch(url, { ...init, headers });',
    '    };',
    '    let res = await exec(this.overrideToken ?? this.getToken());',
    '    if (res.status === 401 && this.options?.onUnauthorized) {',
    '      const refreshed = await this.refreshTokenOnce();',
    '      if (refreshed) res = await exec(refreshed);',
    '    }',
    '    if (!res.ok) await this.parseError(res, fallback);',
    '    if (res.status === 204) return undefined as T;',
    '    return res.json() as Promise<T>;',
    '  }',
    '',
  ];
  for (const feat of manifest.features ?? []) {
    if (!feat.api) continue;
    const methodName = feat.name.charAt(0).toLowerCase() + feat.name.slice(1);
    const httpMethod = feat.api.method.toUpperCase();
    const isQueryOnly = httpMethod === 'GET' || httpMethod === 'DELETE';
    tsClientLines.push(`  async ${methodName}(payload?: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {`);
    tsClientLines.push(`    const url = this.buildUrl('${feat.api.path}', payload, ${isQueryOnly});`);
    tsClientLines.push(`    return this.sendJson(url, {`);
    tsClientLines.push(`      method: '${httpMethod}',`);
    if (!isQueryOnly) {
      tsClientLines.push(`      body: payload !== undefined ? JSON.stringify(payload) : undefined,`);
    }
    tsClientLines.push(`      signal,`);
    tsClientLines.push(`    }, '${feat.id} failed');`);
    tsClientLines.push(`  }\n`);
  }
  for (const flow of manifest.flows ?? []) {
    const startNode = flow.nodes.find((n) => n.kind === 'start');
    const path = startNode?.config?.triggerPath || `/api/flows/${toSnake(flow.id)}`;
    const httpMethod = (startNode?.config?.triggerMethod || 'POST').toUpperCase();
    const isQueryOnly = httpMethod === 'GET' || httpMethod === 'DELETE';
    const fnName = `run${toPascal(flow.name)}Flow`;
    tsClientLines.push(`  async ${fnName}(input: Record<string, unknown> = {}, signal?: AbortSignal): Promise<unknown> {`);
    tsClientLines.push(`    const url = this.buildUrl('${path}', input, ${isQueryOnly});`);
    tsClientLines.push(`    return this.sendJson(url, {`);
    tsClientLines.push(`      method: '${httpMethod}',`);
    if (!isQueryOnly) {
      tsClientLines.push(`      body: JSON.stringify(input),`);
    }
    tsClientLines.push(`      signal,`);
    tsClientLines.push(`    }, 'Flow ${flow.id} failed');`);
    tsClientLines.push(`  }\n`);
  }
  tsClientLines.push('}');

  // Role-aware React CRUD Pages & Detail Views (FE-03 / FE-04 / FE-05 / DF-05)
  const reactPageLines: string[] = [
    '// <auto-generated> BusinessForge React / Refine MIT CRUD List, Detail, Create & Edit Pages </auto-generated>',
    `import React, { useEffect, useRef, useState } from 'react';`,
    `import type * as Models from './${manifest.project}.generated';`,
    `import { isAbortError, type ${prefix}ApiClient } from './${manifest.project}.client';`,
    `import { encodeWritableDraft, ${manifest.project}EntityFields, type FieldSpec } from './${manifest.project}.resources';`,
    `import { ExtensionSlotBoundary, type ExtensionOverridesMap } from './extensionRegistry';`,
    '',
    'export interface ResourcePagePermissions {',
    '  canCreate?: boolean;',
    '  canRead?: boolean;',
    '  canEdit?: boolean;',
    '  canDelete?: boolean;',
    '}',
    '',
    'function extractFieldErrors(err: unknown): Record<string, string[]> {',
    '  const details = (err as { details?: unknown })?.details;',
    '  if (!details || typeof details !== "object") return {};',
    '  const rawErrors = (details as { errors?: unknown }).errors;',
    '  if (!rawErrors || typeof rawErrors !== "object") return {};',
    '  const out: Record<string, string[]> = {};',
    '  for (const [k, v] of Object.entries(rawErrors as Record<string, unknown>)) {',
    '    if (Array.isArray(v)) out[k] = v.map(String);',
    '    else if (typeof v === "string") out[k] = [v];',
    '  }',
    '  return out;',
    '}',
    '',
    'function renderFormInput(field: FieldSpec, value: string, onChange: (next: string) => void, fieldErrors: Record<string, string[]>) {',
    '  const errs = fieldErrors[field.id] ?? [];',
    '  const labelText = field.required ? `${field.label} *` : field.label;',
    '  return (',
    '    <label key={field.id} style={{ display: "grid", gap: 4, marginBottom: 8, fontSize: 13, fontWeight: 600 }}>',
    '      <span>{labelText}</span>',
    '      {field.kind === "enum" && field.choices && field.choices.length > 0 ? (',
    '        <select required={field.required} disabled={field.readOnly} value={value} onChange={(ev) => onChange(ev.target.value)} style={{ padding: 7, border: "1px solid #dfe5ee", borderRadius: 6 }}>',
    '          {!field.required && <option value="">(None)</option>}',
    '          {field.choices.map((c) => <option key={c} value={c}>{c}</option>)}',
    '        </select>',
    '      ) : field.kind === "lookup" ? (',
    '        <select aria-label={field.label} required={field.required} disabled={field.readOnly} value={value} onChange={(ev) => onChange(ev.target.value)} style={{ padding: 7, border: "1px solid #dfe5ee", borderRadius: 6 }}>',
    '          <option value="">{field.nullable ? "(None)" : `Select ${field.targetEntity || field.label}...`}</option>',
    '        </select>',
    '      ) : field.kind === "boolean" ? (',
    '        <select disabled={field.readOnly} value={value} onChange={(ev) => onChange(ev.target.value)} style={{ padding: 7, border: "1px solid #dfe5ee", borderRadius: 6 }}>',
    '          <option value="">(Unset)</option>',
    '          <option value="true">True</option>',
    '          <option value="false">False</option>',
    '        </select>',
    '      ) : (',
    '        <input',
    '          type={field.kind === "number" || field.kind === "decimal" ? "number" : field.kind === "date" ? "date" : "text"}',
    '          step={field.kind === "decimal" ? String(10 ** -(field.scale ?? 2)) : undefined}',
    '          required={field.required}',
    '          readOnly={field.readOnly}',
    '          value={value}',
    '          onChange={(ev) => onChange(ev.target.value)}',
    '          style={{ padding: 7, border: errs.length > 0 ? "1px solid #b42318" : "1px solid #dfe5ee", borderRadius: 6 }}',
    '        />',
    '      )}',
    '      {errs.length > 0 && <span role="alert" style={{ color: "#b42318", fontSize: 12 }}>{errs.join("; ")}</span>}',
    '    </label>',
    '  );',
    '}',
    '',
  ];
  for (const e of manifest.entities) {
    const pk = e.primaryKey || 'Id';
    const cols = e.fields.slice(0, 5);
    const listMethod = (manifest.features ?? []).find((f) => f.entityId === e.name && f.api?.method.toUpperCase() === 'GET' && !f.api.path.includes('{'))?.name;
    const detailMethod = (manifest.features ?? []).find((f) => f.entityId === e.name && f.api?.method.toUpperCase() === 'GET' && f.api.path.includes('{'))?.name;
    const createMethod = (manifest.features ?? []).find((f) => f.entityId === e.name && f.api?.method.toUpperCase() === 'POST')?.name;
    const updateMethod = (manifest.features ?? []).find((f) => f.entityId === e.name && f.api?.method.toUpperCase() === 'PUT')?.name;

    reactPageLines.push(
      `export function ${e.name}ListPage({ items: initialItems, client, permissions, overrides, onSelectId, onCreate }: { items?: Models.${prefix}${e.name}[]; client?: ${prefix}ApiClient; permissions?: ResourcePagePermissions; overrides?: ExtensionOverridesMap; onSelectId?: (id: string) => void; onCreate?: () => void }) {`,
      `  const [items, setItems] = useState<Models.${prefix}${e.name}[]>(initialItems ?? []);`,
      `  const [search, setSearch] = useState('');`,
      `  const [page, setPage] = useState(1);`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [error, setError] = useState('');`,
      `  const canCreate = permissions?.canCreate ?? true;`,
      ``,
      `  useEffect(() => {`,
      `    if (initialItems) { setItems(initialItems); return; }`,
      `    if (!client) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>, s?: AbortSignal) => Promise<unknown>>)['${listMethod ? listMethod.charAt(0).toLowerCase() + listMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    const ctrl = new AbortController();`,
      `    setLoading(true);`,
      `    fn.call(client, { page, pageSize: 20, search }, ctrl.signal)`,
      `      .then((res) => {`,
      `        if (ctrl.signal.aborted) return;`,
      `        const list = Array.isArray(res) ? res : (res as { items?: Models.${prefix}${e.name}[] })?.items ?? [];`,
      `        setItems(list);`,
      `      })`,
      `      .catch((err) => {`,
      `        if (!ctrl.signal.aborted && !isAbortError(err)) setError(err instanceof Error ? err.message : String(err));`,
      `      })`,
      `      .finally(() => {`,
      `        if (!ctrl.signal.aborted) setLoading(false);`,
      `      });`,
      `    return () => ctrl.abort();`,
      `  }, [initialItems, client, page, search]);`,
      ``,
      `  const filtered = initialItems && search ? items.filter((r) => JSON.stringify(r).toLowerCase().includes(search.toLowerCase())) : items;`,
      ``,
      `  return (`,
      `    <section data-entity="${e.name}">`,
      `      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>`,
      `        <h2 style={{ margin: 0 }}>${e.name} Records ({filtered.length})</h2>`,
      `        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>`,
      `          <input aria-label="Search ${e.name}" value={search} onChange={(ev) => { setSearch(ev.target.value); setPage(1); }} placeholder="Search ${e.name}..." />`,
      `          <ExtensionSlotBoundary slotId="${e.name}.list-toolbar" overrides={overrides} slotProps={{ entityId: '${e.name}', count: filtered.length }} />`,
      `          {onCreate && canCreate && <button type="button" onClick={onCreate}>New ${e.name}</button>}`,
      `        </div>`,
      `      </div>`,
      `      {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}`,
      `      {loading ? <p>Loading ${e.name}...</p> : filtered.length === 0 ? <p>No ${e.name} records found.</p> : (`,
      `        <div style={{ overflowX: 'auto' }}>`,
      `        <table>`,
      `          <thead><tr>${cols.map((c) => `<th>${c.name}</th>`).join('')}<th>Actions</th></tr></thead>`,
      `          <tbody>`,
      `            {filtered.map((row, idx) => {`,
      `              const recId = String((row as unknown as Record<string, unknown>)['${pk}'] ?? idx);`,
      `              return (`,
      `                <tr key={recId}>`,
      ...cols.map((c) => `                  <td>{String((row as unknown as Record<string, unknown>)['${c.name}'] ?? '')}</td>`),
      `                  <td>{onSelectId && <button type="button" onClick={() => onSelectId(recId)}>View Detail</button>}</td>`,
      `                </tr>`,
      `              );`,
      `            })}`,
      `          </tbody>`,
      `        </table>`,
      `        </div>`,
      `      )}`,
      `      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>`,
      `        <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Prev</button>`,
      `        <span>Page {page}</span>`,
      `        <button type="button" onClick={() => setPage((p) => p + 1)}>Next</button>`,
      `      </div>`,
      `    </section>`,
      `  );`,
      `}\n`,
      `export function ${e.name}DetailPage({ id, record: initialRecord, client, permissions, overrides, onBack, onEdit, renderActions }: { id: string; record?: Models.${prefix}${e.name} | null; client?: ${prefix}ApiClient; permissions?: ResourcePagePermissions; overrides?: ExtensionOverridesMap; onBack?: () => void; onEdit?: (id: string) => void; renderActions?: (record: Models.${prefix}${e.name}, reload: () => void, focusHeading: () => void) => React.ReactNode }) {`,
      `  const [record, setRecord] = useState<Models.${prefix}${e.name} | null>(initialRecord ?? null);`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [error, setError] = useState('');`,
      `  const [reloadTick, setReloadTick] = useState(0);`,
      `  const headingRef = useRef<HTMLHeadingElement | null>(null);`,
      `  const canEdit = permissions?.canEdit ?? true;`,
      ``,
      `  useEffect(() => {`,
      `    if (initialRecord !== undefined) { setRecord(initialRecord); return; }`,
      `    if (!client || !id) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>, s?: AbortSignal) => Promise<unknown>>)['${detailMethod ? detailMethod.charAt(0).toLowerCase() + detailMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    const ctrl = new AbortController();`,
      `    setLoading(true);`,
      `    fn.call(client, { id }, ctrl.signal)`,
      `      .then((res) => { if (!ctrl.signal.aborted) setRecord((res as Models.${prefix}${e.name}) ?? null); })`,
      `      .catch((err) => { if (!ctrl.signal.aborted && !isAbortError(err)) setError(err instanceof Error ? err.message : String(err)); })`,
      `      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });`,
      `    return () => ctrl.abort();`,
      `  }, [id, initialRecord, client, reloadTick]);`,
      ``,
      `  return (`,
      `    <section data-entity-detail="${e.name}">`,
      `      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>`,
      `        {onBack && <button type="button" onClick={onBack}>Back to ${e.name} List</button>}`,
      `        {onEdit && record && canEdit && <button type="button" onClick={() => onEdit(id)}>Edit ${e.name}</button>}`,
      `      </div>`,
      `      <h2 ref={headingRef} tabIndex={-1}>${e.name} Detail ({id})</h2>`,
      `      {loading && <p>Loading...</p>}`,
      `      {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}`,
      `      {!loading && !error && !record && <p>404 — ${e.name} record not found.</p>}`,
      `      {record && (`,
      `        <>`,
      `          <dl>`,
      ...e.fields.map(
        (f) =>
          `            <div><dt>${f.name}</dt><dd>{String((record as unknown as Record<string, unknown>)['${f.name}'] ?? '-')}</dd></div>`
      ),
      `          </dl>`,
      `          <ExtensionSlotBoundary slotId="${e.name}.detail-actions" overrides={overrides} slotProps={{ entityId: '${e.name}', id, record }} />`,
      `          {renderActions?.(record, () => setReloadTick((n) => n + 1), () => headingRef.current?.focus())}`,
      `        </>`,
      `      )}`,
      `    </section>`,
      `  );`,
      `}\n`,
      `export function ${e.name}CreateForm({ client, overrides, onCreated, onCancel }: { client?: ${prefix}ApiClient; overrides?: ExtensionOverridesMap; onCreated?: (created: unknown) => void; onCancel?: () => void }) {`,
      `  const [draft, setDraft] = useState<Record<string, string>>({});`,
      `  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});`,
      `  const [submitting, setSubmitting] = useState(false);`,
      `  const [error, setError] = useState('');`,
      `  const fields = (${manifest.project}EntityFields['${e.name}'] ?? []).filter((f) => f.id !== '${pk}').slice(0, 8);`,
      `  async function handleSubmit(ev: React.FormEvent) {`,
      `    ev.preventDefault();`,
      `    if (!client || submitting) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${createMethod ? createMethod.charAt(0).toLowerCase() + createMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setSubmitting(true);`,
      `    setError('');`,
      `    setFieldErrors({});`,
      `    try {`,
      `      const dto = encodeWritableDraft(draft, fields);`,
      `      const created = await fn.call(client, dto);`,
      `      onCreated?.(created);`,
      `    } catch (err) {`,
      `      if (!isAbortError(err)) {`,
      `        setFieldErrors(extractFieldErrors(err));`,
      `        setError(err instanceof Error ? err.message : String(err));`,
      `      }`,
      `    } finally {`,
      `      setSubmitting(false);`,
      `    }`,
      `  }`,
      `  return (`,
      `    <form onSubmit={handleSubmit} data-entity-create="${e.name}">`,
      `      <h2>Create ${e.name}</h2>`,
      `      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>`,
      `        {fields.map((f) => renderFormInput(f, draft[f.id] ?? '', (next) => setDraft((d) => ({ ...d, [f.id]: next })), fieldErrors))}`,
      `      </div>`,
      `      <ExtensionSlotBoundary slotId="${e.name}.form-footer" overrides={overrides} slotProps={{ entityId: '${e.name}', mode: 'create' }} />`,
      `      {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}`,
      `      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>`,
      `        <button type="submit" disabled={submitting} style={{ padding: '8px 14px', background: '#3157a7', color: '#fff', border: 'none', borderRadius: 6 }}>{submitting ? 'Saving...' : 'Create ${e.name}'}</button>`,
      `        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}`,
      `      </div>`,
      `    </form>`,
      `  );`,
      `}\n`,
      `export function ${e.name}EditForm({ id, initialRecord, client, overrides, onUpdated, onCancel }: { id: string; initialRecord?: Models.${prefix}${e.name} | null; client?: ${prefix}ApiClient; overrides?: ExtensionOverridesMap; onUpdated?: (updated: unknown) => void; onCancel?: () => void }) {`,
      `  const [draft, setDraft] = useState<Record<string, string>>(() => {`,
      `    const init: Record<string, string> = {};`,
      `    if (initialRecord) {`,
      `      for (const [k, v] of Object.entries(initialRecord as unknown as Record<string, unknown>)) {`,
      `        init[k] = v === null || v === undefined ? '' : String(v);`,
      `      }`,
      `    }`,
      `    return init;`,
      `  });`,
      `  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [submitting, setSubmitting] = useState(false);`,
      `  const [conflictError, setConflictError] = useState('');`,
      `  const [error, setError] = useState('');`,
      `  const fields = (${manifest.project}EntityFields['${e.name}'] ?? []).filter((f) => f.id !== '${pk}').slice(0, 8);`,
      ``,
      `  useEffect(() => {`,
      `    if (initialRecord !== undefined || !client || !id) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>, s?: AbortSignal) => Promise<unknown>>)['${detailMethod ? detailMethod.charAt(0).toLowerCase() + detailMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    const ctrl = new AbortController();`,
      `    setLoading(true);`,
      `    fn.call(client, { id }, ctrl.signal)`,
      `      .then((res) => {`,
      `        if (!ctrl.signal.aborted && res && typeof res === 'object') {`,
      `          const next: Record<string, string> = {};`,
      `          for (const [k, v] of Object.entries(res as Record<string, unknown>)) {`,
      `            next[k] = v === null || v === undefined ? '' : String(v);`,
      `          }`,
      `          setDraft(next);`,
      `        }`,
      `      })`,
      `      .catch((err) => { if (!ctrl.signal.aborted && !isAbortError(err)) setError(err instanceof Error ? err.message : String(err)); })`,
      `      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });`,
      `    return () => ctrl.abort();`,
      `  }, [id, initialRecord, client]);`,
      ``,
      `  async function handleSubmit(ev: React.FormEvent) {`,
      `    ev.preventDefault();`,
      `    if (!client || submitting) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${updateMethod ? updateMethod.charAt(0).toLowerCase() + updateMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setSubmitting(true);`,
      `    setError('');`,
      `    setConflictError('');`,
      `    setFieldErrors({});`,
      `    try {`,
      `      const dto = encodeWritableDraft(draft, fields);`,
      `      const updated = await fn.call(client, { id, ...dto });`,
      `      onUpdated?.(updated);`,
      `    } catch (err) {`,
      `      if (isAbortError(err)) return;`,
      `      const status = (err as { status?: number })?.status;`,
      `      if (status === 409) {`,
      `        // Keep draft intact on 409 concurrency conflict so the user can compare and retry`,
      `        setConflictError('409 Conflict: Record was modified concurrently. Your unsaved edits have been preserved.');`,
      `      } else {`,
      `        setFieldErrors(extractFieldErrors(err));`,
      `        setError(err instanceof Error ? err.message : String(err));`,
      `      }`,
      `    } finally {`,
      `      setSubmitting(false);`,
      `    }`,
      `  }`,
      ``,
      `  return (`,
      `    <form onSubmit={handleSubmit} data-entity-edit="${e.name}">`,
      `      <h2>Edit ${e.name} ({id})</h2>`,
      `      {loading && <p>Loading record...</p>}`,
      `      {conflictError && <p role="alert" style={{ color: '#b42318', fontWeight: 600 }}>{conflictError}</p>}`,
      `      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>`,
      `        {fields.map((f) => renderFormInput(f, draft[f.id] ?? '', (next) => setDraft((d) => ({ ...d, [f.id]: next })), fieldErrors))}`,
      `      </div>`,
      `      <ExtensionSlotBoundary slotId="${e.name}.form-footer" overrides={overrides} slotProps={{ entityId: '${e.name}', mode: 'edit', id }} />`,
      `      {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}`,
      `      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>`,
      `        <button type="submit" disabled={submitting || loading} style={{ padding: '8px 14px', background: '#3157a7', color: '#fff', border: 'none', borderRadius: 6 }}>{submitting ? 'Saving...' : 'Save ${e.name}'}</button>`,
      `        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}`,
      `      </div>`,
      `    </form>`,
      `  );`,
      `}\n`
    );
  }

  return {
    openApiJson: JSON.stringify(openApiSpec, null, 2),
    typescriptModels: tsLines.join('\n'),
    typescriptClient: tsClientLines.join('\n'),
    refineResources,
    reactPages: reactPageLines.join('\n'),
    extensionRegistryTs,
    customOverridesTs,
  };
}

export function emitRunnableFrontendFiles(manifest: BusinessManifest): Record<string, string> {
  const slug = manifest.project;
  const prefix = toPascal(slug);
  const title = manifest.name || prefix;

  const packageJson = JSON.stringify(
    {
      name: `${slug}-frontend`,
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: {
        dev: 'vite --host 0.0.0.0 --port 3000',
        build: 'tsc --noEmit && vite build',
        preview: 'vite preview --host 0.0.0.0 --port 3000',
      },
      dependencies: {
        react: '^19.1.0',
        'react-dom': '^19.1.0',
      },
      devDependencies: {
        '@types/react': '^19.1.0',
        '@types/react-dom': '^19.1.0',
        '@vitejs/plugin-react': '^4.4.1',
        typescript: '^5.8.2',
        vite: '^6.3.5',
      },
    },
    null,
    2
  );

  const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

  const viteConfig = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
`;

  const tsconfig = JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      },
      include: ['src'],
    },
    null,
    2
  );

  const mainTsx = `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
`;

  const permissionActionsTsx = `// <auto-generated> BusinessForge Role-based Navigation & Workflow Actions (FE-04) </auto-generated>
import React, { useRef, useState } from 'react';
import type { ResourceDescriptor } from '../generated/${slug}.resources';

export interface Capability {
  featureId: string;
  action: 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute';
  scope?: string;
}

export interface AllowedTransition {
  id: string;
  triggerId: string;
  fromStateId: string;
  toStateId: string;
  label: string;
  requiresConfirmation?: boolean;
}

export function hasCapability(
  capabilities: Capability[],
  featureId: string,
  action: Capability['action']
): boolean {
  return capabilities.some(
    (c) => (c.featureId === '*' || c.featureId === featureId) && (c.action === action || c.featureId === '*')
  );
}

export function visibleResources(
  resources: ResourceDescriptor[],
  capabilities: Capability[]
): ResourceDescriptor[] {
  return resources.filter((res) => {
    const readPerms = res.permissions.filter((p) => p.action === 'List' || p.action === 'Read');
    if (readPerms.length === 0) {
      return hasCapability(capabilities, '*', 'List') || hasCapability(capabilities, res.entityId, 'List');
    }
    return readPerms.some((p) => hasCapability(capabilities, p.featureId, p.action));
  });
}

export function resourcePermissionsFor(
  resource: ResourceDescriptor,
  capabilities: Capability[]
): { canCreate: boolean; canRead: boolean; canEdit: boolean; canDelete: boolean } {
  const canDo = (act: Capability['action']) => {
    const matching = resource.permissions.filter((p) => p.action === act);
    if (matching.length === 0) return hasCapability(capabilities, '*', act);
    return matching.some((p) => hasCapability(capabilities, p.featureId, p.action));
  };
  return {
    canCreate: canDo('Create'),
    canRead: canDo('Read') || canDo('List'),
    canEdit: canDo('Update'),
    canDelete: canDo('Delete'),
  };
}

export interface WorkflowActionsProps {
  entityId: string;
  recordId: string;
  currentState: string;
  allowed: AllowedTransition[];
  capabilities: Capability[];
  version?: string | number;
  onSubmitTransition: (params: { entityId: string; recordId: string; triggerId: string; version?: string | number }) => Promise<void>;
  onSuccess?: () => void;
  onForbidden?: () => Promise<void> | void;
  onConflictReload?: () => void;
}

export function WorkflowActions({
  entityId,
  recordId,
  currentState,
  allowed,
  capabilities,
  version,
  onSubmitTransition,
  onSuccess,
  onForbidden,
  onConflictReload,
}: WorkflowActionsProps) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AllowedTransition | null>(null);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const inFlightRef = useRef(false);

  const actions = allowed.filter(
    (tr) => tr.fromStateId === currentState && hasCapability(capabilities, tr.triggerId, 'Execute')
  );

  async function executeTransition(tr: AllowedTransition) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setPendingId(tr.id);
    setConfirming(null);
    setError('');
    setConflict(false);
    try {
      await onSubmitTransition({ entityId, recordId, triggerId: tr.triggerId, version });
      onSuccess?.();
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 403) {
        setError('Permission denied (403). Refreshing workspace capabilities...');
        await onForbidden?.();
      } else if (status === 409) {
        setConflict(true);
        setError('409 Conflict: Record version changed. Reload latest state before retrying.');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      inFlightRef.current = false;
      setPendingId(null);
    }
  }

  if (actions.length === 0 && !error) return null;

  return (
    <div data-workflow-actions={entityId} style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #dfe5ee' }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 8 }}>
        Workflow Actions (State: {currentState})
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {actions.map((tr) => {
          const isPending = pendingId === tr.id;
          return (
            <button
              key={tr.id}
              type="button"
              disabled={pendingId !== null}
              onClick={() => (tr.requiresConfirmation ? setConfirming(tr) : void executeTransition(tr))}
              style={{
                padding: '7px 12px',
                borderRadius: 6,
                border: '1px solid #3157a7',
                background: '#3157a7',
                color: '#fff',
                fontWeight: 600,
                cursor: pendingId !== null ? 'not-allowed' : 'pointer',
              }}
            >
              {isPending ? 'Running...' : tr.label}
            </button>
          );
        })}
      </div>
      {confirming && (
        <div role="dialog" aria-label="Confirm workflow transition" style={{ marginTop: 10, padding: 10, background: '#f5f7fb', border: '1px solid #dfe5ee', borderRadius: 6, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span>Confirm transition "{confirming.label}" to terminal state {confirming.toStateId}?</span>
          <button type="button" onClick={() => void executeTransition(confirming)}>Confirm</button>
          <button type="button" onClick={() => setConfirming(null)}>Cancel</button>
        </div>
      )}
      {error && (
        <div role="alert" style={{ marginTop: 8, color: '#b42318', fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span>{error}</span>
          {conflict && onConflictReload && (
            <button type="button" onClick={onConflictReload}>Reload</button>
          )}
        </div>
      )}
    </div>
  );
}
`;

  const appShellTsx = `// <auto-generated> BusinessForge Responsive AppShell & Resource Router (FE-01) </auto-generated>
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ResourceDescriptor } from '../generated/${slug}.resources';
import { visibleResources, type Capability } from './PermissionActions';

export interface AuthSession {
  token: string;
  userId: string;
  workspaceId: string;
  role: string;
  capabilities: Capability[];
}

export interface AuthProvider {
  check: () => Promise<AuthSession | null>;
  login: (username: string, password: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
}

export type RouteKind = 'list' | 'create' | 'show' | 'edit';

export interface RouteObject {
  path: string;
  resourceName: string;
  entityId: string;
  kind: RouteKind;
  resource: ResourceDescriptor;
}

export interface RouteMatch {
  route: RouteObject;
  params: Record<string, string>;
}

export function buildRoutes(resources: ResourceDescriptor[]): RouteObject[] {
  const routes: RouteObject[] = [];
  const seenPaths = new Set<string>();

  const pushRoute = (route: RouteObject) => {
    if (seenPaths.has(route.path)) {
      throw new Error(\`Route collision detected for path: \${route.path}\`);
    }
    seenPaths.add(route.path);
    routes.push(route);
  };

  for (const res of resources) {
    pushRoute({ path: res.list, resourceName: res.name, entityId: res.entityId, kind: 'list', resource: res });
    if (res.create) {
      pushRoute({ path: res.create, resourceName: res.name, entityId: res.entityId, kind: 'create', resource: res });
    }
    if (res.show) {
      pushRoute({ path: res.show, resourceName: res.name, entityId: res.entityId, kind: 'show', resource: res });
      // Also support clean deep links such as /:resource/:id (e.g. /lead/42 or /leads/42)
      const shortShow = \`/\${res.name}/:id\`;
      if (shortShow !== res.show && !seenPaths.has(shortShow)) {
        pushRoute({ path: shortShow, resourceName: res.name, entityId: res.entityId, kind: 'show', resource: res });
      }
    }
    if (res.edit) {
      pushRoute({ path: res.edit, resourceName: res.name, entityId: res.entityId, kind: 'edit', resource: res });
    }
  }
  return routes;
}

export function matchRoute(routes: RouteObject[], pathname: string): RouteMatch | null {
  const cleanPath = (pathname.split('?')[0] || '/').replace(/\\/+$/, '') || '/';
  const actualSegs = cleanPath.split('/').filter(Boolean);
  for (const route of routes) {
    const patternSegs = route.path.split('/').filter(Boolean);
    if (patternSegs.length !== actualSegs.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < patternSegs.length; i++) {
      const p = patternSegs[i];
      const a = actualSegs[i];
      if (p.startsWith(':')) {
        params[p.slice(1)] = decodeURIComponent(a);
      } else if (p.toLowerCase() !== a.toLowerCase()) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

export interface AppShellProps {
  title: string;
  resources: ResourceDescriptor[];
  authProvider: AuthProvider;
  initialPath?: string;
  renderOutlet: (ctx: {
    match: RouteMatch;
    session: AuthSession;
    navigate: (path: string) => void;
    refreshCapabilities: () => Promise<void>;
  }) => React.ReactNode;
}

export function AppShell({ title, resources, authProvider, initialPath, renderOutlet }: AppShellProps) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [currentUrl, setCurrentUrl] = useState<string>(() => {
    if (initialPath) return initialPath;
    if (typeof window !== 'undefined') return window.location.pathname + window.location.search;
    return '/';
  });
  const [returnUrl, setReturnUrl] = useState<string>(currentUrl);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let active = true;
    authProvider
      .check()
      .then((sess) => {
        if (!active) return;
        setSession(sess);
        if (!sess) setReturnUrl(currentUrl);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [authProvider]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => setCurrentUrl(window.location.pathname + window.location.search);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function navigate(nextPath: string) {
    setCurrentUrl(nextPath);
    setNavOpen(false);
    if (typeof window !== 'undefined' && window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }

  function closeMobileNav() {
    setNavOpen(false);
    menuButtonRef.current?.focus();
  }

  async function handleSignIn(ev: React.FormEvent) {
    ev.preventDefault();
    setAuthError('');
    try {
      const nextSession = await authProvider.login(username.trim(), password);
      setSession(nextSession);
      setPassword('');
      const target = returnUrl && returnUrl !== '/login' ? returnUrl : '/';
      navigate(target);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }

  async function refreshCapabilities() {
    const next = await authProvider.check();
    setSession(next);
  }

  const allRoutes = useMemo(() => buildRoutes(resources), [resources]);
  const readableResources = useMemo(
    () => (session ? visibleResources(resources, session.capabilities) : []),
    [resources, session]
  );
  const readableRoutes = useMemo(() => buildRoutes(readableResources), [readableResources]);

  const shellStyle: React.CSSProperties = {
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif',
    color: '#162239',
    background: '#f5f7fb',
    minHeight: '100vh',
  };

  if (checkingSession) {
    return <div style={{ ...shellStyle, padding: 32 }}>Checking workspace session...</div>;
  }

  if (!session) {
    return (
      <div style={shellStyle} data-auth-screen="signin">
        <div style={{ maxWidth: 420, margin: '0 auto', padding: '48px 16px' }}>
          <form onSubmit={handleSignIn} style={{ background: '#fff', border: '1px solid #dfe5ee', borderRadius: 10, padding: 24, display: 'grid', gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>{title} — Sign in</h1>
            <div style={{ fontSize: 12, color: '#475569' }} data-return-url={returnUrl}>
              Return URL after sign-in: <code>{returnUrl}</code>
            </div>
            <label style={{ display: 'grid', gap: 4 }}>
              Username
              <input required value={username} onChange={(e) => setUsername(e.target.value)} style={{ padding: 8, border: '1px solid #dfe5ee', borderRadius: 6 }} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              Password
              <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ padding: 8, border: '1px solid #dfe5ee', borderRadius: 6 }} />
            </label>
            {authError && <p role="alert" style={{ margin: 0, color: '#b42318', fontWeight: 600 }}>{authError}</p>}
            <button type="submit" style={{ padding: '10px 14px', background: '#3157a7', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}>
              Sign in
            </button>
          </form>
        </div>
      </div>
    );
  }

  const effectivePath = currentUrl === '/' && readableResources[0] ? readableResources[0].list : currentUrl;
  const readableMatch = matchRoute(readableRoutes, effectivePath);
  const rawMatch = matchRoute(allRoutes, effectivePath);

  return (
    <div style={shellStyle}>
      <header style={{ height: 56, padding: '0 20px', background: '#fff', borderBottom: '1px solid #dfe5ee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            ref={menuButtonRef}
            type="button"
            aria-label="Toggle Menu"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((v) => !v)}
            style={{ padding: '6px 10px', border: '1px solid #dfe5ee', background: '#fff', borderRadius: 6, cursor: 'pointer' }}
          >
            Menu
          </button>
          <strong style={{ fontSize: 16 }}>{title}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13 }}>
          <span>Role: {session.role}</span>
          <button type="button" onClick={() => void authProvider.logout().then(() => setSession(null))} style={{ padding: '6px 10px', border: '1px solid #dfe5ee', background: '#fff', borderRadius: 6, cursor: 'pointer' }}>
            Sign out
          </button>
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: navOpen ? '232px 1fr' : '232px 1fr', maxWidth: 1200, margin: '0 auto', gap: 20, padding: 20 }}>
        <aside
          aria-label="Resource Navigation"
          data-nav-open={String(navOpen)}
          style={{ width: 232, background: '#fff', border: '1px solid #dfe5ee', borderRadius: 8, padding: 12, display: 'grid', gap: 6, alignContent: 'start' }}
        >
          {navOpen && (
            <button type="button" onClick={closeMobileNav} style={{ justifySelf: 'end', padding: '4px 8px', fontSize: 12 }}>
              Close
            </button>
          )}
          {readableResources.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>No readable resources granted for role {session.role}.</p>
          ) : (
            readableResources.map((r) => {
              const isActive = readableMatch?.route.resourceName === r.name;
              return (
                <button
                  key={r.name}
                  type="button"
                  onClick={() => navigate(r.list)}
                  style={{
                    textAlign: 'left',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid #dfe5ee',
                    background: isActive ? '#eaf1ff' : '#fff',
                    color: '#162239',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {r.meta.label}
                </button>
              );
            })
          )}
        </aside>

        <main style={{ background: '#fff', border: '1px solid #dfe5ee', borderRadius: 8, padding: 20 }}>
          {readableMatch ? (
            renderOutlet({ match: readableMatch, session, navigate, refreshCapabilities })
          ) : rawMatch ? (
            <div role="alert" data-status="403" style={{ color: '#b42318', fontWeight: 600 }}>
              403 Forbidden — Your current role ({session.role}) lacks permission to access {rawMatch.route.resource.meta.label}.
            </div>
          ) : (
            <div data-status="404">
              <h2>404 — Route Not Found</h2>
              <p>No generated resource route matches <code>{effectivePath}</code>.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
`;

  const allFeaturePerms = (manifest.features ?? []).map((f) => {
    const m = (f.api?.method || '').toUpperCase();
    const action =
      m === 'GET' ? (f.api?.path.includes('{') ? 'Read' : 'List')
      : m === 'POST' ? 'Create'
      : m === 'PUT' || m === 'PATCH' ? 'Update'
      : m === 'DELETE' ? 'Delete'
      : 'Execute';
    return { featureId: f.id, action };
  });

  const entityPagesImports = manifest.entities.map((e) => `${e.name}ListPage, ${e.name}DetailPage`).join(', ');
  const appTsx = `import React, { useMemo, useState } from 'react';
import { ${prefix}ApiClient } from './generated/${slug}.client';
import { ${slug}Resources, ${slug}WorkflowTransitions } from './generated/${slug}.resources';
import * as Pages from './generated/${slug}.pages';
import { customExtensionOverrides } from './custom/overrides';
import { AppShell, type AuthProvider, type AuthSession } from './components/AppShell';
import { WorkflowActions, resourcePermissionsFor, type Capability } from './components/PermissionActions';

const DEFAULT_CAPABILITIES: Capability[] = ${JSON.stringify(
    allFeaturePerms.length > 0 ? allFeaturePerms : [{ featureId: '*', action: 'List' }, { featureId: '*', action: 'Read' }, { featureId: '*', action: 'Create' }, { featureId: '*', action: 'Update' }, { featureId: '*', action: 'Execute' }],
    null,
    2
  )};

export default function App() {
  const [token, setToken] = useState<string | null>(() => (typeof window !== 'undefined' ? window.localStorage.getItem('${slug}_token') : null));
  const [flowPayload, setFlowPayload] = useState(${JSON.stringify(JSON.stringify({ page: 1, pageSize: 20, amount: 1500 }, null, 2))});
  const [flowResult, setFlowResult] = useState<string>('');

  const authProvider: AuthProvider = useMemo(
    () => ({
      async check(): Promise<AuthSession | null> {
        return {
          token: token ?? '',
          userId: 'workspace-user',
          workspaceId: 'default',
          role: 'Editor',
          capabilities: DEFAULT_CAPABILITIES,
        };
      },
      async login(username: string): Promise<AuthSession> {
        const nextTok = 'session-' + username;
        setToken(nextTok);
        if (typeof window !== 'undefined') window.localStorage.setItem('${slug}_token', nextTok);
        return {
          token: nextTok,
          userId: username,
          workspaceId: 'default',
          role: 'Editor',
          capabilities: DEFAULT_CAPABILITIES,
        };
      },
      async logout(): Promise<void> {
        setToken(null);
        if (typeof window !== 'undefined') window.localStorage.removeItem('${slug}_token');
      },
    }),
    [token]
  );

  const client = useMemo(
    () =>
      new ${prefix}ApiClient('', () => token, {
        onUnauthorized: async () => null,
      }),
    [token]
  );

  const flows: Array<{ id: string; name: string; methodName: string }> = ${JSON.stringify(
    (manifest.flows ?? []).map((f) => ({ id: f.id, name: f.name, methodName: `run${toPascal(f.name)}Flow` })),
    null,
    2
  )};

  async function executeFlow(methodName: string) {
    try {
      const fn = (client as unknown as Record<string, (input: Record<string, unknown>) => Promise<unknown>>)[methodName];
      if (!fn) return;
      const res = await fn.call(client, JSON.parse(flowPayload));
      setFlowResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setFlowResult(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <AppShell
        title=${JSON.stringify(title)}
        resources={${slug}Resources}
        authProvider={authProvider}
        renderOutlet={({ match, session, navigate, refreshCapabilities }) => {
          const res = match.route.resource;
          const entityName = res.meta.entity;
          const perms = resourcePermissionsFor(res, session.capabilities);
          const pagesMap = Pages as unknown as Record<string, React.ComponentType<Record<string, unknown>>>;
          const ListComp = pagesMap[entityName + 'ListPage'];
          const DetailComp = pagesMap[entityName + 'DetailPage'];
          const CreateComp = pagesMap[entityName + 'CreateForm'];
          const EditComp = pagesMap[entityName + 'EditForm'];
          const recordId = match.params.id ?? '';
          const wfTransitions = ${slug}WorkflowTransitions[entityName] ?? [];

          if (match.route.kind === 'create' && CreateComp) {
            return <CreateComp client={client} overrides={customExtensionOverrides} onCreated={() => navigate(res.list)} onCancel={() => navigate(res.list)} />;
          }
          if (match.route.kind === 'edit' && EditComp) {
            return <EditComp id={recordId} client={client} overrides={customExtensionOverrides} onUpdated={() => navigate(res.list + '/show/' + encodeURIComponent(recordId))} onCancel={() => navigate(res.list + '/show/' + encodeURIComponent(recordId))} />;
          }
          if (match.route.kind === 'show' && DetailComp) {
            return (
              <DetailComp
                id={recordId}
                client={client}
                permissions={perms}
                overrides={customExtensionOverrides}
                onBack={() => navigate(res.list)}
                onEdit={(id: string) => navigate(res.list + '/edit/' + encodeURIComponent(id))}
                renderActions={(rec: Record<string, unknown>, reload: () => void, focusHeading: () => void) => (
                  <WorkflowActions
                    entityId={entityName}
                    recordId={recordId}
                    currentState={String(rec.Status ?? rec.status ?? wfTransitions[0]?.fromStateId ?? '')}
                    allowed={wfTransitions}
                    capabilities={session.capabilities}
                    version={typeof rec.Version === 'number' || typeof rec.Version === 'string' ? rec.Version : undefined}
                    onSubmitTransition={async ({ triggerId }) => {
                      const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)[triggerId];
                      if (fn) await fn.call(client, { id: recordId });
                    }}
                    onSuccess={() => {
                      reload();
                      focusHeading();
                    }}
                    onForbidden={refreshCapabilities}
                    onConflictReload={reload}
                  />
                )}
              />
            );
          }
          if (ListComp) {
            return (
              <ListComp
                client={client}
                permissions={perms}
                overrides={customExtensionOverrides}
                onSelectId={(id: string) => navigate(res.list + '/show/' + encodeURIComponent(id))}
                onCreate={() => navigate(res.create || res.list + '/create')}
              />
            );
          }
          return <h2>Resource: {res.meta.label}</h2>;
        }}
      />
      {flows.length > 0 && (
        <section style={{ maxWidth: 1200, width: '100%', margin: '0 auto 24px', background: '#fff', border: '1px solid #dfe5ee', borderRadius: 8, padding: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Business Flows</h2>
          <textarea
            value={flowPayload}
            onChange={(e) => setFlowPayload(e.target.value)}
            style={{ width: '100%', minHeight: 90, fontFamily: 'monospace', padding: 8 }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {flows.map((fl) => (
              <button key={fl.id} onClick={() => executeFlow(fl.methodName)} style={{ padding: '8px 14px', cursor: 'pointer' }}>
                Run {fl.name}
              </button>
            ))}
          </div>
          {flowResult && <pre style={{ background: '#0f172a', color: '#e2e8f0', padding: 12, borderRadius: 6, marginTop: 12 }}>{flowResult}</pre>}
        </section>
      )}
    </div>
  );
}
`;

  void entityPagesImports;
  return {
    'frontend/package.json': packageJson,
    'frontend/index.html': indexHtml,
    'frontend/vite.config.ts': viteConfig,
    'frontend/tsconfig.json': tsconfig,
    'frontend/src/main.tsx': mainTsx,
    'frontend/src/components/PermissionActions.tsx': permissionActionsTsx,
    'frontend/src/components/AppShell.tsx': appShellTsx,
    'frontend/src/App.tsx': appTsx,
  };
}

