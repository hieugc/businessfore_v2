import { toSnake } from '../../shared/hash.ts';
import { sqlType } from '../contracts.ts';
import type { BusinessManifest, FixtureFile, ProjectSettings } from '../contracts.ts';

export function emitSqlDdl(manifest: BusinessManifest, settings: ProjectSettings, irDigest: string): string {
  const ddlParts: string[] = [
    `-- Generated DDL for ${manifest.project} (${settings.databaseProvider})`,
    `-- IR Digest: ${irDigest}`,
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

    for (const rule of (manifest.rules ?? []).filter(
      (r) => r.entityId === entity.name && r.fieldId && (r.kind === 'minimum' || r.kind === 'maximum') && typeof r.operand === 'number'
    )) {
      const op = rule.kind === 'minimum' ? '>=' : '<=';
      cols.push(
        `  CONSTRAINT "chk_${table}_${toSnake(rule.id)}" CHECK ("${toSnake(rule.fieldId!)}" ${op} ${rule.operand})`
      );
    }

    ddlParts.push(`CREATE TABLE "${table}" (\n${cols.join(',\n')}\n);`);

    for (const f of entity.fields.filter((x) => x.unique)) {
      ddlParts.push(`CREATE UNIQUE INDEX "ux_${table}_${toSnake(f.name)}" ON "${table}" ("${toSnake(f.name)}");`);
    }

    for (const rel of (manifest.relationships ?? []).filter((r) => r.to === entity.name && r.foreignKey)) {
      ddlParts.push(`CREATE INDEX "ix_${table}_${toSnake(rel.foreignKey!)}" ON "${table}" ("${toSnake(rel.foreignKey!)}");`);
    }

    ddlParts.push('');
  }

  return ddlParts.join('\n');
}

export function emitSeedSql(manifest: BusinessManifest, fixtures: FixtureFile | null): string {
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
  return seedParts.join('\n');
}
