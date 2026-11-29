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

// File upload configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 6 * 1024 * 1024
  },
});

// Handle uploaded documents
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

// Identify configured reasoning engine
function getConfiguredEngineMode() {
  if (process.env.ENABLE_MOCK_AI === 'true') {
    return 'mock-ai';
  }

  return 'deterministic-fallback';
}

// Identify the engine used in the latest workflow
function getLatestRunEngine(run) {
  if (!run || !Array.isArray(run.steps)) {
    return null;
  }

  const reasoningStep = run.steps.find(
    (step) =>
      step.stepName === 'Extract Document Intelligence'
  );

  if (!reasoningStep) {
    return null;
  }

  const message = reasoningStep.message || '';

  if (message.includes('mock-ai')) {
    return 'mock-ai';
  }

  if (message.includes('deterministic-fallback')) {
    return 'deterministic-fallback';
  }

  return null;
}

// GET /api/agent/samples
router.get('/samples', (req, res) => {
  res.json({
    success: true,
    samples: getSyntheticSamples(),
  });
});

// GET /api/agent/status
router.get('/status', (req, res) => {
  const control = getControlState(db);

  const runningRow = db.prepare(`
    SELECT id
    FROM agent_runs
    WHERE status = 'Running'
    ORDER BY createdAt DESC
    LIMIT 1
  `).get();

  const latestRun = runningRow || db.prepare(`
    SELECT id
    FROM agent_runs
    ORDER BY createdAt DESC
    LIMIT 1
  `).get();

  const latestDetails = latestRun
    ? getRunDetails(db, latestRun.id)
    : null;

  let status = 'Idle';

  if (
    control &&
    (control.killSwitchActive || control.requiresRestart)
  ) {
    status = 'Stopped';

  } else if (hasActiveRun(db)) {
    status = 'Running';

  } else if (latestDetails) {
    status = latestDetails.status;
  }

  const configuredEngine = getConfiguredEngineMode();

  const latestRunEngine = getLatestRunEngine(
    latestDetails
  );

  res.json({
    success: true,
    agentStatus: status,

    aiEngineMode: configuredEngine,
    configuredEngineMode: configuredEngine,
    latestRunEngineMode: latestRunEngine,

    mockAiEnabled:
      process.env.ENABLE_MOCK_AI === 'true',

    externalAiEnabled: false,
    externalTransmission: false,

    control: {
      killSwitchActive: Boolean(
        control?.killSwitchActive
      ),

      requiresRestart: Boolean(
        control?.requiresRestart
      ),

      activatedAt: control?.activatedAt || '',
      reason: control?.reason || '',
    },

    latestRun: latestDetails,
  });
});

// POST /api/agent/run
router.post('/run', handleUpload, async (req, res) => {
  try {
    let text = req.body?.text || '';

    let filename =
      req.body?.filename || 'inline-document.txt';

    let mimeType =
      req.body?.mimeType || 'text/plain';

    // Load selected sample document
    if (!req.file && req.body?.sampleId) {
      const sample = getSyntheticSamples().find(
        (s) => s.id === req.body.sampleId
      );

      if (!sample) {
        return res.status(404).json({
          success: false,
          message:
            `Sample document "${req.body.sampleId}" not found.`,
        });
      }

      text = sample.content;
      filename = sample.filename;
      mimeType = sample.mimeType;
    }

    // Workflow timing configuration
    const simulatedDelayMs = Math.min(
      Math.max(
        Number(req.body?.simulatedDelayMs) || 0,
        0
      ),
      5000
    );

    const stepTimeoutMs = req.body?.stepTimeoutMs
      ? Math.min(
          Math.max(
            Number(req.body.stepTimeoutMs),
            20
          ),
          30000
        )
      : undefined;

    const workflowTimeoutMs =
      req.body?.workflowTimeoutMs
        ? Math.min(
            Math.max(
              Number(req.body.workflowTimeoutMs),
              50
            ),
            60000
          )
        : undefined;

    const isAsync =
      req.body?.async === true ||
      req.body?.async === 'true' ||
      req.query?.async === 'true';

    const storeDocumentText =
      req.body?.storeDocumentText !== false &&
      req.body?.storeDocumentText !== 'false';

    // External AI transmission remains disabled
    const allowExternalAi = false;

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

    // Asynchronous workflow execution
    if (isAsync) {
      const runSnapshot =
        startLifeAdminWorkflowAsync(db, options);

      return res.status(202).json({
        success: true,
        async: true,
        runId: runSnapshot.id,
        run: runSnapshot,
      });
    }

    // Synchronous workflow execution
    const runResult = await runLifeAdminWorkflow(
      db,
      options
    );

    const httpCode =
      runResult.status === 'Failed' ? 422 : 200;

    return res.status(httpCode).json({
      success:
        runResult.status === 'Completed' ||
        runResult.status === 'Waiting for Approval',

      run: runResult,
    });

  } catch (err) {
    const code =
      err.code === 'KILL_SWITCH_ACTIVE' ||
      err.code === 'CONCURRENT_RUN_ACTIVE'
        ? 409
        : 400;

    return res.status(code).json({
      success: false,
      code: err.code || 'AGENT_ERROR',
      message: err.message,
    });
  }
});

