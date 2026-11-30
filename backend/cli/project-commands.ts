import fs from 'node:fs';
import path from 'node:path';
import type { BusinessManifest, EntityDef, FieldDef } from '../compiler/contracts.ts';
import { validateManifest } from '../compiler/validator.ts';
import { toDisplayName } from '../control-api/domain/models.ts';
import { SLUG_PATTERN } from '../shared/errors.ts';
import { sha256Hex } from '../shared/hash.ts';

export interface CreateProjectOptions {
  slug: string;
  name?: string;
  description?: string;
  projectsDir: string;
}

export interface CreateProjectResult {
  slug: string;
  name: string;
  description: string;
  outputPath: string;
  entityCount: number;
  manifestSha256: string;
}

export interface ImportCandidate {
  sourcePath: string;
  symbol: string;
  entityId?: string;
  kind: 'manifest' | 'openapi' | 'csharp-class' | 'typescript-interface';
  confidence: 'high' | 'medium';
  reason: string;
}

export interface ImportConflict {
  code: 'TARGET_EXISTS' | 'DUPLICATE_ENTITY' | 'INVALID_MANIFEST';
  path?: string;
  message: string;
}

export interface ImportPlan {
  sourcePath: string;
  sourceDigest: string;
  targetSlug: string;
  targetPath: string;
  applied: boolean;
  detected: ImportCandidate[];
  unmapped: Array<{ sourcePath: string; reason: string }>;
  conflicts: ImportConflict[];
  validation: ReturnType<typeof validateManifest>;
  manifest: BusinessManifest;
}

export interface ImportProjectOptions {
  sourcePath: string;
  slug?: string;
  name?: string;
  apply?: boolean;
  projectsDir: string;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'bin', 'obj', '.next', '.turbo']);

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'imported-app';
}

function mapCSharpType(rawType: string): { type: string; required: boolean } {
  const trimmed = rawType.trim();
  const nullable = trimmed.endsWith('?');
  const base = nullable ? trimmed.slice(0, -1).trim() : trimmed;
  const lower = base.toLowerCase();
  if (lower === 'guid' || lower === 'system.guid') return { type: 'uuid', required: !nullable };
  if (lower === 'int' || lower === 'int32' || lower === 'long' || lower === 'int64') {
    return { type: 'int', required: !nullable };
  }
  if (lower === 'decimal' || lower === 'double' || lower === 'float') {
    return { type: 'decimal', required: !nullable };
  }
  if (lower === 'bool' || lower === 'boolean') return { type: 'bool', required: !nullable };
  if (lower === 'dateonly') return { type: 'date', required: !nullable };
  if (lower === 'datetime' || lower === 'datetimeoffset') return { type: 'datetime', required: !nullable };
  return { type: 'string', required: !nullable };
}

function mapTsType(rawType: string, optional: boolean): { type: string; required: boolean } {
  const lower = rawType.trim().toLowerCase();
  const required = !optional && !lower.includes('null') && !lower.includes('undefined');
  if (lower.startsWith('number')) return { type: 'decimal', required };
  if (lower.startsWith('boolean')) return { type: 'bool', required };
  if (lower.startsWith('date')) return { type: 'datetime', required };
  return { type: 'string', required };
}

function collectFiles(entryPath: string): string[] {
  const stat = fs.statSync(entryPath);
  if (stat.isFile()) return [entryPath];
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (item.isDirectory()) {
        if (!SKIP_DIRS.has(item.name)) walk(path.join(dir, item.name));
      } else if (item.isFile()) {
        results.push(path.join(dir, item.name));
      }
    }
  };
  walk(entryPath);
  return results;
}

