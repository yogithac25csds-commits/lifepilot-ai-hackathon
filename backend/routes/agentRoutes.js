const express = require('express');
const multer = require('multer');
const db = require('../database');
const { getSyntheticSamples } = require('../agent/sampleDocuments');
const { runLifeAdminWorkflow, getRunDetails, approveRunAction, rejectRunAction } = require('../agent/workflowExecutor');
const { getControlState, activateKillSwitch, restartController } = require('../agent/executionController');
const { queryAuditLogs } = require('../agent/auditLogger');

const router = express.Router();

// Memory-backed multer upload with hard ceiling (6 MB) so invalid formats reach inputProcessor for safe rejection & audit logging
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

// GET /api/agent/samples — Synthetic sample documents for safe demonstration & testing
router.get('/samples', (req, res) => {
  res.json({
    success: true,
    samples: getSyntheticSamples(),
  });
});

// GET /api/agent/status — Current control state, kill switch, and latest run
router.get('/status', (req, res) => {
  const control = getControlState(db);
  const latestRun = db.prepare('SELECT * FROM agent_runs ORDER BY createdAt DESC LIMIT 1').get();

  let status = 'Idle';
  if (control && (control.killSwitchActive || control.requiresRestart)) {
    status = 'Stopped';
  } else if (latestRun) {
    status = latestRun.status;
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
    latestRun: latestRun ? getRunDetails(db, latestRun.id) : null,
  });
});

// POST /api/agent/run — Execute autonomous Life Admin document-to-task workflow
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

    const simulatedDelayMs = Number(req.body?.simulatedDelayMs) || 0;

    const runResult = await runLifeAdminWorkflow(db, {
      file: req.file || null,
      text,
      filename,
      mimeType,
      simulatedDelayMs: Math.min(Math.max(simulatedDelayMs, 0), 5000),
    });

    const httpCode = runResult.status === 'Failed' ? 422 : 200;
    return res.status(httpCode).json({
      success: runResult.status === 'Completed' || runResult.status === 'Waiting for Approval',
      run: runResult,
    });
  } catch (err) {
    const code = err.code === 'KILL_SWITCH_ACTIVE' ? 409 : 400;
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

// GET /api/agent/runs/:id — Get full run details, steps, and audit logs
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

// POST /api/agent/runs/:id/approve — Approve a paused Waiting for Approval run
router.post('/runs/:id/approve', (req, res) => {
  try {
    const updated = approveRunAction(db, req.params.id);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Agent run not found.' });
    }
    return res.json({ success: true, run: updated });
  } catch (err) {
    const code = err.code === 'KILL_SWITCH_ACTIVE' || err.code === 'DUPLICATE_TASK' ? 409 : 400;
    return res.status(code).json({ success: false, message: err.message });
  }
});

// POST /api/agent/runs/:id/reject — Reject a paused Waiting for Approval run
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

// POST /api/agent/kill — Activate backend Emergency Kill Switch
router.post('/kill', (req, res) => {
  const reason = req.body?.reason || 'Emergency Stop activated from Agent Control Centre';
  const control = activateKillSwitch(db, reason);
  res.json({
    success: true,
    message: 'Emergency Kill Switch activated. All active runs stopped and new executions blocked until explicit restart.',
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
    search: req.query.search,
    limit: req.query.limit,
  });
  res.json({
    success: true,
    count: logs.length,
    logs,
  });
});

module.exports = router;
