import React, { useEffect, useState } from 'react';
import {
  callMcpJsonRpc,
  exportProjectZip,
  getCodegenBundle,
  getProjectDiff,
  getPublicationPreview,
  listMcpTools,
  listRevisions,
  publishToMain,
  restoreRevision,
  runProjectTestProfile,
  runSimulation,
  triggerBlobDownload,
} from '../session-api';
import type {
  DiffResponse,
  GateReport,
  ManifestBundle,
  McpToolsResponse,
  ProjectRevision,
  PublicationPreview,
  Session,
  SimulationResponse,
  TestProfileName,
} from '../session-api';

interface TestPublishViewProps {
  session: Session;
  bundle: ManifestBundle | null;
  onRefreshBundle: () => void;
}

export function TestPublishView({ session, bundle, onRefreshBundle }: TestPublishViewProps) {
  const canEdit = ['admin', 'editor'].includes(session.role.toLowerCase());
  const [sim, setSim] = useState<SimulationResponse | null>(null);
  const [revisions, setRevisions] = useState<ProjectRevision[]>([]);
  const [diff, setDiff] = useState<DiffResponse | null>(null);
  const [fromRevId, setFromRevId] = useState('');
  const [toRevId, setToRevId] = useState('');
  const [pub, setPub] = useState<PublicationPreview | null>(null);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishMessage, setPublishMessage] = useState('');
  const [migrationApproved, setMigrationApproved] = useState(false);
  const [testProfile, setTestProfile] = useState<'nunit' | 'integration' | 'playwright'>('nunit');
  const [runnerProfile, setRunnerProfile] = useState<TestProfileName>('unit');
  const [gateReport, setGateReport] = useState<GateReport | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [nunitCode, setNunitCode] = useState('');
  const [integrationCode, setIntegrationCode] = useState('');
  const [playwrightCode, setPlaywrightCode] = useState('');
  const [mcpMeta, setMcpMeta] = useState<McpToolsResponse | null>(null);
  const [selectedMcpTool, setSelectedMcpTool] = useState('businessforge.validate_manifest');
  const [mcpArgsText, setMcpArgsText] = useState('{}');
  const [mcpResult, setMcpResult] = useState('');
  const [mcpBusy, setMcpBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [error, setError] = useState('');

  // Interactive simulator state
  const [selectedRuleId, setSelectedRuleId] = useState('');
  const [ruleInput, setRuleInput] = useState('');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const [wfTrigger, setWfTrigger] = useState('');
  const [wfState, setWfState] = useState('');

  useEffect(() => {
    if (!bundle) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    setPub(null);
    setMigrationApproved(false);
    setPublishMessage('');

    const rules = bundle.manifest.rules ?? [];
    setSelectedRuleId(rules[0]?.id ?? '');
    setRuleInput(rules[0]?.examples?.[0] ? String(rules[0].examples[0].given) : '-1');

    const wfs = bundle.manifest.workflows ?? [];
    setSelectedWorkflowId(wfs[0]?.id ?? '');
    setWfState(wfs[0]?.initialStateId ?? '');
    setWfTrigger(wfs[0]?.transitions[0]?.triggerId ?? '');

    Promise.all([
      runSimulation(session.token, bundle.project.id, {}, ctrl.signal),
      listRevisions(session.token, bundle.project.id, ctrl.signal),
      getProjectDiff(session.token, bundle.project.id, undefined, undefined, ctrl.signal),
      getCodegenBundle(session.token, bundle.project.id, ctrl.signal),
      listMcpTools(session.token, ctrl.signal),
    ])
      .then(([simRes, revList, diffRes, cg, mcp]) => {
        if (!ctrl.signal.aborted) {
          setSim(simRes);
          setRevisions(revList);
          setFromRevId(diffRes.fromRevision.id);
          setToRevId(diffRes.toRevision.id);
          setDiff(diffRes);
          setNunitCode(cg.artifacts.nunitTests);
          setIntegrationCode(cg.artifacts.integrationTests);
          setPlaywrightCode(cg.artifacts.playwrightTests);
          setMcpMeta(mcp);
          setMcpArgsText(JSON.stringify({ projectId: bundle.project.id }, null, 2));
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [bundle, session.token]);

  if (!bundle) {
    return <div className="surface">Select a project from Overview to run rule simulations, review diffs, and check release readiness.</div>;
  }

  const workflows = bundle.manifest.workflows ?? [];
  const rules = bundle.manifest.rules ?? [];

  async function handleSimulateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRuleId) return;
    setError('');
    try {
      const parsedGiven = ruleInput === '' ? '' : !Number.isNaN(Number(ruleInput)) ? Number(ruleInput) : ruleInput;
      const res = await runSimulation(session.token, bundle!.project.id, {
        ruleId: selectedRuleId,
        given: parsedGiven,
      });
      setSim(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const activeWorkflow = workflows.find((w) => w.id === selectedWorkflowId) ?? workflows[0];

  async function handleSimulateWorkflow(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkflow) return;
    setError('');
    try {
      const res = await runSimulation(session.token, bundle!.project.id, {
        workflowId: activeWorkflow.id,
        currentStateId: wfState,
        triggerId: wfTrigger,
      });
      setSim(res);
      if (res.customWorkflowResult?.allowed) {
        setWfState(res.customWorkflowResult.nextStateId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePublicationPreview() {
    if (!canEdit) return;
    setError('');
    setPublishMessage('');
    setMigrationApproved(false);
    try {
      setPub(await getPublicationPreview(session.token, bundle!.project.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePublishFastForward() {
    if (!canEdit || !pub || publishBusy) return;
    setPublishBusy(true);
    setError('');
    setPublishMessage('');
    try {
      const res = await publishToMain(
        session.token,
        bundle!.project.id,
        pub.remoteMainSha,
        migrationApproved,
        migrationApproved ? pub.migrationDiff?.upSqlSha256 : undefined
      );
      setPublishMessage(
        `Fast-forward pushed ${res.entry.commitSha} to ${res.repositorySlug}@main (base ${res.entry.baseSha}).`
      );
      onRefreshBundle();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleCompareRevisions(nextFrom: string, nextTo: string) {
    setFromRevId(nextFrom);
    setToRevId(nextTo);
    setError('');
    try {
      setDiff(await getProjectDiff(session.token, bundle!.project.id, nextFrom, nextTo));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRestoreRevision(revNumber: number) {
    if (!canEdit) return;
    setError('');
    try {
      await restoreRevision(session.token, bundle!.project.id, revNumber);
      setPublishMessage(`Restored project snapshot from revision #${revNumber}.`);
      onRefreshBundle();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleExportZip() {
    if (!bundle || exportingZip) return;
    setExportingZip(true);
    setError('');
    try {
      const blob = await exportProjectZip(session.token, bundle.project.id);
      triggerBlobDownload(blob, `${bundle.project.id}-standalone-app.zip`);
      setPublishMessage(`Exported standalone application archive: ${bundle.project.id}-standalone-app.zip`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingZip(false);
    }
  }

  return (
    <div className="section-stack">
      <div className="page-header">
        <div>
          <h1>Test Engine, Revisions & Release Gate</h1>
          <div className="meta-line">
            <span>Project: {bundle.project.name}</span>
            <span aria-hidden="true">·</span>
            <span className="mono">main@{bundle.remoteMainSha}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{revisions.length} revisions</span>
            {sim && (
              <>
                <span aria-hidden="true">·</span>
                <span className={sim.suite.allPassed ? 'status-pass' : 'status-fail'}>
                  {sim.suite.passedTests}/{sim.suite.totalTests} Acceptance Checks Passed
                </span>
              </>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="secondary" disabled={exportingZip} onClick={handleExportZip}>
            {exportingZip ? 'Packaging...' : 'Export Standalone App (.zip)'}
          </button>
          {canEdit && (
            <button onClick={handlePublicationPreview}>
              Run Release Quality Gate
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="error-text">{error}</p>}
      {publishMessage && <p role="status" className="success-text">{publishMessage}</p>}

      {pub && (
        <section className="surface">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                Publication Receipt ({pub.repositorySlug} → {pub.targetBranch})
              </h2>
              <div className="meta-line">
                <span>Mode: {pub.publicationMode}</span>
                <span aria-hidden="true">·</span>
                <span className="mono">Remote main: {pub.remoteMainSha}</span>
                <span aria-hidden="true">·</span>
                <span className="mono">Candidate SHA: {pub.candidateSha}</span>
                <span aria-hidden="true">·</span>
                <span className={pub.readyToPublish ? 'status-pass' : 'status-fail'}>
                  {pub.readyToPublish ? 'Gate Passed (Ready to Publish)' : 'Gate Blocked'}
                </span>
              </div>
            </div>
            {canEdit && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                {(pub.migrationDiff?.requiresApproval || diff?.overallSafety === 'Destructive') && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto' }}
                      checked={migrationApproved}
                      onChange={(e) => setMigrationApproved(e.target.checked)}
                    />
                    Approve Destructive Migration
                    {pub.migrationDiff?.upSqlSha256 && (
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        ({pub.migrationDiff.upSqlSha256.slice(0, 10)})
                      </span>
                    )}
                  </label>
                )}
                <button
                  disabled={
                    publishBusy ||
                    !(
                      pub.readyToPublish ||
                      (Boolean(pub.migrationDiff?.requiresApproval || diff?.overallSafety === 'Destructive') &&
                        migrationApproved &&
                        pub.qualityGates
                          .filter((g) => g.gate !== 'Migration Safety Review')
                          .every((g) => g.passed))
                    )
                  }
                  onClick={handlePublishFastForward}
                >
                  {publishBusy ? 'Pushing main...' : 'Fast-Forward Push to main'}
                </button>
              </div>
            )}
          </div>
          <table>
            <thead>
              <tr>
                <th>Quality Gate</th>
                <th>Details</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {pub.qualityGates.map((g) => (
                <tr key={g.gate}>
                  <td>{g.gate}</td>
                  <td className="mono">{g.detail}</td>
                  <td className={g.passed ? 'status-pass' : 'status-fail'}>{g.passed ? 'Pass' : 'Fail'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {loading ? (
        <div className="surface">Running acceptance suite and diff engine...</div>
      ) : (
        <>
          {sim && (
            <div className="grid-2">
              <section className="surface">
                <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Rule Simulation & Acceptance Examples</h2>
                {sim.suite.ruleResults.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>No validation rules with examples defined yet.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Rule</th>
                        <th>Kind</th>
                        <th className="num-col">Passed</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sim.suite.ruleResults.map((r) => (
                        <tr key={r.ruleId}>
                          <td className="mono">{r.ruleId}</td>
                          <td>{r.kind}{r.isAsync ? ' · async' : ''}</td>
                          <td className="num-col">{r.passedCount}/{r.exampleCount}</td>
                          <td className={r.passed ? 'status-pass' : 'status-fail'}>{r.passed ? 'Pass' : 'Fail'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {rules.length > 0 && (
                  <>
                    <hr className="divider" />
                    <form onSubmit={handleSimulateRule} className="form-row">
                      <label>
                        Rule
                        <select value={selectedRuleId} onChange={(e) => setSelectedRuleId(e.target.value)}>
                          {rules.map((r) => (
                            <option key={r.id} value={r.id}>{r.id}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Input Value
                        <input value={ruleInput} onChange={(e) => setRuleInput(e.target.value)} placeholder="e.g. -1 or 100" />
                      </label>
                      <div>
                        <button className="secondary">Simulate Rule</button>
                      </div>
                    </form>
                    {sim.customRuleResult && (
                      <p className={sim.customRuleResult.valid ? 'success-text' : 'error-text'} style={{ marginTop: 10 }}>
                        {sim.customRuleResult.ruleId}({String(sim.customRuleResult.given)}):{' '}
                        {sim.customRuleResult.valid
                          ? 'Valid'
                          : `Rejected [${sim.customRuleResult.errorCode}] ${sim.customRuleResult.message}`}
                      </p>
                    )}
                  </>
                )}
              </section>

              <section className="surface">
                <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Workflow State Transition Simulator</h2>
                {sim.suite.workflowResults.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>No workflow state machines declared for this project.</p>
                ) : (
                  <>
                    <table>
                      <thead>
                        <tr>
                          <th>Transition Check</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sim.suite.workflowResults.flatMap((w) =>
                          w.checks.map((c, idx) => (
                            <tr key={`${w.workflowId}-${idx}`}>
                              <td>{c.caseName}</td>
                              <td className={c.passed ? 'status-pass' : 'status-fail'}>{c.passed ? 'Pass' : 'Fail'}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>

                    {activeWorkflow && (
                      <>
                        <hr className="divider" />
                        <form onSubmit={handleSimulateWorkflow} className="form-row">
                          {workflows.length > 1 && (
                            <label>
                              Workflow
                              <select
                                value={activeWorkflow.id}
                                onChange={(e) => {
                                  const nextWf = workflows.find((w) => w.id === e.target.value);
                                  setSelectedWorkflowId(e.target.value);
                                  if (nextWf) {
                                    setWfState(nextWf.initialStateId);
                                    setWfTrigger(nextWf.transitions[0]?.triggerId ?? '');
                                  }
                                }}
                              >
                                {workflows.map((w) => (
                                  <option key={w.id} value={w.id}>{w.name}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <label>
                            Current State
                            <select value={wfState} onChange={(e) => setWfState(e.target.value)}>
                              {activeWorkflow.states.map((s) => (
                                <option key={s.id} value={s.id}>{s.id}{s.terminal ? ' (Terminal)' : ''}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Trigger
                            <select value={wfTrigger} onChange={(e) => setWfTrigger(e.target.value)}>
                              {activeWorkflow.transitions.map((t) => (
                                <option key={t.id} value={t.triggerId}>{t.triggerId}</option>
                              ))}
                            </select>
                          </label>
                          <div>
                            <button className="secondary">Step Transition</button>
                          </div>
                        </form>
                        {sim.customWorkflowResult && (
                          <p className={sim.customWorkflowResult.allowed ? 'success-text' : 'error-text'} style={{ marginTop: 10 }}>
                            {sim.customWorkflowResult.reason}
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {diff && (
            <section className="surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16 }}>Typed Revision Diff & Migration Safety Review</h2>
                  <div className="meta-line">
                    <span className="mono">
                      Rev #{diff.fromRevision.revisionNumber} → Rev #{diff.toRevision.revisionNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        diff.overallSafety === 'Safe'
                          ? 'status-pass'
                          : diff.overallSafety === 'Warning'
                          ? 'status-warn'
                          : 'status-fail'
                      }
                    >
                      Classification: {diff.overallSafety}
                    </span>
                  </div>
                </div>
                {revisions.length > 1 && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select
                      aria-label="Compare from revision"
                      value={fromRevId}
                      onChange={(e) => handleCompareRevisions(e.target.value, toRevId)}
                      style={{ width: 120 }}
                    >
                      {revisions.map((r) => (
                        <option key={r.id} value={r.id}>
                          From #{r.revisionNumber}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Compare to revision"
                      value={toRevId}
                      onChange={(e) => handleCompareRevisions(fromRevId, e.target.value)}
                      style={{ width: 120 }}
                    >
                      {revisions.map((r) => (
                        <option key={r.id} value={r.id}>
                          To #{r.revisionNumber}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {diff.changes.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
                  No structural changes between Rev #{diff.fromRevision.revisionNumber} and Rev #{diff.toRevision.revisionNumber}. Edit the schema in Designer to generate a revision diff.
                </p>
              ) : (
                <table style={{ marginBottom: 14 }}>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Change</th>
                      <th>Target</th>
                      <th>Detail</th>
                      <th>Safety</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.changes.map((c, idx) => (
                      <tr key={idx}>
                        <td>{c.category}</td>
                        <td className="mono">{c.kind}</td>
                        <td className="mono">{c.target}</td>
                        <td>{c.detail}</td>
                        <td className={c.safety === 'Safe' ? 'status-pass' : c.safety === 'Warning' ? 'status-warn' : 'status-fail'}>
                          {c.safety}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <pre className="code-block">{diff.upSql}</pre>
            </section>
          )}

          <div className="grid-2">
            <section className="surface">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Revision History & Restore</h2>
              <table>
                <thead>
                  <tr>
                    <th className="num-col">Rev</th>
                    <th>Summary</th>
                    <th>Author</th>
                    <th>Digest</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {revisions.map((r) => (
                    <tr key={r.id}>
                      <td className="num-col">#{r.revisionNumber}</td>
                      <td>{r.summary}</td>
                      <td className="mono">{r.createdBy}</td>
                      <td className="mono">{r.digest.slice(0, 12)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {canEdit && (
                          <button
                            className="secondary"
                            style={{ padding: '3px 9px', fontSize: 12 }}
                            onClick={() => handleRestoreRevision(r.revisionNumber)}
                          >
                            Restore
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Generated Test Suite ({testProfile})</h2>
                <div className="segmented">
                  <button className={testProfile === 'nunit' ? 'active' : ''} onClick={() => setTestProfile('nunit')}>
                    NUnit Domain
                  </button>
                  <button className={testProfile === 'integration' ? 'active' : ''} onClick={() => setTestProfile('integration')}>
                    PG Testcontainers
                  </button>
                  <button className={testProfile === 'playwright' ? 'active' : ''} onClick={() => setTestProfile('playwright')}>
                    Playwright E2E
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
                <select
                  aria-label="Test Gate Profile"
                  value={runnerProfile}
                  onChange={(e) => setRunnerProfile(e.target.value as TestProfileName)}
                  style={{ width: 170 }}
                >
                  <option value="unit">unit (usable offline)</option>
                  <option value="regression">regression</option>
                  <option value="integration">integration (Docker+PG)</option>
                  <option value="e2e">e2e (Playwright)</option>
                  <option value="release">release (full fail-closed)</option>
                </select>
                <button
                  type="button"
                  className="secondary"
                  disabled={gateBusy}
                  onClick={async () => {
                    if (!bundle) return;
                    setGateBusy(true);
                    setError('');
                    try {
                      setGateReport(await runProjectTestProfile(session.token, bundle.project.id, runnerProfile));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    } finally {
                      setGateBusy(false);
                    }
                  }}
                >
                  {gateBusy ? 'Running Gate...' : 'Run Profile Gate'}
                </button>
                {gateReport && (
                  <span className={gateReport.decision === 'Pass' ? 'status-pass' : 'status-fail'}>
                    Decision: {gateReport.decision} ({gateReport.summary.passedSuites}/{gateReport.summary.totalSuites} suites)
                  </span>
                )}
              </div>
              {gateReport && (
                <table style={{ marginBottom: 10 }}>
                  <thead>
                    <tr>
                      <th>Suite</th>
                      <th>Required</th>
                      <th>Status</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gateReport.outcomes.map((o) => (
                      <tr key={o.suiteId}>
                        <td className="mono">{o.suiteId}</td>
                        <td>{o.required ? 'Yes' : 'Optional'}</td>
                        <td className={o.status === 'Passed' ? 'status-pass' : o.status === 'Skipped' ? 'status-warn' : 'status-fail'}>
                          {o.status}
                        </td>
                        <td style={{ fontSize: 12 }}>{o.reason || `${o.passed} passed`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <pre className="code-block" style={{ maxHeight: 280 }}>
                {testProfile === 'nunit'
                  ? nunitCode
                  : testProfile === 'integration'
                  ? integrationCode
                  : playwrightCode}
              </pre>
            </section>
          </div>

          <div className="grid-2">
            <section className="surface">
              <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>GitHub Publication Audit History ({bundle.repositorySlug})</h2>
              {bundle.publicationHistory.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                  No pushes yet. Remote main baseline is at <span className="mono">{bundle.remoteMainSha}</span>. Run Release Quality Gate above to push fast-forward.
                </p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Commit SHA</th>
                      <th>Base SHA</th>
                      <th>Author</th>
                      <th>IR Digest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.publicationHistory.map((h) => (
                      <tr key={h.generationId}>
                        <td className="mono">{h.commitSha}</td>
                        <td className="mono">{h.baseSha}</td>
                        <td>{h.author}</td>
                        <td className="mono">{h.irDigest.slice(0, 12)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16 }}>
                    MCP Server & Tool Console ({mcpMeta?.protocolVersion ?? '2024-11-05'})
                  </h2>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
                    HTTP JSON-RPC: <span className="mono">{mcpMeta?.endpoint ?? '/api/mcp'}</span> · Stdio:{' '}
                    <span className="mono">{mcpMeta?.stdioCommand ?? 'npm run mcp'}</span>
                  </p>
                </div>
                <span className="badge">{mcpMeta?.tools.length ?? 0} tools · {mcpMeta?.resources?.length ?? 0} resources</span>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                <select
                  aria-label="MCP Tool"
                  value={selectedMcpTool}
                  onChange={(e) => {
                    const nextTool = e.target.value;
                    setSelectedMcpTool(nextTool);
                    const firstFlowId = bundle.manifest.flows?.[0]?.id ?? '';
                    const defaults: Record<string, Record<string, unknown>> = {
                      'businessforge.list_projects': {},
                      'businessforge.describe_project': { projectId: bundle.project.id },
                      'businessforge.validate_manifest': { projectId: bundle.project.id },
                      'businessforge.draft_flow': { projectId: bundle.project.id, prompt: 'lấy danh sách sản phẩm | xem chi tiết', persist: false },
                      'businessforge.simulate_flow': { projectId: bundle.project.id, flowId: firstFlowId, input: { page: 1, pageSize: 5 } },
                      'businessforge.emit_codegen': { projectId: bundle.project.id, artifactKey: 'openApiJson' },
                      'businessforge.package_preview': { projectId: bundle.project.id, includeContents: false },
                      'businessforge.create_job': { projectId: bundle.project.id, idempotencyKey: `mcp-${bundle.project.id}-1` },
                      'businessforge.get_job': { jobId: '00000000-0000-0000-0000-000000000000' },
                      'businessforge.run_tests': { projectId: bundle.project.id, profile: 'unit' },
                    };
                    setMcpArgsText(JSON.stringify(defaults[nextTool] ?? { projectId: bundle.project.id }, null, 2));
                  }}
                  style={{ flex: 1, minWidth: 220 }}
                >
                  {(mcpMeta?.tools ?? []).map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.requiredRole ?? 'Viewer'})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={mcpBusy}
                  onClick={async () => {
                    setMcpBusy(true);
                    setError('');
                    try {
                      const parsedArgs = JSON.parse(mcpArgsText || '{}') as Record<string, unknown>;
                      const rpcRes = await callMcpJsonRpc(session.token, 'tools/call', {
                        name: selectedMcpTool,
                        arguments: parsedArgs,
                      });
                      setMcpResult(JSON.stringify(rpcRes, null, 2));
                      if (selectedMcpTool === 'businessforge.draft_flow' && parsedArgs.persist) {
                        onRefreshBundle();
                      }
                      if (selectedMcpTool === 'businessforge.save_manifest') {
                        onRefreshBundle();
                      }
                    } catch (err) {
                      setMcpResult(err instanceof Error ? err.message : String(err));
                    } finally {
                      setMcpBusy(false);
                    }
                  }}
                >
                  {mcpBusy ? 'Calling...' : 'Execute MCP Tool'}
                </button>
              </div>

              <div style={{ marginBottom: 10 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                  {mcpMeta?.tools.find((t) => t.name === selectedMcpTool)?.description ?? 'Arguments (JSON)'}
                </label>
                <textarea
                  aria-label="MCP Arguments JSON"
                  rows={4}
                  className="mono"
                  style={{ width: '100%', fontSize: 12 }}
                  value={mcpArgsText}
                  onChange={(e) => setMcpArgsText(e.target.value)}
                />
              </div>

              {mcpResult && (
                <pre className="code-block" style={{ maxHeight: 220, marginBottom: 10 }}>
                  {mcpResult}
                </pre>
              )}

              <details>
                <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)' }}>
                  MCP Client Config (.mcp.json) & Tool Registry ({mcpMeta?.tools.length ?? 0})
                </summary>
                <pre className="code-block" style={{ marginTop: 8, fontSize: 11 }}>
                  {JSON.stringify(
                    {
                      mcpServers: {
                        businessforge: {
                          command: 'npm',
                          args: ['run', 'mcp'],
                        },
                      },
                    },
                    null,
                    2
                  )}
                </pre>
                <table style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Tool Name</th>
                      <th>Role</th>
                      <th>Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(mcpMeta?.tools ?? []).map((t) => (
                      <tr key={t.name}>
                        <td className="mono">{t.name}</td>
                        <td>{t.requiredRole ?? 'Viewer'}</td>
                        <td>{t.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