function parseCSharpEntities(content: string, relPath: string): { entities: EntityDef[]; candidates: ImportCandidate[] } {
  const entities: EntityDef[] = [];
  const candidates: ImportCandidate[] = [];
  const classRegex = /\bpublic\s+(?:sealed\s+|partial\s+|abstract\s+)?(?:class|record)\s+([A-Z][A-Za-z0-9_]*)[^{]*\{([\s\S]*?)\}/g;
  let match: RegExpExecArray | null;
  while ((match = classRegex.exec(content)) !== null) {
    const className = match[1];
    const body = match[2];
    const propRegex = /\bpublic\s+([A-Za-z0-9_.<>?]+)\s+([A-Z][A-Za-z0-9_]*)\s*\{\s*get;/g;
    const fields: FieldDef[] = [];
    let propMatch: RegExpExecArray | null;
    while ((propMatch = propRegex.exec(body)) !== null) {
      const mapped = mapCSharpType(propMatch[1]);
      const fieldName = propMatch[2];
      fields.push({
        name: fieldName,
        type: fieldName.toLowerCase() === 'id' ? 'uuid' : mapped.type,
        required: fieldName.toLowerCase() === 'id' ? true : mapped.required,
      });
    }
    if (fields.length > 0) {
      if (!fields.some((f) => f.name.toLowerCase() === 'id')) {
        fields.unshift({ name: 'Id', type: 'uuid', required: true });
      }
      entities.push({ name: className, fields });
      candidates.push({
        sourcePath: relPath,
        symbol: className,
        entityId: className,
        kind: 'csharp-class',
        confidence: 'high',
        reason: `Detected C# class ${className} with ${fields.length} properties`,
      });
    }
  }
  return { entities, candidates };
}

function parseTypeScriptEntities(content: string, relPath: string): { entities: EntityDef[]; candidates: ImportCandidate[] } {
  const entities: EntityDef[] = [];
  const candidates: ImportCandidate[] = [];
  const ifaceRegex = /\bexport\s+interface\s+([A-Z][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ifaceRegex.exec(content)) !== null) {
    const ifaceName = match[1];
    const body = match[2];
    const propRegex = /^\s*([A-Za-z_][A-Za-z0-9_]*)(\?)?\s*:\s*([^;\n]+);?/gm;
    const fields: FieldDef[] = [];
    let propMatch: RegExpExecArray | null;
    while ((propMatch = propRegex.exec(body)) !== null) {
      const rawName = propMatch[1];
      const optional = Boolean(propMatch[2]);
      const mapped = mapTsType(propMatch[3], optional);
      const pascalName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
      fields.push({
        name: pascalName,
        type: pascalName === 'Id' ? 'uuid' : mapped.type,
        required: pascalName === 'Id' ? true : mapped.required,
      });
    }
    if (fields.length > 0) {
      if (!fields.some((f) => f.name.toLowerCase() === 'id')) {
        fields.unshift({ name: 'Id', type: 'uuid', required: true });
      }
      entities.push({ name: ifaceName, fields });
      candidates.push({
        sourcePath: relPath,
        symbol: ifaceName,
        entityId: ifaceName,
        kind: 'typescript-interface',
        confidence: 'high',
        reason: `Detected TypeScript interface ${ifaceName} with ${fields.length} fields`,
      });
    }
  }
  return { entities, candidates };
}

export function createProjectManifest(options: CreateProjectOptions): CreateProjectResult {
  const slug = options.slug.trim();
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(`Invalid project slug '${slug}'. Must match lowercase letters, numbers, and internal hyphens.`);
  }
  const name = (options.name ?? toDisplayName(slug)).trim();
  if (name.length < 2 || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Project name must contain 2–80 printable characters.');
  }
  const description = (options.description ?? `${name} BusinessForge application`).trim();
  if (description.length > 500) {
    throw new Error('Project description cannot exceed 500 characters.');
  }

  fs.mkdirSync(options.projectsDir, { recursive: true });
  const outputPath = path.join(options.projectsDir, `${slug}.json`);
  if (fs.existsSync(outputPath)) {
    throw new Error(`Conflict: project '${slug}' already exists at ${outputPath}`);
  }

  const manifest: BusinessManifest = {
    schemaVersion: '1.0',
    project: slug,
    name,
    description,
    types: [],
    entities: [
      {
        name: 'Record',
        fields: [
          { name: 'Id', type: 'uuid', required: true },
          { name: 'Name', type: 'string', required: true },
        ],
      },
    ],
    relationships: [],
    features: [],
    workflows: [],
    flows: [],
    roles: [
      { id: 'Viewer', parents: [] },
      { id: 'Editor', parents: ['Viewer'] },
    ],
    grants: [],
    rules: [],
  };

  const validation = validateManifest(manifest);
  if (!validation.valid) {
    throw new Error(`Manifest validation failed: ${validation.errors.map((e) => e.message).join('; ')}`);
  }

  const content = JSON.stringify(manifest, null, 2) + '\n';
  try {
    fs.writeFileSync(outputPath, content, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
      throw new Error(`Conflict: project '${slug}' already exists at ${outputPath}`);
    }
    throw err;
  }

  return {
    slug,
    name,
    description,
    outputPath,
    entityCount: manifest.entities.length,
    manifestSha256: sha256Hex(content),
  };
}

export function importProjectSource(options: ImportProjectOptions): ImportPlan {
  const absSource = path.resolve(options.sourcePath);
  if (!fs.existsSync(absSource)) {
    throw new Error(`Source path not found: ${absSource}`);
  }

  const files = collectFiles(absSource);
  const digestParts: string[] = [];
  const detected: ImportCandidate[] = [];
  const unmapped: Array<{ sourcePath: string; reason: string }> = [];
  const conflicts: ImportConflict[] = [];
  const entityMap = new Map<string, EntityDef>();

  let importedManifest: BusinessManifest | null = null;

  for (const filePath of files) {
    const relPath = fs.statSync(absSource).isFile() ? path.basename(filePath) : path.relative(absSource, filePath);
    const raw = fs.readFileSync(filePath, 'utf8');
    digestParts.push(`${relPath}:${sha256Hex(raw)}`);

    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.json') {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entities) && typeof parsed.schemaVersion === 'string') {
          importedManifest = parsed as unknown as BusinessManifest;
          for (const ent of importedManifest.entities) {
            if (!entityMap.has(ent.name)) entityMap.set(ent.name, ent);
            detected.push({
              sourcePath: relPath,
              symbol: ent.name,
              entityId: ent.name,
              kind: 'manifest',
              confidence: 'high',
              reason: `Imported BusinessManifest v${importedManifest.schemaVersion} entity ${ent.name}`,
            });
          }
          continue;
        }
        if (parsed && typeof parsed === 'object' && typeof parsed.openapi === 'string' && parsed.components && typeof parsed.components === 'object') {
          const schemas = (parsed.components as { schemas?: Record<string, { properties?: Record<string, { type?: string }>; required?: string[] }> }).schemas ?? {};
          let matchedAny = false;
          for (const [schemaName, schemaDef] of Object.entries(schemas)) {
            if (schemaName === 'PagedResult' || !schemaDef?.properties) continue;
            matchedAny = true;
            const reqSet = new Set(schemaDef.required ?? []);
            const fields: FieldDef[] = Object.entries(schemaDef.properties).map(([propName, propSpec]) => ({
              name: propName,
              type: propSpec.type === 'integer' ? 'int' : propSpec.type === 'number' ? 'decimal' : propSpec.type === 'boolean' ? 'bool' : 'string',
              required: reqSet.has(propName),
            }));
            if (fields.length > 0 && !entityMap.has(schemaName)) {
              entityMap.set(schemaName, { name: schemaName, fields });
              detected.push({
                sourcePath: relPath,
                symbol: schemaName,
                entityId: schemaName,
                kind: 'openapi',
                confidence: 'high',
                reason: `Detected OpenAPI schema ${schemaName}`,
              });
            }
          }
          if (matchedAny) continue;
        }
        unmapped.push({ sourcePath: relPath, reason: 'JSON file is neither a BusinessManifest nor an OpenAPI schema' });
      } catch {
        unmapped.push({ sourcePath: relPath, reason: 'Malformed JSON file' });
      }
      continue;
    }

    if (ext === '.cs') {
      const parsed = parseCSharpEntities(raw, relPath);
      if (parsed.entities.length === 0) {
        unmapped.push({ sourcePath: relPath, reason: 'No public C# entity classes with properties detected' });
      } else {
        for (const ent of parsed.entities) {
          if (entityMap.has(ent.name)) {
            conflicts.push({
              code: 'DUPLICATE_ENTITY',
              path: relPath,
              message: `Entity '${ent.name}' was detected multiple times across imported sources.`,
            });
          } else {
            entityMap.set(ent.name, ent);
          }
        }
        detected.push(...parsed.candidates);
      }
      continue;
    }

    if (ext === '.ts' || ext === '.tsx') {
      const parsed = parseTypeScriptEntities(raw, relPath);
      if (parsed.entities.length === 0) {
        unmapped.push({ sourcePath: relPath, reason: 'No exported TypeScript entity interfaces detected' });
      } else {
        for (const ent of parsed.entities) {
          if (entityMap.has(ent.name)) {
            conflicts.push({
              code: 'DUPLICATE_ENTITY',
              path: relPath,
              message: `Entity '${ent.name}' was detected multiple times across imported sources.`,
            });
          } else {
            entityMap.set(ent.name, ent);
          }
        }
        detected.push(...parsed.candidates);
      }
      continue;
    }

    unmapped.push({ sourcePath: relPath, reason: `Unsupported file extension '${ext || '(none)'}'` });
  }

  const targetSlug = options.slug
    ? options.slug.trim()
    : importedManifest?.project
    ? importedManifest.project.trim()
    : sanitizeSlug(path.basename(absSource, path.extname(absSource)));

  if (!SLUG_PATTERN.test(targetSlug)) {
    throw new Error(`Invalid target slug '${targetSlug}'.`);
  }

  const targetPath = path.join(options.projectsDir, `${targetSlug}.json`);
  if (fs.existsSync(targetPath)) {
    conflicts.push({
      code: 'TARGET_EXISTS',
      path: targetPath,
      message: `Target project '${targetSlug}' already exists at ${targetPath}.`,
    });
  }

  const entities = Array.from(entityMap.values());
  const manifest: BusinessManifest = importedManifest
    ? {
        ...importedManifest,
        project: targetSlug,
        name: options.name?.trim() || importedManifest.name || toDisplayName(targetSlug),
      }
    : {
        schemaVersion: '1.0',
        project: targetSlug,
        name: options.name?.trim() || toDisplayName(targetSlug),
        description: `Imported from ${path.basename(absSource)}`,
        types: [],
        entities:
          entities.length > 0
            ? entities
            : [
                {
                  name: 'Record',
                  fields: [
                    { name: 'Id', type: 'uuid', required: true },
                    { name: 'Name', type: 'string', required: true },
                  ],
                },
              ],
        relationships: [],
        features: [],
        workflows: [],
        flows: [],
        roles: [
          { id: 'Viewer', parents: [] },
          { id: 'Editor', parents: ['Viewer'] },
        ],
        grants: [],
        rules: [],
      };

  const validation = validateManifest(manifest);
  if (!validation.valid) {
    conflicts.push({
      code: 'INVALID_MANIFEST',
      message: validation.errors.map((e) => e.message).join('; '),
    });
  }

  const plan: ImportPlan = {
    sourcePath: absSource,
    sourceDigest: sha256Hex(digestParts.join('\n')),
    targetSlug,
    targetPath,
    applied: false,
    detected,
    unmapped,
    conflicts,
    validation,
    manifest,
  };

  if (options.apply) {
    if (conflicts.length > 0) {
      throw new Error(`Import conflict: ${conflicts.map((c) => c.message).join(' | ')}`);
    }
    fs.mkdirSync(options.projectsDir, { recursive: true });
    const serialized = JSON.stringify(manifest, null, 2) + '\n';
    try {
      fs.writeFileSync(targetPath, serialized, { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
        throw new Error(`Import conflict: target project '${targetSlug}' already exists at ${targetPath}.`);
      }
      throw err;
    }
    plan.applied = true;
  }

  return plan;
}
