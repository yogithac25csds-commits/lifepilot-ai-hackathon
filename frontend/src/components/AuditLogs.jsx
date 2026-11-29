
import { useEffect, useState } from 'react';
import './AuditLogs.css';

const API = 'http://localhost:5000/api/agent';

function AuditLogs() {
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [permission, setPermission] = useState('');
  const [eventType, setEventType] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  const params = new URLSearchParams({
    limit: '500',
  });

  if (search.trim()) {
    params.set('search', search.trim());
  }

  if (permission) {
    params.set('permissionDecision', permission);
  }

  if (eventType) {
    params.set('isStopEvent', eventType);
  }

  if (result) {
    params.set('success', result);
  }

  const query = params.toString();

  useEffect(() => {
    const controller = new AbortController();

    async function loadLogs() {
      setLoading(true);
      setError('');

      try {
        const response = await fetch(
          `${API}/audit-logs?${query}`,
          { signal: controller.signal }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || 'Unable to load audit logs'
          );
        }

        setLogs(data.logs || []);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message);
          setLogs([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadLogs();

    return () => controller.abort();
  }, [query, refresh]);

  const successful = logs.filter(
    log => log.success
  ).length;

  const denied = logs.filter(
    log => log.permissionDecision?.startsWith('DENY')
  ).length;

  const termination = logs.filter(
    log => log.isStopEvent
  ).length;

  function clearFilters() {
    setSearch('');
    setPermission('');
    setEventType('');
    setResult('');
  }

  async function exportLogs() {
    try {
      const response = await fetch(
        `${API}/audit-logs/export?${query}`
      );

      if (!response.ok) {
        throw new Error('Export failed');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');

      link.href = url;
      link.download = 'lifepilot-audit-logs.json';

      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message);
    }
  }

  function permissionClass(value) {
    if (value?.startsWith('ALLOW')) {
      return 'audit-allow';
    }

    if (
      value?.startsWith('DENY') ||
      value === 'HALT'
    ) {
      return 'audit-deny';
    }

    return 'audit-warning';
  }

  function formatDate(value) {
    if (!value) return 'Not available';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString();
  }

  return (
    <div className="audit-page">

      <section className="audit-hero">
        <span>TRANSPARENCY & ACCOUNTABILITY</span>

        <h1>Audit Logs</h1>

        <p>
          Monitor agent actions, tool permissions,
          safety decisions and execution history.
        </p>
      </section>

      <div className="audit-stats">

        <div className="audit-stat">
          <small>Total Events</small>
          <h2>{logs.length}</h2>
        </div>

        <div className="audit-stat">
          <small>Successful Actions</small>
          <h2 className="audit-green">
            {successful}
          </h2>
        </div>

        <div className="audit-stat">
          <small>Denied Actions</small>
          <h2 className="audit-red">
            {denied}
          </h2>
        </div>

        <div className="audit-stat">
          <small>Termination Events</small>
          <h2 className="audit-purple">
            {termination}
          </h2>
        </div>

      </div>

      <section className="audit-card">

        <div className="audit-heading">
          <div>
            <h2>Activity History</h2>

            <p>
              Showing {logs.length} matching events
              (up to 500 records).
            </p>
          </div>

          <div className="audit-buttons">

            <button
              className="audit-secondary-btn"
              onClick={() => setRefresh(n => n + 1)}
            >
              ↻ Refresh
            </button>

            <button
              className="audit-primary-btn"
              onClick={exportLogs}
            >
              ↓ Export JSON
            </button>

          </div>
        </div>

        <div className="audit-filters">

          <input
            type="search"
            placeholder="Search action, tool or run..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <select
            value={permission}
            onChange={e => setPermission(e.target.value)}
          >
            <option value="">All Permissions</option>
            <option value="ALLOW">Allow</option>
            <option value="DENY">Deny</option>
            <option value="HALT">Halt</option>

            <option value="REQUIRE_APPROVAL">
              Require Approval
            </option>

            <option value="ALLOW_BY_APPROVAL">
              Human Approved
            </option>

            <option value="DENY_BY_USER">
              Human Rejected
            </option>
          </select>

          <select
            value={eventType}
            onChange={e => setEventType(e.target.value)}
          >
            <option value="">All Events</option>
            <option value="true">Termination Events</option>
            <option value="false">Regular Events</option>
          </select>

          <select
            value={result}
            onChange={e => setResult(e.target.value)}
          >
            <option value="">All Results</option>
            <option value="true">Successful</option>
            <option value="false">Unsuccessful</option>
          </select>

          <button
            className="audit-secondary-btn"
            onClick={clearFilters}
          >
            Clear Filters
          </button>

        </div>

        {error && (
          <div className="audit-error">
            {error}
          </div>
        )}

        {loading ? (
          <p>Loading audit logs...</p>
        ) : logs.length === 0 ? (
          <div className="audit-empty">
            <h3>No matching audit events</h3>
            <p>Try changing or clearing the filters.</p>
          </div>
        ) : (
          <div className="audit-table-wrapper">

            <table className="audit-table">

              <thead>
                <tr>
                  <th>Action</th>
                  <th>Tool</th>
                  <th>Permission</th>
                  <th>Result</th>
                  <th>Timestamp</th>
                  <th>Details</th>
                </tr>
              </thead>

              <tbody>
                {logs.map(log => (
                  <tr key={log.id}>

                    <td>
                      <strong>
                        {log.action?.replaceAll('_', ' ')}
                      </strong>

                      {log.isStopEvent && (
                        <span className="audit-stop-label">
                          Termination Event
                        </span>
                      )}
                    </td>

                    <td>{log.toolName || '—'}</td>

                    <td>
                      <span className={
                        `audit-permission ${
                          permissionClass(log.permissionDecision)
                        }`
                      }>
                        {log.permissionDecision}
                      </span>
                    </td>

                    <td>
                      <span className={
                        log.success
                          ? 'audit-green'
                          : 'audit-red'
                      }>
                        {log.success
                          ? 'Success'
                          : 'Unsuccessful'}
                      </span>
                    </td>

                    <td>
                      {formatDate(
                        log.createdAt || log.timestamp
                      )}
                    </td>

                    <td>
                      <details>
                        <summary>View</summary>

                        <div className="audit-details">
                          <p>
                            <strong>Run ID:</strong>{' '}
                            {log.runId || 'Controller event'}
                          </p>

                          <p>
                            <strong>Output:</strong>
                          </p>

                          <pre>
                            {typeof log.sanitizedOutput === 'string'
                              ? log.sanitizedOutput
                              : JSON.stringify(
                                  log.sanitizedOutput || {},
                                  null,
                                  2
                                )}
                          </pre>

                          {log.error && (
                            <p className="audit-red">
                              {log.error}
                            </p>
                          )}
                        </div>
                      </details>
                    </td>

                  </tr>
                ))}
              </tbody>

            </table>

          </div>
        )}

      </section>

      <div className="audit-privacy">
        <strong>Privacy & Safety</strong>

        <p>
          Audit records are retrieved from the local
          database. The backend sanitizes logged
          information to reduce sensitive data exposure.
        </p>
      </div>

    </div>
  );
}

export default AuditLogs;
