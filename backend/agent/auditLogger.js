const SENSITIVE_KEYS = new Set([
  'apikey',
  'api_key',
  'gemini_api_key',
  'authorization',
  'password',
  'secret',
  'token',
  'rawtext',
  'extractedtext',
  'documenttext',
  'content',
  'body',
  'buffer',
]);

function redactString(value) {
  if (typeof value !== 'string') return value;
  let redacted = value
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');

  if (redacted.length > 320) {
    redacted = `${redacted.slice(0, 320)}... [TRUNCATED len=${value.length}]`;
  }
  return redacted;
}

function sanitizeForLog(data, depth = 0) {
  if (data === null || data === undefined) return data;
  if (depth > 4) return '[MAX_DEPTH]';

  if (typeof data === 'string') return redactString(data);
  if (typeof data === 'number' || typeof data === 'boolean') return data;
  if (Buffer.isBuffer(data)) return `[BUFFER bytes=${data.length}]`;

  if (Array.isArray(data)) {
    return data.slice(0, 20).map((item) => sanitizeForLog(item, depth + 1));
  }

  if (typeof data === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(data)) {
      const normalized = key.toLowerCase();
      if (SENSITIVE_KEYS.has(normalized)) {
        if (typeof val === 'string') {
          out[key] = `[REDACTED len=${val.length}]`;
        } else {
          out[key] = '[REDACTED]';
        }
      } else {
        out[key] = sanitizeForLog(val, depth + 1);
      }
    }
    return out;
  }

  return String(data);
}

function recordAuditEvent(db, {
  runId,
  action,
  toolName = '',
  sanitizedInput = {},
  sanitizedOutput = {},
  permissionDecision = 'ALLOW',
  success = true,
  error = '',
  isStopEvent = false,
  verificationResult = '',
}) {
  const timestamp = new Date().toISOString();
  const safeIn = JSON.stringify(sanitizeForLog(sanitizedInput));
  const safeOut = JSON.stringify(sanitizeForLog(sanitizedOutput));

  db.prepare(`
    INSERT INTO audit_logs
    (runId, timestamp, action, toolName, sanitizedInput, sanitizedOutput, permissionDecision, success, error, isStopEvent, verificationResult)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    timestamp,
    action,
    toolName,
    safeIn,
    safeOut,
    permissionDecision,
    success ? 1 : 0,
    redactString(error || ''),
    isStopEvent ? 1 : 0,
    redactString(verificationResult || '')
  );
}

function queryAuditLogs(db, {
  runId,
  toolName,
  permissionDecision,
  success,
  isStopEvent,
  from,
  to,
  search,
  limit = 100,
} = {}) {
  const clauses = [];
  const params = [];

  if (runId) {
    clauses.push('runId = ?');
    params.push(runId);
  }
  if (toolName) {
    clauses.push('toolName = ?');
    params.push(toolName);
  }
  if (permissionDecision) {
    clauses.push('permissionDecision = ?');
    params.push(permissionDecision);
  }
  if (success !== undefined && success !== '') {
    clauses.push('success = ?');
    params.push(success === true || success === 'true' || success === '1' ? 1 : 0);
  }
  if (isStopEvent !== undefined && isStopEvent !== '') {
    clauses.push('isStopEvent = ?');
    params.push(isStopEvent === true || isStopEvent === 'true' || isStopEvent === '1' ? 1 : 0);
  }
  if (from) {
    clauses.push('timestamp >= ?');
    params.push(from);
  }
  if (to) {
    clauses.push('timestamp <= ?');
    params.push(to);
  }
  if (search) {
    clauses.push('(runId LIKE ? OR action LIKE ? OR toolName LIKE ? OR error LIKE ? OR sanitizedOutput LIKE ?)');
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);

  const rows = db
    .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT ?`)
    .all(...params, safeLimit);

  return rows.map((row) => ({
    ...row,
    success: Boolean(row.success),
    isStopEvent: Boolean(row.isStopEvent),
  }));
}

module.exports = {
  sanitizeForLog,
  recordAuditEvent,
  queryAuditLogs,
};
