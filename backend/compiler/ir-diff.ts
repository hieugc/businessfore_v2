import { sha256Hex, toPascal, toSnake } from '../shared/hash.ts';
import { sqlType } from './contracts.ts';
import type { BusinessManifest, DiffChange, ManifestDiffResult } from './contracts.ts';
import { FeatureMethodRegistry } from './feature-registry.ts';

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
    flows: [...(manifest.flows ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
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

  const callableRegistry = FeatureMethodRegistry.Build(canonical.features);

  return {
    irVersion: '1.0',
    irDigest,
    ...canonical,
    callableRegistry: callableRegistry.list(),
    traceability,
  };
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
  compareNamed('flow', prev.flows ?? [], next.flows ?? [], (x) => x.id || '');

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

  const upSql = upLines.join('\n');
  const downSql = downLines.join('\n');

  return {
    fromDigest: prevIr.irDigest,
    toDigest: nextIr.irDigest,
    overallSafety,
    changes,
    upSql,
    downSql,
    upSqlSha256: sha256Hex(upSql),
    downSqlSha256: sha256Hex(downSql),
  };
}