// GET /api/agent/runs
router.get('/runs', (req, res) => {
  const runs = db.prepare(`
    SELECT *
    FROM agent_runs
    ORDER BY createdAt DESC
    LIMIT 50
  `).all();

  res.json({
    success: true,

    runs: runs.map((r) => ({
      ...r,

      killSwitchTriggered: Boolean(
        r.killSwitchTriggered
      ),

      requiresApproval: Boolean(
        r.requiresApproval
      ),
    })),
  });
});

// GET /api/agent/runs/:id
router.get('/runs/:id', (req, res) => {
  const details = getRunDetails(
    db,
    req.params.id
  );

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

// POST /api/agent/runs/:id/approve
router.post('/runs/:id/approve', (req, res) => {
  try {
    const updated = approveRunAction(
      db,
      req.params.id,
      req.body || {}
    );

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Agent run not found.',
      });
    }

    return res.json({
      success: true,
      run: updated,
    });

  } catch (err) {
    const code =
      err.code === 'KILL_SWITCH_ACTIVE' ||
      err.code === 'DUPLICATE_TASK'
        ? 409
        : 400;

    return res.status(code).json({
      success: false,
      code: err.code || 'APPROVAL_ERROR',
      message: err.message,
    });
  }
});

// POST /api/agent/runs/:id/reject
router.post('/runs/:id/reject', (req, res) => {
  try {
    const updated = rejectRunAction(
      db,
      req.params.id,
      req.body?.reason
    );

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Agent run not found.',
      });
    }

    return res.json({
      success: true,
      run: updated,
    });

  } catch (err) {
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }
});

// POST /api/agent/kill
router.post('/kill', (req, res) => {
  const reason =
    req.body?.reason ||
    'Emergency Stop activated from Agent Control Centre';

  const control = activateKillSwitch(
    db,
    reason
  );

  res.json({
    success: true,

    message:
      'Emergency Kill Switch activated. Active workflows stopped and future runs blocked until explicit restart.',

    control: {
      killSwitchActive: Boolean(
        control.killSwitchActive
      ),

      requiresRestart: Boolean(
        control.requiresRestart
      ),

      activatedAt: control.activatedAt,
      reason: control.reason,
    },
  });
});

// POST /api/agent/restart
router.post('/restart', (req, res) => {
  const control = restartController(db);

  res.json({
    success: true,

    message:
      'Agent controller restarted and ready for execution.',

    control: {
      killSwitchActive: Boolean(
        control.killSwitchActive
      ),

      requiresRestart: Boolean(
        control.requiresRestart
      ),

      activatedAt: control.activatedAt,
      reason: control.reason,
    },
  });
});

// GET /api/agent/audit-logs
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

// GET /api/agent/audit-logs/export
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

  res.setHeader(
    'Content-Type',
    'application/json'
  );

  res.setHeader(
    'Content-Disposition',
    'attachment; filename="lifepilot-audit-logs.json"'
  );

  res.send(
    JSON.stringify(payload, null, 2)
  );
});

// GET /api/agent/documents
router.get('/documents', (req, res) => {
  const rows = db.prepare(`
    SELECT
      id,
      filename,
      mimeType,
      sizeBytes,
      docType,
      summary,
      extractedDataJson,
      status,
      createdAt
    FROM documents
    ORDER BY id DESC
    LIMIT 50
  `).all();

  res.json({
    success: true,

    documents: rows.map((d) => ({
      ...d,

      extractedData: JSON.parse(
        d.extractedDataJson || '{}'
      ),
    })),
  });
});

// DELETE /api/agent/documents/:id
router.delete('/documents/:id', (req, res) => {
  const result = db.prepare(`
    DELETE FROM documents
    WHERE id = ?
  `).run(req.params.id);

  if (result.changes === 0) {
    return res.status(404).json({
      success: false,
      message: 'Document not found.',
    });
  }

  return res.json({
    success: true,
    message: 'Local document record deleted.',
  });
});

module.exports = router;