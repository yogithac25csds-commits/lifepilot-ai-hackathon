
import { useEffect, useState } from 'react';
import './AgentControl.css';

const API = 'http://localhost:5000/api/agent';

function localDate() {
  const date = new Date();

  return `${date.getFullYear()}-${String(
    date.getMonth() + 1
  ).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

async function request(path, options) {
  const response = await fetch(`${API}${path}`, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Request failed');
  }

  return data;
}

function post(path, body = {}) {
  return request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function ApprovalPanel({ run, stopped, connected, onResult }) {
  const proposed = run.proposedAction || {};

  const [dueDate, setDueDate] = useState(
    proposed.dueDate || ''
  );

  const [dueTime, setDueTime] = useState(
    proposed.dueTime || ''
  );

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function approveAction() {
    if (!dueDate || dueDate < localDate()) {
      setMessage('Please select today or a future date.');
      return;
    }

    if (
      dueTime &&
      new Date(`${dueDate}T${dueTime}`) <= new Date()
    ) {
      setMessage('Please select a future deadline time.');
      return;
    }

    if (!window.confirm(
      'Approve this task and its reminders?'
    )) return;

    setBusy(true);
    setMessage('');

    try {
      const data = await post(
        `/runs/${run.id}/approve`,
        { dueDate, dueTime }
      );

      onResult(data.run, 'Approval processed.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function rejectAction() {
    if (!window.confirm(
      'Reject this proposed action?'
    )) return;

    setBusy(true);

    try {
      const data = await post(
        `/runs/${run.id}/reject`,
        { reason: 'Proposed action rejected by user.' }
      );

      onResult(data.run, 'Action rejected.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="agent-card approval-panel">
      <h2>⚠ Human Approval Required</h2>

      <p>
        Review the proposed action before allowing
        the agent to continue.
      </p>

      <div className="approval-warning">
        {run.warningMessage || 'Manual review required.'}
      </div>

      <div className="agent-result">
        <h3>Proposed Task</h3>

        <p><strong>Title:</strong> {proposed.title}</p>

        <p>
          <strong>Description:</strong>{' '}
          {proposed.description}
        </p>

        <p>
          <strong>Priority:</strong>{' '}
          {proposed.priority}
        </p>

        <p>
          <strong>Category:</strong>{' '}
          {proposed.category}
        </p>

        <p>
          <strong>Original Deadline:</strong>{' '}
          {proposed.dueDate || 'Not identified'}
        </p>
      </div>

      <label htmlFor="approval-date">
        Confirm or correct deadline
      </label>

      <input
        id="approval-date"
        type="date"
        min={localDate()}
        value={dueDate}
        onChange={event => setDueDate(event.target.value)}
      />

      <label htmlFor="approval-time">
        Deadline time (optional)
      </label>

      <input
        id="approval-time"
        type="time"
        value={dueTime}
        onChange={event => setDueTime(event.target.value)}
      />

      <div className="agent-buttons">
        <button
          className="agent-restart"
          onClick={approveAction}
          disabled={busy || stopped || !connected}
        >
          ✓ Approve & Continue
        </button>

        <button
          className="agent-stop"
          onClick={rejectAction}
          disabled={busy || !connected}
        >
          ✕ Reject Action
        </button>
      </div>

      {message && (
        <p className="agent-error">{message}</p>
      )}
    </section>
  );
}

function AgentControl() {
  const [status, setStatus] = useState('Checking...');
  const [engine, setEngine] = useState('');
  const [samples, setSamples] = useState([]);
  const [sampleId, setSampleId] = useState('');
  const [file, setFile] = useState(null);
  const [run, setRun] = useState(null);
  const [stopped, setStopped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [demoDelay, setDemoDelay] = useState(false);
  const [fileKey, setFileKey] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;

    async function loadStatus() {
      try {
        const data = await request('/status');

        if (!active) return;

        setStatus(data.agentStatus);
        setEngine(data.aiEngineMode);
        setRun(data.latestRun);

        setStopped(
          data.control.killSwitchActive ||
          data.control.requiresRestart
        );
      } catch {
        if (active) setStatus('Disconnected');
      } finally {
        if (active) {
          timer = setTimeout(loadStatus, 1000);
        }
      }
    }

    request('/samples')
      .then(data => {
        if (active) setSamples(data.samples || []);
      })
      .catch(error => {
        if (active) setMessage(error.message);
      });

    loadStatus();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  async function startAgent() {
    if (!file && !sampleId) {
      setMessage('Select a sample or upload a document.');
      return;
    }

    if (file && file.size > 5 * 1024 * 1024) {
      setMessage('Maximum file size is 5 MB.');
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      let data;

      if (file) {
        const form = new FormData();

        form.append('document', file);
        form.append('async', 'true');
        form.append('storeDocumentText', 'false');
        form.append('allowExternalAi', 'false');

        data = await request('/run', {
          method: 'POST',
          body: form,
        });
      } else {
        data = await post('/run', {
          sampleId,
          async: true,
          storeDocumentText: false,
          allowExternalAi: false,
          simulatedDelayMs: demoDelay ? 5000 : 0,
        });
      }

      setRun(data.run);
      setStatus(data.run.status);
      setMessage('Agent execution submitted.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function stopAgent() {
    try {
      const data = await post('/kill', {
        reason: 'Emergency Stop activated by user',
      });

      setStopped(true);
      setStatus('Stopped');
      setMessage(data.message);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function restartAgent() {
    try {
      const data = await post('/restart');

      setStopped(false);
      setMessage(data.message);
    } catch (error) {
      setMessage(error.message);
    }
  }

  function handleApprovalResult(updatedRun, text) {
    setRun(updatedRun);
    setStatus(updatedRun.status);
    setMessage(text);
  }

  const steps = run?.steps || [];

  const completedSteps = steps.filter(
    step => step.status === 'Completed'
  ).length;

  const totalSteps = run?.totalSteps || 8;

  const progress = Math.round(
    (completedSteps / totalSteps) * 100
  );

  const connected =
    status !== 'Disconnected' &&
    status !== 'Checking...';

  function statusColor(value) {
    if (value === 'Completed' || value === 'Ready') {
      return '#059669';
    }

    if (value === 'Failed' || value === 'Stopped') {
      return '#dc2626';
    }

    if (value === 'Waiting for Approval') {
      return '#d97706';
    }

    return '#6550e8';
  }

  return (
    <div className="agent-page">

      <section className="agent-hero">
        <span>AUTONOMOUS LIFE ADMIN</span>

        <h1>Agent Control Centre</h1>

        <p>
          Turn documents into actionable tasks
          and reminders automatically.
        </p>
      </section>

      <div className="agent-stats">

        <div className="agent-card">
          <small>Agent Status</small>

          <h2 style={{ color: statusColor(status) }}>
            {status}
          </h2>
        </div>

        <div className="agent-card">
          <small>Execution Engine</small>

          <h3>{engine || 'Checking...'}</h3>

          <small>
            External AI transmission disabled
          </small>
        </div>

        <div className="agent-card">
          <small>Safety Controller</small>

          <h2 style={{
            color: stopped ? '#dc2626' : '#059669'
          }}>
            {!connected
              ? 'Unknown'
              : stopped ? 'Stopped' : 'Ready'}
          </h2>
        </div>

      </div>

      <section className="agent-card">
        <h2>Start a New Workflow</h2>

        <label htmlFor="agent-sample">
          Select a sample document
        </label>

        <select
          id="agent-sample"
          value={sampleId}
          onChange={event => {
            setSampleId(event.target.value);
            setFile(null);
            setFileKey(previous => previous + 1);
          }}
        >
          <option value="">Choose a sample</option>

          {samples.map(sample => (
            <option key={sample.id} value={sample.id}>
              {sample.title || sample.filename}
            </option>
          ))}
        </select>

        <p>OR</p>

        <label htmlFor="agent-document">
          Upload your document
        </label>

        <input
          id="agent-document"
          key={fileKey}
          type="file"
          accept=".pdf,.txt,.md"
          onChange={event => {
            const selected = event.target.files[0];

            setFile(selected || null);

            if (selected) {
              setSampleId('');
              setDemoDelay(false);
            }
          }}
        />

        <small>
          Supported formats: PDF, TXT, MD.
          Maximum size: 5 MB.
          Raw document text storage and external AI
          transmission are disabled for this request.
          Extracted information may be stored locally.
        </small>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <input
            type="checkbox"
            checked={demoDelay}
            disabled={!sampleId || Boolean(file)}
            onChange={event =>
              setDemoDelay(event.target.checked)
            }
            style={{
              width: 'auto',
              margin: 0,
            }}
          />

          Safety test mode (5-second simulated delay)
        </label>

        <div className="agent-buttons">

          <button
            className="agent-start"
            onClick={startAgent}
            disabled={
              busy ||
              stopped ||
              status === 'Running' ||
              status === 'Waiting for Approval' ||
              !connected
            }
          >
            {busy ? 'Starting...' : 'Start Agent'}
          </button>

          <button
            className="agent-stop"
            onClick={stopAgent}
            disabled={stopped || !connected}
          >
            Emergency Stop
          </button>

          <button
            className="agent-restart"
            onClick={restartAgent}
            disabled={!stopped || !connected}
          >
            Restart Agent
          </button>

        </div>

        <small>
          Emergency Stop blocks further execution.
          Actions already committed may remain saved.
        </small>

        {message && (
          <p className="agent-message" role="status">
            {message}
          </p>
        )}
      </section>

      {run?.status === 'Waiting for Approval' && (
        <ApprovalPanel
          key={run.id}
          run={run}
          stopped={stopped}
          connected={connected}
          onResult={handleApprovalResult}
        />
      )}

      <section className="agent-card">
        <h2>Live Execution Timeline</h2>

        {!run ? (
          <p>No agent executions yet.</p>
        ) : (
          <>
            <p>Run ID: {run.id}</p>

            <h3 style={{
              color: statusColor(run.status)
            }}>
              {run.status}
            </h3>

            <div className="execution-progress">
              <div className="progress-heading">
                <strong>Execution Progress</strong>
                <strong>{progress}%</strong>
              </div>

              <div className="agent-progress-track">
                <div
                  className="agent-progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <small>
                {completedSteps} of {totalSteps} steps completed
              </small>
            </div>

            {steps.map((step, index) => (
              <div
                className="agent-step"
                key={step.id || index}
              >
                <div className="step-number">
                  {index + 1}
                </div>

                <div className="step-content">
                  <strong>{step.stepName}</strong>
                  <p>{step.message}</p>
                </div>

                <span
                  className="step-status"
                  style={{
                    color: statusColor(step.status),
                  }}
                >
                  {step.status}
                </span>
              </div>
            ))}

            {run.summary && (
              <div className="agent-result">
                <h3>Execution Summary</h3>
                <p>{run.summary}</p>
              </div>
            )}

            {run.verificationResult && (
              <div className="agent-result">
                <h3>✓ Verification Result</h3>
                <p>{run.verificationResult}</p>
              </div>
            )}

            {run.warningMessage && (
              <p className="approval-warning">
                {run.warningMessage}
              </p>
            )}

            {run.errorMessage && (
              <p className="agent-error">
                {run.errorMessage}
              </p>
            )}
          </>
        )}
      </section>

      <section className="agent-card">
        <h2>🛡 Tool Permissions & Audit Activity</h2>

        <p>
          Monitor the tools used by the agent
          and their permission decisions.
        </p>

        {!run?.auditLogs?.length ? (
          <p>No audit activity yet.</p>
        ) : (
          run.auditLogs.map((log, index) => (
            <div
              className="audit-entry"
              key={log.id || index}
            >
              <div>
                <strong>
                  {log.action?.replaceAll('_', ' ')}
                </strong>

                <p>Tool: {log.toolName}</p>

                {log.isStopEvent && (
                  <small>Termination event</small>
                )}
              </div>

              <div>
                <strong style={{
                  color: log.permissionDecision?.startsWith('ALLOW')
                    ? '#059669'
                    : log.permissionDecision?.startsWith('DENY')
                      ? '#dc2626'
                      : '#d97706'
                }}>
                  {log.permissionDecision}
                </strong>

                <p>
                  {log.success
                    ? 'Success'
                    : 'Unsuccessful'}
                </p>
              </div>
            </div>
          ))
        )}
      </section>

    </div>
  );
}

export default AgentControl;
