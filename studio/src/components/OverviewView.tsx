import React, { useEffect, useState } from 'react';
import {
  createProject,
  createUser,
  deleteUser,
  exportProjectZip,
  getProjectSourceTree,
  listArchitectureProfiles,
  listUsers,
  triggerBlobDownload,
  updateProjectProfile,
  updateProjectRepository,
  updateProjectSettings,
  updateUserRole,
} from '../session-api';
import type {
  ArchitectureProfile,
  FileOwnership,
  ManifestBundle,
  Project,
  ProjectSettings,
  Session,
  SourceTreeEntry,
  WorkspaceUser,
} from '../session-api';

interface OverviewViewProps {
  session: Session;
  projects: Project[];
  selectedProjectId: string;
  bundle: ManifestBundle | null;
  loadingProjects: boolean;
  errorProjects: string;
  onSelectProject: (id: string) => void;
  onRefreshProjects: () => void;
  onRefreshBundle: () => void;
  onSignOut: () => void;
  onOpenSection: (section: 'schema' | 'visuals' | 'codegen' | 'tests') => void;
}

export function OverviewView({
  session,
  projects,
  selectedProjectId,
  bundle,
  loadingProjects,
  errorProjects,
  onSelectProject,
  onRefreshProjects,
  onRefreshBundle,
  onSignOut,
  onOpenSection,
}: OverviewViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const isAdmin = session.role.toLowerCase() === 'admin';

  const [search, setSearch] = useState('');
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const [settingsDraft, setSettingsDraft] = useState<ProjectSettings>(
    bundle?.project.settings ?? {
      databaseProvider: 'PostgreSQL',
      buildConfiguration: 'Debug',
      generateBackend: true,
      generateFrontend: true,
    }
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState('');

  const [profiles, setProfiles] = useState<ArchitectureProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState(bundle?.profile.id ?? '');
  const [repoInput, setRepoInput] = useState(bundle?.repositorySlug ?? '');
  const [bindingMessage, setBindingMessage] = useState('');
  const [savingBinding, setSavingBinding] = useState(false);

  const [sourceTree, setSourceTree] = useState<SourceTreeEntry[]>([]);
  const [treeFilter, setTreeFilter] = useState<'all' | FileOwnership>('all');
  const [exportingZip, setExportingZip] = useState(false);

  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [usersError, setUsersError] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'Viewer' | 'Editor' | 'Admin'>('Editor');
  const [userActionBusy, setUserActionBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    listArchitectureProfiles(session.token, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setProfiles(rows);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [session.token]);

  useEffect(() => {
    if (bundle) {
      if (bundle.project.settings) setSettingsDraft(bundle.project.settings);
      setSelectedProfileId(bundle.profile.id);
      setRepoInput(bundle.repositorySlug);
      setSettingsMessage('');
      setBindingMessage('');
      const ctrl = new AbortController();
      getProjectSourceTree(session.token, bundle.project.id, ctrl.signal)
        .then((res) => {
          if (!ctrl.signal.aborted) setSourceTree(res.entries);
        })
        .catch(() => {});
      return () => ctrl.abort();
    } else {
      setSourceTree([]);
    }
  }, [bundle, session.token]);

  useEffect(() => {
    if (!isAdmin) return;
    const ctrl = new AbortController();
    listUsers(session.token, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setUsers(rows);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setUsersError(String(err));
      });
    return () => ctrl.abort();
  }, [isAdmin, session.token]);

  const filteredProjects = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
  });

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || creating) return;
    setCreating(true);
    setCreateError('');
    try {
      const created = await createProject(session.token, {
        slug: slug.trim().toLowerCase(),
        name: name.trim(),
        description: description.trim(),
      });
      setSlug('');
      setName('');
      setDescription('');
      onRefreshProjects();
      onSelectProject(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !selectedProjectId || savingSettings) return;
    setSavingSettings(true);
    setSettingsMessage('');
    try {
      await updateProjectSettings(session.token, selectedProjectId, settingsDraft);
      setSettingsMessage('Project generation settings saved.');
      onRefreshProjects();
      onRefreshBundle();
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveBinding(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !selectedProjectId || savingBinding) return;
    setSavingBinding(true);
    setBindingMessage('');
    try {
      if (repoInput.trim()) {
        await updateProjectRepository(session.token, selectedProjectId, repoInput.trim());
      }
      if (selectedProfileId) {
        await updateProjectProfile(session.token, selectedProjectId, selectedProfileId);
      }
      setBindingMessage('Repository binding and architecture profile updated.');
      onRefreshBundle();
    } catch (err) {
      setBindingMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingBinding(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || userActionBusy) return;
    setUserActionBusy(true);
    setUsersError('');
    try {
      await createUser(session.token, { username: newUsername.trim(), password: newPassword, role: newRole });
      setNewUsername('');
      setNewPassword('');
      setUsers(await listUsers(session.token));
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : String(err));
    } finally {
      setUserActionBusy(false);
    }
  }

  async function handleRoleChange(userId: string, role: 'Viewer' | 'Editor' | 'Admin') {
    if (!isAdmin || userActionBusy) return;
    setUserActionBusy(true);
    setUsersError('');
    try {
      await updateUserRole(session.token, userId, role);
      setUsers(await listUsers(session.token));
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : String(err));
    } finally {
      setUserActionBusy(false);
    }
  }

  async function handleDeleteUser(userId: string) {
    if (!isAdmin || userActionBusy) return;
    setUserActionBusy(true);
    setUsersError('');
    try {
      await deleteUser(session.token, userId);
      setUsers(await listUsers(session.token));
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : String(err));
    } finally {
      setUserActionBusy(false);
    }
  }

  async function handleExportProjectZip() {
    if (!bundle || exportingZip) return;
    setExportingZip(true);
    try {
      const blob = await exportProjectZip(session.token, bundle.project.id);
      triggerBlobDownload(blob, `${bundle.project.id}-standalone-app.zip`);
      setBindingMessage(`Exported standalone application archive: ${bundle.project.id}-standalone-app.zip`);
    } catch (err) {
      setBindingMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingZip(false);
    }
  }

  const manifest = bundle?.manifest;
  const activeProfilePreview = profiles.find((p) => p.id === selectedProfileId) ?? bundle?.profile;
  const filteredTree = sourceTree.filter((entry) => treeFilter === 'all' || entry.ownership === treeFilter);

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Workspace Projects</h1>
          <div className="meta-line">
            <span className="mono">{session.workspaceId}</span>
            <span aria-hidden="true">·</span>
            <span>Role: {session.role}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{projects.length} projects</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input
            type="search"
            placeholder="Filter projects..."
            aria-label="Filter projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 220 }}
          />
          <button className="secondary" onClick={onRefreshProjects} disabled={loadingProjects}>
            Refresh
          </button>
        </div>
      </div>

      {bundle && (
        <div className="kpi-strip">
          <div className="kpi-cell">
            <div className="kpi-label">Active Project</div>
            <div className="kpi-value">{bundle.project.name}</div>
          </div>
          <div className="kpi-cell">
            <div className="kpi-label">Entities</div>
            <div className="kpi-value tabular">{manifest?.entities.length ?? 0}</div>
          </div>
          <div className="kpi-cell">
            <div className="kpi-label">Features & Workflows</div>
            <div className="kpi-value tabular">
              {(manifest?.features?.length ?? 0)} / {(manifest?.workflows?.length ?? 0)}
            </div>
          </div>
          <div className="kpi-cell">
            <div className="kpi-label">Validation</div>
            <div className={`kpi-value ${bundle.validation.valid ? 'status-pass' : 'status-fail'}`}>
              {bundle.validation.valid ? 'Valid' : `${bundle.validation.errors.length} Errors`}
            </div>
          </div>
        </div>
      )}

      {errorProjects && <p role="alert" className="error-text">{errorProjects}</p>}

      {loadingProjects ? (
        <div className="surface">Loading workspace projects...</div>
      ) : filteredProjects.length === 0 ? (
        <div className="surface">
          <p style={{ marginTop: 0 }}>No matching projects in this workspace.</p>
          {search && (
            <button className="secondary" onClick={() => setSearch('')}>
              Clear Filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid-3">
          {filteredProjects.map((project) => {
            const selected = project.id === selectedProjectId;
            return (
              <article
                key={project.id}
                className={`project-card ${selected ? 'selected' : ''}`}
                onClick={() => onSelectProject(project.id)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <h2>{project.name}</h2>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
                    {project.id}
                  </span>
                </div>
                <p>{project.description || 'Business manifest ready for schema editing and code generation.'}</p>
                <div className="meta-line" style={{ marginTop: 4 }}>
                  <span className="tabular">{project.entityCount} entities</span>
                  <span aria-hidden="true">·</span>
                  <span>{project.settings?.databaseProvider ?? 'PostgreSQL'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected ? 'Active' : 'Select'}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {bundle && (
        <div className="surface">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                Active Model: {bundle.project.name}
              </h2>
              <div className="meta-line">
                <span>Profile: {bundle.profile.id}@{bundle.profile.version}</span>
                <span aria-hidden="true">·</span>
                <span className="mono">IR {bundle.ir.irDigest.slice(0, 12)}</span>
                <span aria-hidden="true">·</span>
                <span>Repo: {bundle.repositorySlug}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="secondary" onClick={() => onOpenSection('schema')}>
                Open Schema Designer
              </button>
              <button className="secondary" onClick={() => onOpenSection('visuals')}>
                View ERD & Graphs
              </button>
              <button className="secondary" onClick={() => onOpenSection('codegen')}>
                Inspect Generated Code
              </button>
              <button className="secondary" disabled={exportingZip} onClick={handleExportProjectZip}>
                {exportingZip ? 'Packaging...' : 'Export App (.zip)'}
              </button>
              <button onClick={() => onOpenSection('tests')}>
                Run Acceptance Suite
              </button>
            </div>
          </div>

          {activeProfilePreview && (
            <div className="arch-dimensions-grid">
              <div>
                <div className="kpi-label">Deployment Topology</div>
                <div className="mono" style={{ fontWeight: 600 }}>{activeProfilePreview.deploymentTopology}</div>
              </div>
              <div>
                <div className="kpi-label">Backend Architecture</div>
                <div className="mono" style={{ fontWeight: 600 }}>{activeProfilePreview.applicationArchitecture}</div>
              </div>
              <div>
                <div className="kpi-label">Code Organization</div>
                <div className="mono" style={{ fontWeight: 600 }}>{activeProfilePreview.codeOrganization}</div>
              </div>
              <div>
                <div className="kpi-label">Domain Modeling</div>
                <div className="mono" style={{ fontWeight: 600 }}>{activeProfilePreview.domainModel}</div>
              </div>
            </div>
          )}

          {canEdit && (
            <>
              <hr className="divider" />
              <form onSubmit={handleSaveBinding} className="form-row">
                <label>
                  Target GitHub Repository (owner/repo)
                  <input
                    required
                    pattern="[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                  />
                </label>
                <label>
                  Architecture Profile
                  <select value={selectedProfileId} onChange={(e) => setSelectedProfileId(e.target.value)}>
                    {(profiles.length ? profiles : [bundle.profile]).map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.id}@{prof.version} ({prof.applicationArchitecture} · {prof.codeOrganization})
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <button className="secondary" disabled={savingBinding}>
                    {savingBinding ? 'Saving...' : 'Bind Repo & Profile'}
                  </button>
                </div>
              </form>
              {bindingMessage && <p className="success-text" style={{ marginTop: 8 }}>{bindingMessage}</p>}
            </>
          )}

          {sourceTree.length > 0 && (
            <>
              <hr className="divider" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14 }}>Source Structure Preview ({filteredTree.length} files)</h3>
                  <div className="meta-line">
                    <span>Template layout & file ownership boundaries prior to export</span>
                  </div>
                </div>
                <div className="segmented">
                  <button type="button" className={treeFilter === 'all' ? 'active' : ''} onClick={() => setTreeFilter('all')}>
                    All ({sourceTree.length})
                  </button>
                  <button type="button" className={treeFilter === 'generated' ? 'active' : ''} onClick={() => setTreeFilter('generated')}>
                    Generated
                  </button>
                  <button type="button" className={treeFilter === 'custom-owned' ? 'active' : ''} onClick={() => setTreeFilter('custom-owned')}>
                    Custom-Owned
                  </button>
                  <button type="button" className={treeFilter === 'scaffold' ? 'active' : ''} onClick={() => setTreeFilter('scaffold')}>
                    Scaffold
                  </button>
                </div>
              </div>
              <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border-hairline)', borderRadius: 8 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Relative Path</th>
                      <th>Layer</th>
                      <th>Ownership</th>
                      <th>Purpose</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTree.map((entry) => (
                      <tr key={entry.path}>
                        <td className="mono" style={{ fontSize: 12 }}>{entry.path}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{entry.layer}</td>
                        <td className={`ownership-text ownership-${entry.ownership}`}>{entry.ownership}</td>
                        <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{entry.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <div className="grid-2">
        {canEdit && (
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Create Project</h2>
            <form onSubmit={handleCreateProject} className="form-grid">
              <div className="form-row">
                <label>
                  Slug
                  <input
                    required
                    pattern="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
                    maxLength={63}
                    placeholder="sales-order"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                </label>
                <label>
                  Display Name
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder="Sales Order"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Description
                <textarea
                  maxLength={500}
                  placeholder="Domain model description..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              {createError && <p role="alert" className="error-text">{createError}</p>}
              <div>
                <button disabled={creating}>{creating ? 'Creating...' : 'Create Project'}</button>
              </div>
            </form>
          </section>
        )}

        {bundle && canEdit && (
          <section className="surface">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Generation Settings ({bundle.project.id})</h2>
            <form onSubmit={handleSaveSettings} className="form-grid">
              <div className="form-row">
                <label>
                  Database Provider
                  <select
                    value={settingsDraft.databaseProvider}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({
                        ...s,
                        databaseProvider: e.target.value as ProjectSettings['databaseProvider'],
                      }))
                    }
                  >
                    <option value="PostgreSQL">PostgreSQL</option>
                    <option value="SqlServer">SqlServer</option>
                    <option value="SQLite">SQLite</option>
                  </select>
                </label>
                <label>
                  Build Configuration
                  <select
                    value={settingsDraft.buildConfiguration}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({
                        ...s,
                        buildConfiguration: e.target.value as ProjectSettings['buildConfiguration'],
                      }))
                    }
                  >
                    <option value="Debug">Debug</option>
                    <option value="Release">Release</option>
                  </select>
                </label>
              </div>
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={settingsDraft.generateBackend}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, generateBackend: e.target.checked }))}
                  />
                  Generate .NET Backend
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={settingsDraft.generateFrontend}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, generateFrontend: e.target.checked }))}
                  />
                  Generate React / Refine Frontend
                </label>
              </div>
              {settingsMessage && <p className="success-text">{settingsMessage}</p>}
              <div>
                <button disabled={savingSettings}>{savingSettings ? 'Saving...' : 'Save Settings'}</button>
              </div>
            </form>
          </section>
        )}
      </div>

      {isAdmin && (
        <section className="surface">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>Workspace Members & Roles</h2>
              <div className="meta-line">RBAC policies enforce Viewer, Editor, and Admin scope across projects and jobs.</div>
            </div>
            <button className="secondary" onClick={onSignOut}>
              Switch Account
            </button>
          </div>

          {usersError && <p role="alert" className="error-text" style={{ marginBottom: 12 }}>{usersError}</p>}

          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>Created</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="mono">{u.userName}</td>
                  <td>
                    <select
                      aria-label={`Role for ${u.userName}`}
                      value={u.role}
                      disabled={userActionBusy || u.id === session.userId}
                      onChange={(e) => handleRoleChange(u.id, e.target.value as 'Viewer' | 'Editor' | 'Admin')}
                      style={{ width: 130 }}
                    >
                      <option value="Viewer">Viewer</option>
                      <option value="Editor">Editor</option>
                      <option value="Admin">Admin</option>
                    </select>
                  </td>
                  <td className={u.isActive ? 'status-pass' : 'status-fail'}>{u.isActive ? 'Active' : 'Revoked'}</td>
                  <td className="mono">{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="danger"
                      disabled={userActionBusy || u.id === session.userId}
                      onClick={() => handleDeleteUser(u.id)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <hr className="divider" />

          <form onSubmit={handleCreateUser} className="form-row">
            <label>
              New Username
              <input
                required
                minLength={2}
                maxLength={64}
                pattern="[a-zA-Z0-9_-]+"
                placeholder="editor_dev"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                minLength={6}
                placeholder="Minimum 6 chars"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <label>
              Role
              <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'Viewer' | 'Editor' | 'Admin')}>
                <option value="Viewer">Viewer</option>
                <option value="Editor">Editor</option>
                <option value="Admin">Admin</option>
              </select>
            </label>
            <div>
              <button disabled={userActionBusy}>{userActionBusy ? 'Adding...' : 'Add Member'}</button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
