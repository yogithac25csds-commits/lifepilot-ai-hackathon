const express = require('express');
const multer = require('multer');
const db = require('../database');
const { getSyntheticSamples } = require('../agent/sampleDocuments');
const {
  runLifeAdminWorkflow,
  startLifeAdminWorkflowAsync,
  getRunDetails,
  approveRunAction,
  rejectRunAction,
} = require('../agent/workflowExecutor');
const {
  getControlState,
  hasActiveRun,
  activateKillSwitch,
  restartController,
} = require('../agent/executionController');
const { queryAuditLogs } = require('../agent/auditLogger');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
});

function handleUpload(req, res, next) {
  upload.single('document')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'File upload failed.',
      });
    }
    return next();
  });
}

// GET /api/agent/samples — Synthetic sample documents
router.get('/samples', (req, res) => {
  res.json({
    success: true,
    samples: getSyntheticSamples(),
  });
});

// GET /api/agent/status — Live backend control state, active run, and latest run
router.get('/status', (req, res) => {
  const control = getControlState(db);
  const runningRow = db.prepare("SELECT id FROM agent_runs WHERE status = 'Running' ORDER BY createdAt DESC LIMIT 1").get();
  const latestRun = runningRow || db.prepare('SELECT id FROM agent_runs ORDER BY createdAt DESC LIMIT 1').get();
  const latestDetails = latestRun ? getRunDetails(db, latestRun.id) : null;

  let status = 'Idle';
  if (control && (control.killSwitchActive || control.requiresRestart)) {
    status = 'Stopped';
  } else if (hasActiveRun(db)) {
    status = 'Running';
  } else if (latestDetails) {
    status = latestDetails.status;
  }

  res.json({
    success: true,
    agentStatus: status,
    aiEngineMode: process.env.GEMINI_API_KEY ? 'gemini-ready' : 'deterministic-fallback',
    control: {
      killSwitchActive: Boolean(control?.killSwitchActive),
      requiresRestart: Boolean(control?.requiresRestart),
      activatedAt: control?.activatedAt || '',
      reason: control?.reason || '',
    },
    latestRun: latestDetails,
  });
});

// POST /api/agent/run — Execute autonomous Life Admin workflow (sync or async live polling mode)
router.post('/run', handleUpload, async (req, res) => {
  try {
    let text = req.body?.text || '';
    let filename = req.body?.filename || 'inline-document.txt';
    let mimeType = req.body?.mimeType || 'text/plain';

    if (!req.file && req.body?.sampleId) {
      const sample = getSyntheticSamples().find((s) => s.id === req.body.sampleId);
      if (!sample) {
        return res.status(404).json({
          success: false,
          message: `Sample document "${req.body.sampleId}" not found.`,
        });
      }
      text = sample.content;
      filename = sample.filename;
      mimeType = sample.mimeType;
    }

    const simulatedDelayMs = Math.min(Math.max(Number(req.body?.simulatedDelayMs) || 0, 0), 5000);
    const stepTimeoutMs = req.body?.stepTimeoutMs
      ? Math.min(Math.max(Number(req.body.stepTimeoutMs), 20), 30000)
      : undefined;
    const workflowTimeoutMs = req.body?.workflowTimeoutMs
      ? Math.min(Math.max(Number(req.body.workflowTimeoutMs), 50), 60000)
      : undefined;
    const isAsync = req.body?.async === true || req.body?.async === 'true' || req.query?.async === 'true';
    const storeDocumentText = req.body?.storeDocumentText !== false && req.body?.storeDocumentText !== 'false';
    const allowExternalAi = req.body?.allowExternalAi === true || req.body?.allowExternalAi === 'true';

    const options = {
      file: req.file || null,
      text,
      filename,
      mimeType,
      simulatedDelayMs,
      stepTimeoutMs,
      workflowTimeoutMs,
      storeDocumentText,
      allowExternalAi,
    };

    if (isAsync) {
      const runSnapshot = startLifeAdminWorkflowAsync(db, options);
      return res.status(202).json({
        success: true,
        async: true,
        runId: runSnapshot.id,
        run: runSnapshot,
      });
    }

    const runResult = await runLifeAdminWorkflow(db, options);
    const httpCode = runResult.status === 'Failed' ? 422 : 200;
    return res.status(httpCode).json({
      success: runResult.status === 'Completed' || runResult.status === 'Waiting for Approval',
      run: runResult,
    });
  } catch (err) {
    const code = (err.code === 'KILL_SWITCH_ACTIVE' || err.code === 'CONCURRENT_RUN_ACTIVE') ? 409 : 400;
    return res.status(code).json({
      success: false,
      code: err.code || 'AGENT_ERROR',
      message: err.message,
    });
  }
});

