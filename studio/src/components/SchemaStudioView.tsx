import React, { useEffect, useState } from 'react';
import { saveProjectManifest } from '../session-api';
import type {
  BusinessManifest,
  EntityDef,
  FeatureDef,
  ManifestBundle,
  RelationshipDef,
  RuleDef,
  Session,
} from '../session-api';

interface SchemaStudioViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onSaved: () => void;
}

type DesignerTab = 'entities' | 'relations' | 'features' | 'rules' | 'permissions' | 'json';

export function SchemaStudioView({ session, bundle, onSaved }: SchemaStudioViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const [tab, setTab] = useState<DesignerTab>('entities');
  const [draft, setDraft] = useState<BusinessManifest | null>(null);
  const [selectedEntityIdx, setSelectedEntityIdx] = useState(0);
  const [jsonText, setJsonText] = useState('');
  const [commitSummary, setCommitSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');

  // Quick-add states
  const [newEntityName, setNewEntityName] = useState('');
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState('string');
  const [newFieldRequired, setNewFieldRequired] = useState(true);
  const [newFieldUnique, setNewFieldUnique] = useState(false);

  const [newRelName, setNewRelName] = useState('');
  const [newRelFrom, setNewRelFrom] = useState('');
  const [newRelTo, setNewRelTo] = useState('');
  const [newRelCard, setNewRelCard] = useState<RelationshipDef['cardinality']>('oneToMany');
  const [newRelFk, setNewRelFk] = useState('');

  const [newFeatId, setNewFeatId] = useState('');
  const [newFeatName, setNewFeatName] = useState('');
  const [newFeatEntity, setNewFeatEntity] = useState('');
  const [newFeatMethod, setNewFeatMethod] = useState('GET');
  const [newFeatPath, setNewFeatPath] = useState('');

  const [newRuleId, setNewRuleId] = useState('');
  const [newRuleEntity, setNewRuleEntity] = useState('');
  const [newRuleField, setNewRuleField] = useState('');
  const [newRuleKind, setNewRuleKind] = useState<RuleDef['kind']>('minimum');
  const [newRuleOperand, setNewRuleOperand] = useState('0');
  const [newRuleCode, setNewRuleCode] = useState('');
  const [newRuleMsg, setNewRuleMsg] = useState('');

  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeKind, setNewTypeKind] = useState<'enum' | 'constants' | 'recordStruct'>('enum');
  const [newTypeValues, setNewTypeValues] = useState('');

  const [newWfName, setNewWfName] = useState('');
  const [newWfEntity, setNewWfEntity] = useState('');
  const [newWfField, setNewWfField] = useState('Status');
  const [newWfStates, setNewWfStates] = useState('Draft,Approved,Closed');

  const [newRoleId, setNewRoleId] = useState('');
  const [newGrantRole, setNewGrantRole] = useState('Editor');
  const [newGrantFeature, setNewGrantFeature] = useState('');
  const [newGrantAction, setNewGrantAction] = useState<'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute'>('Execute');
  const [newGrantScope, setNewGrantScope] = useState<'global' | 'workspace' | 'owner'>('workspace');

  useEffect(() => {
    if (!bundle) return;
    const clone = structuredClone(bundle.manifest);
    setDraft(clone);
    setJsonText(JSON.stringify(clone, null, 2));
    setSelectedEntityIdx(0);
    setSaveError('');
    setSaveMessage('');
    if (clone.entities.length > 0) {
      setNewRelFrom(clone.entities[0].name);
      setNewRelTo(clone.entities[Math.min(1, clone.entities.length - 1)].name);
      setNewFeatEntity(clone.entities[0].name);
      setNewRuleEntity(clone.entities[0].name);
      setNewWfEntity(clone.entities[0].name);
    }
    if ((clone.roles ?? []).length > 0) {
      setNewGrantRole(clone.roles![0].id);
    }
    if ((clone.features ?? []).length > 0) {
      setNewGrantFeature(clone.features![0].id);
    }
  }, [bundle]);

  if (!bundle || !draft) {
    return <div className="surface">Select a project from Overview to edit its business schema.</div>;
  }

  function syncDraft(updated: BusinessManifest) {
    setDraft(updated);
    setJsonText(JSON.stringify(updated, null, 2));
    setSaveError('');
    setSaveMessage('');
  }

  async function handleSaveManifest(manifestToSave: BusinessManifest) {
    if (!canEdit || saving) return;
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      const res = await saveProjectManifest(
        session.token,
        bundle!.project.id,
        manifestToSave,
        commitSummary.trim() || undefined
      );
      setCommitSummary('');
      setSaveMessage(`Committed revision #${res.revision.revisionNumber} (${res.revision.digest.slice(0, 12)})`);
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  function addEntity(e: React.FormEvent) {
    e.preventDefault();
    const clean = newEntityName.trim();
    if (!clean) return;
    const nextEntity: EntityDef = {
      name: clean,
      fields: [
        { name: 'Id', type: 'uuid', required: true },
        { name: 'Name', type: 'string', required: true },
      ],
    };
    syncDraft({ ...draft!, entities: [...draft!.entities, nextEntity] });
    setSelectedEntityIdx(draft!.entities.length);
    setNewEntityName('');
  }

  function removeEntity(idx: number) {
    const updated = draft!.entities.filter((_, i) => i !== idx);
    syncDraft({ ...draft!, entities: updated });
    setSelectedEntityIdx(0);
  }

  function addField(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFieldName.trim();
    if (!clean || !draft!.entities[selectedEntityIdx]) return;
    const entities = draft!.entities.map((ent, idx) =>
      idx === selectedEntityIdx
        ? {
            ...ent,
            fields: [
              ...ent.fields,
              { name: clean, type: newFieldType, required: newFieldRequired, unique: newFieldUnique },
            ],
          }
        : ent
    );
    syncDraft({ ...draft!, entities });
    setNewFieldName('');
  }

  function removeField(fIdx: number) {
    const entities = draft!.entities.map((ent, idx) =>
      idx === selectedEntityIdx ? { ...ent, fields: ent.fields.filter((_, i) => i !== fIdx) } : ent
    );
    syncDraft({ ...draft!, entities });
  }

  function addRelationship(e: React.FormEvent) {
    e.preventDefault();
    if (!newRelName.trim() || !newRelFrom || !newRelTo || !newRelFk.trim()) return;
    const rel: RelationshipDef = {
      name: newRelName.trim(),
      from: newRelFrom,
      to: newRelTo,
      cardinality: newRelCard,
      foreignKey: newRelFk.trim(),
      onDelete: 'restrict',
    };
    syncDraft({ ...draft!, relationships: [...(draft!.relationships ?? []), rel] });
    setNewRelName('');
    setNewRelFk('');
  }

  function addFeature(e: React.FormEvent) {
    e.preventDefault();
    if (!newFeatId.trim() || !newFeatName.trim()) return;
    const feat: FeatureDef = {
      id: newFeatId.trim().toUpperCase(),
      name: newFeatName.trim(),
      entityId: newFeatEntity || undefined,
      kind: newFeatMethod === 'GET' ? 'query' : 'action',
      implementation: 'generated',
      steps: newFeatMethod === 'GET' ? ['authorize', 'query'] : ['authorize', 'validate', 'save'],
      api: newFeatPath.trim()
        ? { method: newFeatMethod, path: newFeatPath.trim(), operationId: newFeatId.trim().toLowerCase().replace(/\./g, '_') }
        : undefined,
    };
    syncDraft({ ...draft!, features: [...(draft!.features ?? []), feat] });
    setNewFeatId('');
    setNewFeatName('');
    setNewFeatPath('');
  }

  function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!newRuleId.trim() || !newRuleEntity || !newRuleCode.trim() || !newRuleMsg.trim()) return;
    const rule: RuleDef = {
      id: newRuleId.trim().toUpperCase(),
      entityId: newRuleEntity,
      fieldId: newRuleField.trim() || undefined,
      kind: newRuleKind,
      operand: newRuleKind === 'minimum' || newRuleKind === 'maximum' ? Number(newRuleOperand) : undefined,
      errorCode: newRuleCode.trim().toUpperCase(),
      message: newRuleMsg.trim(),
      examples:
        newRuleKind === 'minimum'
          ? [
              { given: Number(newRuleOperand) - 1, expectedValid: false },
              { given: Number(newRuleOperand), expectedValid: true },
            ]
          : undefined,
    };
    syncDraft({ ...draft!, rules: [...(draft!.rules ?? []), rule] });
    setNewRuleId('');
    setNewRuleCode('');
    setNewRuleMsg('');
  }

  function addCustomType(e: React.FormEvent) {
    e.preventDefault();
    const clean = newTypeName.trim();
    if (!clean) return;
    const values = newTypeValues
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextType =
      newTypeKind === 'recordStruct'
        ? { name: clean, kind: newTypeKind, baseType: 'string' as const }
        : { name: clean, kind: newTypeKind, values: values.length ? values : ['Pending', 'Active', 'Closed'] };
    syncDraft({ ...draft!, types: [...(draft!.types ?? []), nextType] });
    setNewTypeName('');
    setNewTypeValues('');
  }

  function addWorkflow(e: React.FormEvent) {
    e.preventDefault();
    const clean = newWfName.trim();
    if (!clean || !newWfEntity) return;
    const stateIds = newWfStates
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (stateIds.length < 2) return;
    const states = stateIds.map((id, idx) => ({ id, terminal: idx === stateIds.length - 1 }));
    const transitions = stateIds.slice(0, -1).map((fromId, idx) => ({
      id: `${clean}_${fromId}_to_${stateIds[idx + 1]}`,
      fromStateId: fromId,
      toStateId: stateIds[idx + 1],
      triggerId: `${clean}.${stateIds[idx + 1]}`,
    }));
    syncDraft({
      ...draft!,
      workflows: [
        ...(draft!.workflows ?? []),
        {
          id: `${newWfEntity.toLowerCase()}-${clean.toLowerCase()}`,
          name: clean,
          entityId: newWfEntity,
          statusType: 'string',
          stateField: newWfField.trim() || 'Status',
          initialStateId: stateIds[0],
          states,
          transitions,
        },
      ],
    });
    setNewWfName('');
  }

  function addRole(e: React.FormEvent) {
    e.preventDefault();
    const clean = newRoleId.trim();
    if (!clean) return;
    syncDraft({ ...draft!, roles: [...(draft!.roles ?? []), { id: clean, parents: [] }] });
    setNewRoleId('');
    setNewGrantRole(clean);
  }

  function addGrant(e: React.FormEvent) {
    e.preventDefault();
    if (!newGrantRole || !newGrantFeature.trim()) return;
    syncDraft({
      ...draft!,
      grants: [
        ...(draft!.grants ?? []),
        {
          roleId: newGrantRole,
          featureId: newGrantFeature.trim(),
          action: newGrantAction,
          scopeKind: newGrantScope,
        },
      ],
    });
  }

  const activeEntity = draft.entities[selectedEntityIdx];
  const availableTypes = [
    'uuid',
    'string',
    'int',
    'long',
    'decimal',
    'bool',
    'date',
    'datetime',
    ...(draft.types ?? []).map((t) => t.name),
  ];

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Schema & Business Designer</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{draft.entities.length} entities</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{(draft.features ?? []).length} features</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{(draft.rules ?? []).length} rules</span>
          </div>
        </div>
        {canEdit && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              placeholder="Revision summary (optional)..."
              value={commitSummary}
              onChange={(e) => setCommitSummary(e.target.value)}
              style={{ width: 230 }}
            />
            <button
              disabled={saving}
              onClick={() => {
                if (tab === 'json') {
                  try {
                    const parsed = JSON.parse(jsonText) as BusinessManifest;
                    syncDraft(parsed);
                    void handleSaveManifest(parsed);
                  } catch (err) {
                    setSaveError('Invalid JSON: ' + (err instanceof Error ? err.message : String(err)));
                  }
                } else {
                  void handleSaveManifest(draft);
                }
              }}
            >
              {saving ? 'Committing...' : 'Save & Commit Revision'}
            </button>
          </div>
        )}
      </div>

      {saveError && <p role="alert" className="error-text">{saveError}</p>}
      {saveMessage && <p role="status" className="success-text">{saveMessage}</p>}

      {!bundle.validation.valid && (
        <div className="surface">
          <h2 style={{ margin: '0 0 8px', fontSize: 15 }} className="status-fail">
            Manifest Validation Errors ({bundle.validation.errors.length})
          </h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {bundle.validation.errors.map((err, i) => (
              <li key={i} className="error-text">
                <span className="mono">{err.code}</span> ({err.path}): {err.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {bundle.validation.warnings.length > 0 && (
        <div className="surface">
          <div className="meta-line" style={{ marginTop: 0 }}>
            <span className="status-warn">Warnings ({bundle.validation.warnings.length}):</span>
            <span>{bundle.validation.warnings.map((w) => w.message).join(' · ')}</span>
          </div>
        </div>
      )}

      <div>
        <div className="segmented" role="tablist" aria-label="Schema designer tabs">
          <button className={tab === 'entities' ? 'active' : ''} onClick={() => setTab('entities')}>
            Entities & Types
          </button>
          <button className={tab === 'relations' ? 'active' : ''} onClick={() => setTab('relations')}>
            Relationships
          </button>
          <button className={tab === 'features' ? 'active' : ''} onClick={() => setTab('features')}>
            Features & Workflows
          </button>
          <button className={tab === 'rules' ? 'active' : ''} onClick={() => setTab('rules')}>
            Business Rules
          </button>
          <button className={tab === 'permissions' ? 'active' : ''} onClick={() => setTab('permissions')}>
            Roles & Grants
          </button>
          <button className={tab === 'json' ? 'active' : ''} onClick={() => setTab('json')}>
            Manifest JSON
          </button>
        </div>
      </div>

      {tab === 'entities' && (
        <div className="grid-2">
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Entities & Custom Types</h2>
            <table>
              <thead>
                <tr>
                  <th>Entity</th>
                  <th className="num-col">Fields</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {draft.entities.map((ent, idx) => (
                  <tr key={ent.name}>
                    <td>
                      <button
                        className="secondary"
                        style={{
                          padding: '4px 10px',
                          borderColor: idx === selectedEntityIdx ? 'var(--accent)' : undefined,
                          color: idx === selectedEntityIdx ? 'var(--accent)' : undefined,
                        }}
                        onClick={() => setSelectedEntityIdx(idx)}
                      >
                        {ent.name}
                      </button>
                    </td>
                    <td className="num-col">{ent.fields.length}</td>
                    <td style={{ textAlign: 'right' }}>
                      {canEdit && (
                        <button className="danger" onClick={() => removeEntity(idx)} disabled={draft.entities.length <= 1}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addEntity} className="form-row">
                  <label>
                    New Entity Name
                    <input
                      required
                      pattern="[A-Za-z_][A-Za-z0-9_]*"
                      placeholder="Invoice"
                      value={newEntityName}
                      onChange={(e) => setNewEntityName(e.target.value)}
                    />
                  </label>
                  <div>
                    <button>Add Entity</button>
                  </div>
                </form>
              </>
            )}

            {(draft.types ?? []).length > 0 && (
              <>
                <hr className="divider" />
                <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Domain Types</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Kind</th>
                      <th>Values / Base</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(draft.types ?? []).map((t) => (
                      <tr key={t.name}>
                        <td className="mono">{t.name}</td>
                        <td>{t.kind}</td>
                        <td className="mono">{t.values?.join(', ') || t.baseType || 'lookup'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addCustomType} className="form-row">
                  <label>
                    Type Name
                    <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="OrderStatus" value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} />
                  </label>
                  <label>
                    Kind
                    <select value={newTypeKind} onChange={(e) => setNewTypeKind(e.target.value as 'enum' | 'constants' | 'recordStruct')}>
                      <option value="enum">enum</option>
                      <option value="constants">constants</option>
                      <option value="recordStruct">recordStruct</option>
                    </select>
                  </label>
                  <label>
                    Values (comma separated)
                    <input placeholder="Draft,Confirmed,Shipped" value={newTypeValues} onChange={(e) => setNewTypeValues(e.target.value)} />
                  </label>
                  <div>
                    <button className="secondary">Add Type</button>
                  </div>
                </form>
              </>
            )}
          </section>

          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>
              {activeEntity ? `Fields on ${activeEntity.name}` : 'Select an entity'}
            </h2>
            {activeEntity && (
              <>
                <table>
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Type</th>
                      <th>Constraints</th>
                      <th style={{ textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeEntity.fields.map((f, fIdx) => (
                      <tr key={f.name}>
                        <td className="mono">{f.name}</td>
                        <td className="mono">{f.type}</td>
                        <td>
                          {f.required ? 'Required' : 'Optional'}
                          {f.unique ? ' · Unique' : ''}
                          {f.precision ? ` · (${f.precision},${f.scale ?? 0})` : ''}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {canEdit && f.name !== (activeEntity.primaryKey || 'Id') && (
                            <button className="danger" onClick={() => removeField(fIdx)}>
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {canEdit && (
                  <>
                    <hr className="divider" />
                    <form onSubmit={addField} className="form-grid">
                      <div className="form-row">
                        <label>
                          Field Name
                          <input
                            required
                            pattern="[A-Za-z_][A-Za-z0-9_]*"
                            placeholder="TotalAmount"
                            value={newFieldName}
                            onChange={(e) => setNewFieldName(e.target.value)}
                          />
                        </label>
                        <label>
                          Type
                          <select value={newFieldType} onChange={(e) => setNewFieldType(e.target.value)}>
                            {availableTypes.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                          <input
                            type="checkbox"
                            style={{ width: 'auto' }}
                            checked={newFieldRequired}
                            onChange={(e) => setNewFieldRequired(e.target.checked)}
                          />
                          Required
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                          <input
                            type="checkbox"
                            style={{ width: 'auto' }}
                            checked={newFieldUnique}
                            onChange={(e) => setNewFieldUnique(e.target.checked)}
                          />
                          Unique Index
                        </label>
                        <button style={{ marginLeft: 'auto' }}>Add Field</button>
                      </div>
                    </form>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'relations' && (
        <section className="surface">
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Entity Relationships</h2>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>From</th>
                <th>To</th>
                <th>Cardinality</th>
                <th>Foreign Key</th>
                <th>On Delete</th>
              </tr>
            </thead>
            <tbody>
              {(draft.relationships ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--text-muted)' }}>
                    No relationships defined yet.
                  </td>
                </tr>
              ) : (
                (draft.relationships ?? []).map((r) => (
                  <tr key={r.name}>
                    <td className="mono">{r.name}</td>
                    <td>{r.from}</td>
                    <td>{r.to}</td>
                    <td className="mono">{r.cardinality}</td>
                    <td className="mono">{r.foreignKey || r.joinTable || '-'}</td>
                    <td>{r.onDelete || 'restrict'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {canEdit && (
            <>
              <hr className="divider" />
              <form onSubmit={addRelationship} className="form-row">
                <label>
                  Name
                  <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="LineItems" value={newRelName} onChange={(e) => setNewRelName(e.target.value)} />
                </label>
                <label>
                  From
                  <select value={newRelFrom} onChange={(e) => setNewRelFrom(e.target.value)}>
                    {draft.entities.map((e) => (
                      <option key={e.name} value={e.name}>{e.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  To
                  <select value={newRelTo} onChange={(e) => setNewRelTo(e.target.value)}>
                    {draft.entities.map((e) => (
                      <option key={e.name} value={e.name}>{e.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Cardinality
                  <select value={newRelCard} onChange={(e) => setNewRelCard(e.target.value as RelationshipDef['cardinality'])}>
                    <option value="oneToMany">oneToMany</option>
                    <option value="oneToOne">oneToOne</option>
                    <option value="manyToOne">manyToOne</option>
                  </select>
                </label>
                <label>
                  Foreign Key Field
                  <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="LeadId" value={newRelFk} onChange={(e) => setNewRelFk(e.target.value)} />
                </label>
                <div>
                  <button>Add Relationship</button>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      {tab === 'features' && (
        <div className="section-stack">
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Features & API Endpoints</h2>
            <table>
              <thead>
                <tr>
                  <th>Feature ID</th>
                  <th>Name</th>
                  <th>Entity</th>
                  <th>API</th>
                  <th>Steps</th>
                </tr>
              </thead>
              <tbody>
                {(draft.features ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--text-muted)' }}>
                      No features declared yet.
                    </td>
                  </tr>
                ) : (
                  (draft.features ?? []).map((f) => (
                    <tr key={f.id}>
                      <td className="mono">{f.id}</td>
                      <td>{f.name}</td>
                      <td>{f.entityId || '-'}</td>
                      <td className="mono">{f.api ? `${f.api.method} ${f.api.path}` : 'Internal'}</td>
                      <td className="mono">{f.steps.join(' -> ')}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addFeature} className="form-row">
                  <label>
                    Feature ID
                    <input required placeholder="SALES.ORDER.LIST" value={newFeatId} onChange={(e) => setNewFeatId(e.target.value)} />
                  </label>
                  <label>
                    Name
                    <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="ListOrders" value={newFeatName} onChange={(e) => setNewFeatName(e.target.value)} />
                  </label>
                  <label>
                    Entity
                    <select value={newFeatEntity} onChange={(e) => setNewFeatEntity(e.target.value)}>
                      {draft.entities.map((e) => (
                        <option key={e.name} value={e.name}>{e.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Method
                    <select value={newFeatMethod} onChange={(e) => setNewFeatMethod(e.target.value)}>
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="DELETE">DELETE</option>
                    </select>
                  </label>
                  <label>
                    API Path
                    <input placeholder="/api/orders" value={newFeatPath} onChange={(e) => setNewFeatPath(e.target.value)} />
                  </label>
                  <div>
                    <button>Add Feature</button>
                  </div>
                </form>
              </>
            )}
          </section>

          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Workflows & State Transitions</h2>
            {(draft.workflows ?? []).length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>No workflows defined in this manifest.</p>
            ) : (
              (draft.workflows ?? []).map((wf) => (
                <div key={wf.id} style={{ marginBottom: 14 }}>
                  <div className="meta-line" style={{ marginBottom: 8 }}>
                    <strong>{wf.name}</strong>
                    <span aria-hidden="true">·</span>
                    <span className="mono">{wf.entityId}.{wf.stateField}</span>
                    <span aria-hidden="true">·</span>
                    <span>Initial: {wf.initialStateId}</span>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Transition</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Trigger Feature</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wf.transitions.map((t) => (
                        <tr key={t.id}>
                          <td className="mono">{t.id}</td>
                          <td>{t.fromStateId}</td>
                          <td>{t.toStateId}</td>
                          <td className="mono">{t.triggerId}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addWorkflow} className="form-row">
                  <label>
                    Workflow Name
                    <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="OrderApproval" value={newWfName} onChange={(e) => setNewWfName(e.target.value)} />
                  </label>
                  <label>
                    Entity
                    <select value={newWfEntity} onChange={(e) => setNewWfEntity(e.target.value)}>
                      {draft.entities.map((e) => (
                        <option key={e.name} value={e.name}>{e.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    State Field
                    <input required pattern="[A-Za-z_][A-Za-z0-9_]*" value={newWfField} onChange={(e) => setNewWfField(e.target.value)} />
                  </label>
                  <label>
                    Ordered States (last is terminal)
                    <input required value={newWfStates} onChange={(e) => setNewWfStates(e.target.value)} />
                  </label>
                  <div>
                    <button className="secondary">Add Workflow</button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'rules' && (
        <section className="surface">
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Validation Rules & Domain Invariants</h2>
          <table>
            <thead>
              <tr>
                <th>Rule ID</th>
                <th>Entity</th>
                <th>Kind</th>
                <th>Error Code</th>
                <th>Message</th>
                <th className="num-col">Examples</th>
              </tr>
            </thead>
            <tbody>
              {(draft.rules ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--text-muted)' }}>
                    No business validation rules declared yet.
                  </td>
                </tr>
              ) : (
                (draft.rules ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    <td>{r.entityId}</td>
                    <td className="mono">{r.kind}{r.operand !== undefined ? ` (${r.operand})` : ''}{r.isAsync ? ' · async' : ''}</td>
                    <td className="mono">{r.errorCode}</td>
                    <td>{r.message}</td>
                    <td className="num-col">{r.examples?.length ?? 0}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {canEdit && (
            <>
              <hr className="divider" />
              <form onSubmit={addRule} className="form-row">
                <label>
                  Rule ID
                  <input required placeholder="AMOUNT_MIN" value={newRuleId} onChange={(e) => setNewRuleId(e.target.value)} />
                </label>
                <label>
                  Entity
                  <select value={newRuleEntity} onChange={(e) => setNewRuleEntity(e.target.value)}>
                    {draft.entities.map((e) => (
                      <option key={e.name} value={e.name}>{e.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Field
                  <input placeholder="Amount" value={newRuleField} onChange={(e) => setNewRuleField(e.target.value)} />
                </label>
                <label>
                  Kind
                  <select value={newRuleKind} onChange={(e) => setNewRuleKind(e.target.value as RuleDef['kind'])}>
                    <option value="minimum">minimum</option>
                    <option value="maximum">maximum</option>
                    <option value="required">required</option>
                    <option value="custom">custom</option>
                  </select>
                </label>
                <label>
                  Operand
                  <input type="number" value={newRuleOperand} onChange={(e) => setNewRuleOperand(e.target.value)} />
                </label>
                <label>
                  Error Code
                  <input required pattern="[A-Z][A-Z0-9_]*" placeholder="AMOUNT_MIN" value={newRuleCode} onChange={(e) => setNewRuleCode(e.target.value)} />
                </label>
                <label>
                  Message
                  <input required placeholder="Value must be non-negative" value={newRuleMsg} onChange={(e) => setNewRuleMsg(e.target.value)} />
                </label>
                <div>
                  <button>Add Rule</button>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      {tab === 'permissions' && (
        <div className="grid-2">
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Declared Roles</h2>
            <table>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Inherits From</th>
                </tr>
              </thead>
              <tbody>
                {(draft.roles ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={2} style={{ color: 'var(--text-muted)' }}>No manifest roles declared.</td>
                  </tr>
                ) : (
                  (draft.roles ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.id}</td>
                      <td>{r.parents?.join(', ') || 'None'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addRole} className="form-row">
                  <label>
                    Role ID
                    <input required pattern="[A-Za-z_][A-Za-z0-9_]*" placeholder="SalesManager" value={newRoleId} onChange={(e) => setNewRoleId(e.target.value)} />
                  </label>
                  <div>
                    <button className="secondary">Add Role</button>
                  </div>
                </form>
              </>
            )}
          </section>

          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Feature Permission Grants</h2>
            <table>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Feature</th>
                  <th>Action</th>
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                {(draft.grants ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: 'var(--text-muted)' }}>No grants declared.</td>
                  </tr>
                ) : (
                  (draft.grants ?? []).map((g, idx) => (
                    <tr key={idx}>
                      <td className="mono">{g.roleId}</td>
                      <td className="mono">{g.featureId}</td>
                      <td>{g.action}</td>
                      <td className="mono">{g.scopeKind}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {canEdit && (
              <>
                <hr className="divider" />
                <form onSubmit={addGrant} className="form-row">
                  <label>
                    Role
                    <select value={newGrantRole} onChange={(e) => setNewGrantRole(e.target.value)}>
                      {(draft.roles ?? [{ id: 'Editor' }, { id: 'Viewer' }]).map((r) => (
                        <option key={r.id} value={r.id}>{r.id}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Feature ID
                    <input required placeholder="CRM.LEAD.QUALIFY" value={newGrantFeature} onChange={(e) => setNewGrantFeature(e.target.value)} />
                  </label>
                  <label>
                    Action
                    <select value={newGrantAction} onChange={(e) => setNewGrantAction(e.target.value as 'List' | 'Read' | 'Create' | 'Update' | 'Delete' | 'Execute')}>
                      <option value="List">List</option>
                      <option value="Read">Read</option>
                      <option value="Create">Create</option>
                      <option value="Update">Update</option>
                      <option value="Delete">Delete</option>
                      <option value="Execute">Execute</option>
                    </select>
                  </label>
                  <label>
                    Scope
                    <select value={newGrantScope} onChange={(e) => setNewGrantScope(e.target.value as 'global' | 'workspace' | 'owner')}>
                      <option value="workspace">workspace</option>
                      <option value="owner">owner</option>
                      <option value="global">global</option>
                    </select>
                  </label>
                  <div>
                    <button className="secondary">Add Grant</button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'json' && (
        <section className="surface">
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Canonical Manifest JSON</h2>
          <textarea
            aria-label="Canonical Manifest JSON"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            readOnly={!canEdit}
            className="mono"
            style={{ minHeight: 420, fontSize: 12, lineHeight: 1.5 }}
          />
        </section>
      )}
    </div>
  );
}
