import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, getProjectManifest, listProjects, login } from './session-api';
import type { ManifestBundle, Project, Session } from './session-api';
import { OverviewView } from './components/OverviewView';
import { SchemaStudioView } from './components/SchemaStudioView';
import { VisualizationView } from './components/VisualizationView';
import { CodegenDatabaseView } from './components/CodegenDatabaseView';
import { FlowBuilderView } from './components/FlowBuilderView';
import { PackagingView } from './components/PackagingView';
import { TestPublishView } from './components/TestPublishView';
import './style.css';

type SectionId = 'overview' | 'schema' | 'flow' | 'visuals' | 'codegen' | 'packaging' | 'tests';

function SignIn({ onLogin }: { onLogin: (session: Session) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const session = await login(username.trim(), password, controller.signal);
      if (!controller.signal.aborted) onLogin(session);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof ApiError && err.status === 401
            ? 'Invalid username or password.'
            : 'Unable to sign in: ' + String(err)
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        setPassword('');
      }
      request.current = null;
    }
  }

  return (
    <div className="auth-shell">
      <header className="topbar">
        <div className="brand-mark">BusinessForge</div>
        <div className="topbar-nav">
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Scoped Workspace Studio</span>
        </div>
        <div className="topbar-actions" />
      </header>
      <main className="login-wrap">
        <section className="surface">
          <h1 style={{ margin: '0 0 6px', fontSize: 22 }}>Sign in to Studio</h1>
          <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)' }}>
            Access workspace projects, schema editors, code generation, and verification gates.
          </p>
          <form onSubmit={submit} className="form-grid">
            <label>
              Username
              <input
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && <p role="alert" className="error-text">{error}</p>}
            <button disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
          </form>
        </section>
      </main>
      <footer className="studio-footer">
        <span>BusinessForge Studio</span>
        <span>Workspace-isolated control plane</span>
      </footer>
    </div>
  );
}

function StudioWorkspace({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [section, setSection] = useState<SectionId>('overview');
  const [codegenTab, setCodegenTab] = useState<string | undefined>(undefined);
  const [codegenLine, setCodegenLine] = useState<number | undefined>(undefined);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [bundle, setBundle] = useState<ManifestBundle | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [errorProjects, setErrorProjects] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [bundleTick, setBundleTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingProjects(true);
    setErrorProjects('');
    listProjects(session.token, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return;
        setProjects(rows);
        setSelectedProjectId((current) => {
          if (current && rows.some((r) => r.id === current)) return current;
          return rows[0]?.id ?? '';
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onSignOut();
        else setErrorProjects(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProjects(false);
      });
    return () => controller.abort();
  }, [session.token, refreshTick, onSignOut]);

  useEffect(() => {
    if (!selectedProjectId) {
      setBundle(null);
      return;
    }
    const controller = new AbortController();
    getProjectManifest(session.token, selectedProjectId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setBundle(data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onSignOut();
      });
    return () => controller.abort();
  }, [selectedProjectId, session.token, bundleTick, onSignOut]);

  const navItems: Array<{ id: SectionId; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'schema', label: 'Schema Studio' },
    { id: 'flow', label: 'Flow Builder' },
    { id: 'visuals', label: 'ERD & Graphs' },
    { id: 'codegen', label: 'Code & Database' },
    { id: 'packaging', label: 'Packaging' },
    { id: 'tests', label: 'Tests & Release' },
  ];

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand-mark">BusinessForge</div>
        <nav className="topbar-nav" aria-label="Primary sections">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`topbar-link ${section === item.id ? 'active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <button className="secondary" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>

      <div className="studio-body">
        <aside className="sidebar">
          <div>
            <div className="sidebar-group-title">Active Project</div>
            <select
              aria-label="Active Project"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="sidebar-group-title">Compiler Phases</div>
            <div className="sidebar-nav">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  className={`sidebar-item ${section === item.id ? 'active' : ''}`}
                  onClick={() => setSection(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="sidebar-meta">
            <span>Role: {session.role}</span>
            <span className="mono" style={{ overflowWrap: 'anywhere' }}>
              Workspace {session.workspaceId.slice(0, 8)}
            </span>
          </div>
        </aside>

        <main className="main-viewport">
          {section === 'overview' && (
            <OverviewView
              session={session}
              projects={projects}
              selectedProjectId={selectedProjectId}
              bundle={bundle}
              loadingProjects={loadingProjects}
              errorProjects={errorProjects}
              onSelectProject={setSelectedProjectId}
              onRefreshProjects={() => setRefreshTick((n) => n + 1)}
              onRefreshBundle={() => setBundleTick((n) => n + 1)}
              onSignOut={onSignOut}
              onOpenSection={setSection}
            />
          )}
          {section === 'schema' && (
            <SchemaStudioView
              session={session}
              bundle={bundle}
              onSaved={() => {
                setRefreshTick((n) => n + 1);
                setBundleTick((n) => n + 1);
              }}
            />
          )}
          {section === 'flow' && (
            <FlowBuilderView
              session={session}
              bundle={bundle}
              onSaved={() => {
                setRefreshTick((n) => n + 1);
                setBundleTick((n) => n + 1);
              }}
              onJumpToCodegen={(tab) => {
                setCodegenTab(tab);
                setCodegenLine(undefined);
                setSection('codegen');
              }}
            />
          )}
          {section === 'visuals' && (
            <VisualizationView
              session={session}
              bundle={bundle}
              onJumpToCodegen={(tab, line) => {
                setCodegenTab(tab);
                setCodegenLine(line);
                setSection('codegen');
              }}
            />
          )}
          {section === 'codegen' && (
            <CodegenDatabaseView
              session={session}
              bundle={bundle}
              initialTab={codegenTab}
              initialLine={codegenLine}
              onSignOut={onSignOut}
            />
          )}
          {section === 'packaging' && (
            <PackagingView
              session={session}
              bundle={bundle}
              onRefreshBundle={() => {
                setRefreshTick((n) => n + 1);
                setBundleTick((n) => n + 1);
              }}
              onOpenSection={(target) => setSection(target)}
            />
          )}
          {section === 'tests' && (
            <TestPublishView
              session={session}
              bundle={bundle}
              onRefreshBundle={() => {
                setRefreshTick((n) => n + 1);
                setBundleTick((n) => n + 1);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const signOut = useCallback(() => setSession(null), []);
  return session ? <StudioWorkspace session={session} onSignOut={signOut} /> : <SignIn onLogin={setSession} />;
}

// Chromium emits benign ResizeObserver loop notifications when React Flow updates
// viewport/container dimensions within a single frame during iframe resizes.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'error',
    (event) => {
      if (
        typeof event.message === 'string' &&
        (event.message.includes('ResizeObserver loop completed with undelivered notifications') ||
          event.message.includes('ResizeObserver loop limit exceeded'))
      ) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
