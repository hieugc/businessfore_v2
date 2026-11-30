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

  // Refine / React CRUD Resources
  const refineResources = [
    '// <auto-generated> BusinessForge Refine MIT Resource Catalog </auto-generated>',
    `export const ${manifest.project}Resources = [`,
    ...manifest.entities.map(
      (e) =>
        `  { name: "${toSnake(e.name)}", list: "/${toSnake(e.name)}", show: "/${toSnake(e.name)}/show/:id", create: "/${toSnake(e.name)}/create", edit: "/${toSnake(e.name)}/edit/:id", meta: { label: "${e.name}", entity: "${e.name}" } },`
    ),
    '];',
  ].join('\n');

  // OpenAPI TypeScript Typed API Client (FE-02 / DF-05)
  const tsClientLines: string[] = [
    '// <auto-generated> BusinessForge OpenAPI Typed Client — do not edit. </auto-generated>',
    `import type * as Models from './${manifest.project}.generated';`,
    '',
    `export class ${prefix}ApiError extends Error {`,
    '  readonly status: number;',
    '  readonly details: unknown;',
    '  constructor(status: number, message: string, details?: unknown) {',
    '    super(message);',
    '    this.status = status;',
    '    this.details = details;',
    `    this.name = '${prefix}ApiError';`,
    '  }',
    '}',
    '',
    `export class ${prefix}ApiClient {`,
    '  constructor(private readonly baseUrl: string, private readonly getToken: () => string | null) {}',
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
    '  private async parseError(res: Response, fallback: string): Promise<never> {',
    '    const details = await res.json().catch(() => null);',
    '    const msg = (details && typeof details === "object" && ("message" in details || "title" in details || "error" in details))',
    '      ? String((details as Record<string, unknown>).message ?? (details as Record<string, unknown>).title ?? (details as Record<string, unknown>).error)',
    '      : `${fallback} (${res.status})`;',
    `    throw new ${prefix}ApiError(res.status, msg, details);`,
    '  }',
    '',
  ];
  for (const feat of manifest.features ?? []) {
    if (!feat.api) continue;
    const methodName = feat.name.charAt(0).toLowerCase() + feat.name.slice(1);
    const httpMethod = feat.api.method.toUpperCase();
    const isQueryOnly = httpMethod === 'GET' || httpMethod === 'DELETE';
    tsClientLines.push(`  async ${methodName}(payload?: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {`);
    tsClientLines.push(`    const token = this.getToken();`);
    tsClientLines.push(`    const url = this.buildUrl('${feat.api.path}', payload, ${isQueryOnly});`);
    tsClientLines.push(`    const res = await fetch(url, {`);
    tsClientLines.push(`      method: '${httpMethod}',`);
    tsClientLines.push(`      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: \`Bearer \${token}\` } : {}) },`);
    if (!isQueryOnly) {
      tsClientLines.push(`      body: payload !== undefined ? JSON.stringify(payload) : undefined,`);
    }
    tsClientLines.push(`      signal,`);
    tsClientLines.push(`    });`);
    tsClientLines.push(`    if (!res.ok) await this.parseError(res, '${feat.id} failed');`);
    tsClientLines.push(`    return res.json();`);
    tsClientLines.push(`  }\n`);
  }
  for (const flow of manifest.flows ?? []) {
    const startNode = flow.nodes.find((n) => n.kind === 'start');
    const path = startNode?.config?.triggerPath || `/api/flows/${toSnake(flow.id)}`;
    const httpMethod = (startNode?.config?.triggerMethod || 'POST').toUpperCase();
    const isQueryOnly = httpMethod === 'GET' || httpMethod === 'DELETE';
    const fnName = `run${toPascal(flow.name)}Flow`;
    tsClientLines.push(`  async ${fnName}(input: Record<string, unknown> = {}, signal?: AbortSignal): Promise<unknown> {`);
    tsClientLines.push(`    const token = this.getToken();`);
    tsClientLines.push(`    const url = this.buildUrl('${path}', input, ${isQueryOnly});`);
    tsClientLines.push(`    const res = await fetch(url, {`);
    tsClientLines.push(`      method: '${httpMethod}',`);
    tsClientLines.push(`      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: \`Bearer \${token}\` } : {}) },`);
    if (!isQueryOnly) {
      tsClientLines.push(`      body: JSON.stringify(input),`);
    }
    tsClientLines.push(`      signal,`);
    tsClientLines.push(`    });`);
    tsClientLines.push(`    if (!res.ok) await this.parseError(res, 'Flow ${flow.id} failed');`);
    tsClientLines.push(`    return res.json();`);
    tsClientLines.push(`  }\n`);
  }
  tsClientLines.push('}');

  // Role-aware React CRUD Pages & Detail Views (FE-03 / DF-05)
  const reactPageLines: string[] = [
    '// <auto-generated> BusinessForge React / Refine MIT CRUD List, Detail & Create Pages </auto-generated>',
    `// Custom extension slot preserved below: // <businessforge-custom-slot>`,
    `import React, { useEffect, useState } from 'react';`,
    `import type * as Models from './${manifest.project}.generated';`,
    `import type { ${prefix}ApiClient } from './${manifest.project}.client';`,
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
      `export function ${e.name}ListPage({ items: initialItems, client, onSelectId, onCreate }: { items?: Models.${prefix}${e.name}[]; client?: ${prefix}ApiClient; onSelectId?: (id: string) => void; onCreate?: () => void }) {`,
      `  const [items, setItems] = useState<Models.${prefix}${e.name}[]>(initialItems ?? []);`,
      `  const [search, setSearch] = useState('');`,
      `  const [page, setPage] = useState(1);`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [error, setError] = useState('');`,
      ``,
      `  useEffect(() => {`,
      `    if (initialItems) { setItems(initialItems); return; }`,
      `    if (!client) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${listMethod ? listMethod.charAt(0).toLowerCase() + listMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setLoading(true);`,
      `    fn.call(client, { page, pageSize: 20, search })`,
      `      .then((res) => {`,
      `        const list = Array.isArray(res) ? res : (res as { items?: Models.${prefix}${e.name}[] })?.items ?? [];`,
      `        setItems(list);`,
      `      })`,
      `      .catch((err) => setError(err instanceof Error ? err.message : String(err)))`,
      `      .finally(() => setLoading(false));`,
      `  }, [initialItems, client, page, search]);`,
      ``,
      `  const filtered = initialItems && search ? items.filter((r) => JSON.stringify(r).toLowerCase().includes(search.toLowerCase())) : items;`,
      ``,
      `  return (`,
      `    <section data-entity="${e.name}">`,
      `      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>`,
      `        <h2 style={{ margin: 0 }}>${e.name} Records ({filtered.length})</h2>`,
      `        <div style={{ display: 'flex', gap: 8 }}>`,
      `          <input value={search} onChange={(ev) => { setSearch(ev.target.value); setPage(1); }} placeholder="Search ${e.name}..." />`,
      `          {onCreate && <button type="button" onClick={onCreate}>New ${e.name}</button>}`,
      `        </div>`,
      `      </div>`,
      `      {error && <p role="alert">{error}</p>}`,
      `      {loading ? <p>Loading ${e.name}...</p> : filtered.length === 0 ? <p>No ${e.name} records found.</p> : (`,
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
      `      )}`,
      `      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>`,
      `        <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Prev</button>`,
      `        <span>Page {page}</span>`,
      `        <button type="button" onClick={() => setPage((p) => p + 1)}>Next</button>`,
      `      </div>`,
      `    </section>`,
      `  );`,
      `}\n`,
      `export function ${e.name}DetailPage({ id, record: initialRecord, client, onBack, onEdit }: { id: string; record?: Models.${prefix}${e.name} | null; client?: ${prefix}ApiClient; onBack?: () => void; onEdit?: (id: string) => void }) {`,
      `  const [record, setRecord] = useState<Models.${prefix}${e.name} | null>(initialRecord ?? null);`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [error, setError] = useState('');`,
      ``,
      `  useEffect(() => {`,
      `    if (initialRecord !== undefined) { setRecord(initialRecord); return; }`,
      `    if (!client || !id) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${detailMethod ? detailMethod.charAt(0).toLowerCase() + detailMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setLoading(true);`,
      `    fn.call(client, { id })`,
      `      .then((res) => setRecord((res as Models.${prefix}${e.name}) ?? null))`,
      `      .catch((err) => setError(err instanceof Error ? err.message : String(err)))`,
      `      .finally(() => setLoading(false));`,
      `  }, [id, initialRecord, client]);`,
      ``,
      `  return (`,
      `    <section data-entity-detail="${e.name}">`,
      `      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>`,
      `        {onBack && <button type="button" onClick={onBack}>Back to ${e.name} List</button>}`,
      `        {onEdit && record && <button type="button" onClick={() => onEdit(id)}>Edit ${e.name}</button>}`,
      `      </div>`,
      `      <h2>${e.name} Detail ({id})</h2>`,
      `      {loading && <p>Loading...</p>}`,
      `      {error && <p role="alert">{error}</p>}`,
      `      {!loading && !error && !record && <p>404 — ${e.name} record not found.</p>}`,
      `      {record && (`,
      `        <dl>`,
      ...e.fields.map(
        (f) =>
          `          <div><dt>${f.name}</dt><dd>{String((record as unknown as Record<string, unknown>)['${f.name}'] ?? '-')}</dd></div>`
      ),
      `        </dl>`,
      `      )}`,
      `    </section>`,
      `  );`,
      `}\n`,
      `export function ${e.name}CreateForm({ client, onCreated, onCancel }: { client?: ${prefix}ApiClient; onCreated?: (created: unknown) => void; onCancel?: () => void }) {`,
      `  const [draft, setDraft] = useState<Record<string, string>>({});`,
      `  const [submitting, setSubmitting] = useState(false);`,
      `  const [error, setError] = useState('');`,
      `  async function handleSubmit(ev: React.FormEvent) {`,
      `    ev.preventDefault();`,
      `    if (!client || submitting) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${createMethod ? createMethod.charAt(0).toLowerCase() + createMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setSubmitting(true);`,
      `    setError('');`,
      `    try {`,
      `      const created = await fn.call(client, draft);`,
      `      onCreated?.(created);`,
      `    } catch (err) {`,
      `      setError(err instanceof Error ? err.message : String(err));`,
      `    } finally {`,
      `      setSubmitting(false);`,
      `    }`,
      `  }`,
      `  return (`,
      `    <form onSubmit={handleSubmit} data-entity-create="${e.name}">`,
      `      <h2>Create ${e.name}</h2>`,
      ...e.fields
        .filter((f) => f.name !== pk)
        .slice(0, 6)
        .map(
          (f) =>
            `      <label style={{ display: 'grid', gap: 4, marginBottom: 8 }}>${f.name}<input required={${Boolean(f.required)}} value={draft['${f.name}'] ?? ''} onChange={(ev) => setDraft((d) => ({ ...d, '${f.name}': ev.target.value }))} /></label>`
        ),
      `      {error && <p role="alert">{error}</p>}`,
      `      <div style={{ display: 'flex', gap: 8 }}>`,
      `        <button type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Create ${e.name}'}</button>`,
      `        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}`,
      `      </div>`,
      `    </form>`,
      `  );`,
      `}\n`,
      `export function ${e.name}EditForm({ id, initialRecord, client, onUpdated, onCancel }: { id: string; initialRecord?: Models.${prefix}${e.name} | null; client?: ${prefix}ApiClient; onUpdated?: (updated: unknown) => void; onCancel?: () => void }) {`,
      `  const [draft, setDraft] = useState<Record<string, string>>(() => {`,
      `    const init: Record<string, string> = {};`,
      `    if (initialRecord) {`,
      `      for (const [k, v] of Object.entries(initialRecord as unknown as Record<string, unknown>)) {`,
      `        init[k] = v === null || v === undefined ? '' : String(v);`,
      `      }`,
      `    }`,
      `    return init;`,
      `  });`,
      `  const [loading, setLoading] = useState(false);`,
      `  const [submitting, setSubmitting] = useState(false);`,
      `  const [conflictError, setConflictError] = useState('');`,
      `  const [error, setError] = useState('');`,
      ``,
      `  useEffect(() => {`,
      `    if (initialRecord !== undefined || !client || !id) return;`,
      `    const fn = (client as unknown as Record<string, (p?: Record<string, unknown>) => Promise<unknown>>)['${detailMethod ? detailMethod.charAt(0).toLowerCase() + detailMethod.slice(1) : ''}'];`,
      `    if (!fn) return;`,
      `    setLoading(true);`,
      `    fn.call(client, { id })`,
      `      .then((res) => {`,
      `        if (res && typeof res === 'object') {`,
      `          const next: Record<string, string> = {};`,
      `          for (const [k, v] of Object.entries(res as Record<string, unknown>)) {`,
      `            next[k] = v === null || v === undefined ? '' : String(v);`,
      `          }`,
      `          setDraft(next);`,
      `        }`,
      `      })`,
      `      .catch((err) => setError(err instanceof Error ? err.message : String(err)))`,
      `      .finally(() => setLoading(false));`,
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
      `    try {`,
      `      const updated = await fn.call(client, { id, ...draft });`,
      `      onUpdated?.(updated);`,
      `    } catch (err) {`,
      `      const status = (err as { status?: number })?.status;`,
      `      if (status === 409) {`,
      `        // Keep draft intact on 409 concurrency conflict so the user can compare and retry`,
      `        setConflictError('409 Conflict: Record was modified concurrently. Your unsaved edits have been preserved.');`,
      `      } else {`,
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
      ...e.fields
        .filter((f) => f.name !== pk)
        .slice(0, 6)
        .map(
          (f) =>
            `      <label style={{ display: 'grid', gap: 4, marginBottom: 8 }}>${f.name}<input required={${Boolean(f.required)}} value={draft['${f.name}'] ?? ''} onChange={(ev) => setDraft((d) => ({ ...d, '${f.name}': ev.target.value }))} /></label>`
        ),
      `      {error && <p role="alert">{error}</p>}`,
      `      <div style={{ display: 'flex', gap: 8 }}>`,
      `        <button type="submit" disabled={submitting || loading}>{submitting ? 'Saving...' : 'Save ${e.name}'}</button>`,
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

  const entityPagesImports = manifest.entities.map((e) => `${e.name}ListPage, ${e.name}DetailPage`).join(', ');
  const appTsx = `import React, { useMemo, useState } from 'react';
import { ${prefix}ApiClient } from './generated/${slug}.client';
import { ${slug}Resources } from './generated/${slug}.resources';
import * as Pages from './generated/${slug}.pages';

type PageMode = 'list' | 'detail' | 'create' | 'edit';

export default function App() {
  const client = useMemo(() => new ${prefix}ApiClient('', () => null), []);
  const [activeResource, setActiveResource] = useState(${slug}Resources[0]?.name ?? '');
  const [mode, setMode] = useState<PageMode>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flowPayload, setFlowPayload] = useState('{\n  "page": 1,\n  "pageSize": 20,\n  "amount": 1500\n}');
  const [flowResult, setFlowResult] = useState<string>('');

  const flows = ${JSON.stringify(
    (manifest.flows ?? []).map((f) => ({ id: f.id, name: f.name, methodName: `run${toPascal(f.name)}Flow` })),
    null,
    2
  )};

  const activeMeta = ${slug}Resources.find((r) => r.name === activeResource);
  const entityName = activeMeta?.meta.entity ?? '';
  const pagesMap = Pages as unknown as Record<string, React.ComponentType<Record<string, unknown>>>;
  const ListComp = pagesMap[entityName + 'ListPage'];
  const DetailComp = pagesMap[entityName + 'DetailPage'];
  const CreateComp = pagesMap[entityName + 'CreateForm'];
  const EditComp = pagesMap[entityName + 'EditForm'];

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
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 1080, margin: '0 auto', padding: 24 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>${title}</h1>
        <span style={{ fontSize: 13, color: '#64748b' }}>Generated Standalone Application</span>
      </header>
      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 24, marginTop: 24 }}>
        <nav style={{ display: 'grid', gap: 6, alignContent: 'start' }}>
          {${slug}Resources.map((r) => (
            <button
              key={r.name}
              onClick={() => { setActiveResource(r.name); setSelectedId(null); setMode('list'); }}
              style={{
                textAlign: 'left',
                padding: '8px 12px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: activeResource === r.name ? '#eff6ff' : '#fff',
                cursor: 'pointer',
              }}
            >
              {r.meta.label}
            </button>
          ))}
        </nav>
        <main style={{ display: 'grid', gap: 20 }}>
          <section style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
            {mode === 'create' && CreateComp ? (
              <CreateComp client={client} onCreated={() => setMode('list')} onCancel={() => setMode('list')} />
            ) : mode === 'edit' && selectedId && EditComp ? (
              <EditComp id={selectedId} client={client} onUpdated={() => setMode('detail')} onCancel={() => setMode('detail')} />
            ) : mode === 'detail' && selectedId && DetailComp ? (
              <DetailComp id={selectedId} client={client} onBack={() => { setSelectedId(null); setMode('list'); }} onEdit={(id: string) => { setSelectedId(id); setMode('edit'); }} />
            ) : ListComp ? (
              <ListComp client={client} onSelectId={(id: string) => { setSelectedId(id); setMode('detail'); }} onCreate={() => setMode('create')} />
            ) : (
              <h2 style={{ marginTop: 0, fontSize: 16 }}>Resource: {activeResource}</h2>
            )}
          </section>
          {flows.length > 0 && (
            <section style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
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
        </main>
      </div>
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
    'frontend/src/App.tsx': appTsx,
  };
}