// GET /api/agent/runs — List recent agent workflow runs
router.get('/runs', (req, res) => {
  const runs = db.prepare('SELECT * FROM agent_runs ORDER BY createdAt DESC LIMIT 50').all();
  res.json({
    success: true,
    runs: runs.map((r) => ({
      ...r,
      killSwitchTriggered: Boolean(r.killSwitchTriggered),
      requiresApproval: Boolean(r.requiresApproval),
    })),
  });
});

// GET /api/agent/runs/:id — Live poll run details, steps, and audit logs
router.get('/runs/:id', (req, res) => {
  const details = getRunDetails(db, req.params.id);
  if (!details) {
    return res.status(404).json({
      success: false,
      message: 'Agent run not found.',
    });
  }
  return res.json({
    success: true,
    run: details,
  });
});

// POST /api/agent/runs/:id/approve — Revalidate and execute Waiting for Approval run
router.post('/runs/:id/approve', (req, res) => {
  try {
    const updated = approveRunAction(db, req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Agent run not found.' });
    }
    return res.json({ success: true, run: updated });
  } catch (err) {
    const code = (err.code === 'KILL_SWITCH_ACTIVE' || err.code === 'DUPLICATE_TASK') ? 409 : 400;
    return res.status(code).json({ success: false, code: err.code || 'APPROVAL_ERROR', message: err.message });
  }
});

// POST /api/agent/runs/:id/reject — Reject Waiting for Approval run safely
router.post('/runs/:id/reject', (req, res) => {
  try {
    const updated = rejectRunAction(db, req.params.id, req.body?.reason);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Agent run not found.' });
    }
    return res.json({ success: true, run: updated });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

// POST /api/agent/kill — Activate Emergency Kill Switch (halts active + blocks future runs)
router.post('/kill', (req, res) => {
  const reason = req.body?.reason || 'Emergency Stop activated from Agent Control Centre';
  const control = activateKillSwitch(db, reason);
  res.json({
    success: true,
    message: 'Emergency Kill Switch activated. Active workflows stopped and future runs blocked until explicit restart.',
    control: {
      killSwitchActive: Boolean(control.killSwitchActive),
      requiresRestart: Boolean(control.requiresRestart),
      activatedAt: control.activatedAt,
      reason: control.reason,
    },
  });
});

// POST /api/agent/restart — Clear Emergency Kill Switch after explicit user restart
router.post('/restart', (req, res) => {
  const control = restartController(db);
  res.json({
    success: true,
    message: 'Agent controller restarted and ready for execution.',
    control: {
      killSwitchActive: Boolean(control.killSwitchActive),
      requiresRestart: Boolean(control.requiresRestart),
      activatedAt: control.activatedAt,
      reason: control.reason,
    },
  });
});

// GET /api/agent/audit-logs — Query sanitized audit logs
router.get('/audit-logs', (req, res) => {
  const logs = queryAuditLogs(db, {
    runId: req.query.runId,
    toolName: req.query.toolName,
    permissionDecision: req.query.permissionDecision,
    success: req.query.success,
    isStopEvent: req.query.isStopEvent,
    from: req.query.from,
    to: req.query.to,
    search: req.query.search,
    limit: req.query.limit,
  });
  res.json({
    success: true,
    count: logs.length,
    logs,
  });
});

// GET /api/agent/audit-logs/export — Download sanitized audit trail JSON
router.get('/audit-logs/export', (req, res) => {
  const logs = queryAuditLogs(db, {
    runId: req.query.runId,
    toolName: req.query.toolName,
    permissionDecision: req.query.permissionDecision,
    success: req.query.success,
    isStopEvent: req.query.isStopEvent,
    from: req.query.from,
    to: req.query.to,
    search: req.query.search,
    limit: req.query.limit || 500,
  });

  const payload = {
    exportedAt: new Date().toISOString(),
    project: 'LifePilot AI',
    team: 'Techtonic',
    sanitized: true,
    count: logs.length,
    logs,
  };

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="lifepilot-audit-logs.json"');
  res.send(JSON.stringify(payload, null, 2));
});

// GET /api/agent/documents — List local document metadata (no raw text exposed in list)
router.get('/documents', (req, res) => {
  const rows = db.prepare(`
    SELECT id, filename, mimeType, sizeBytes, docType, summary, extractedDataJson, status, createdAt
    FROM documents ORDER BY id DESC LIMIT 50
  `).all();

  res.json({
    success: true,
    documents: rows.map((d) => ({
      ...d,
      extractedData: JSON.parse(d.extractedDataJson || '{}'),
    })),
  });
});

// DELETE /api/agent/documents/:id — Delete locally stored document record
router.delete('/documents/:id', (req, res) => {
  const result = db.prepare('DELETE FROM documents WHERE id = ?').run(req.params.id);
  if (result.changes === 0) {
    return res.status(404).json({ success: false, message: 'Document not found.' });
  }
  return res.json({ success: true, message: 'Local document record deleted.' });
});

module.exports = router;
