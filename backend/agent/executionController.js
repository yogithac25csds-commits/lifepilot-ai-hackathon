const { recordAuditEvent } = require('./auditLogger');

const MAX_STEPS = 8;
const MAX_RETRIES = 1;
const DEFAULT_STEP_TIMEOUT_MS = 10000;
const DEFAULT_WORKFLOW_TIMEOUT_MS = 30000;

const activeRuns = new Map();

function getControlState(db) {
  return db.prepare(
    'SELECT * FROM agent_control WHERE id = 1'
  ).get();
}

function hasActiveRun(db) {
  if (activeRuns.size > 0) return true;

  const dbRunning = db.prepare(
    "SELECT id FROM agent_runs WHERE status = 'Running' LIMIT 1"
  ).get();

  return Boolean(dbRunning);
}

function registerRunController(
  runId,
  {
    maxSteps = MAX_STEPS,
    workflowTimeoutMs = DEFAULT_WORKFLOW_TIMEOUT_MS
  } = {}
) {
  const controller = new AbortController();

  activeRuns.set(runId, {
    controller,
    startedAtMs: Date.now(),
    stepCount: 0,
    maxSteps,
    workflowTimeoutMs,
  });

  return controller;
}

function unregisterRunController(runId) {
  activeRuns.delete(runId);
}

function assertCanProceed(db, runId) {
  const control = getControlState(db);

  if (
    control &&
    (control.killSwitchActive || control.requiresRestart)
  ) {
    const err = new Error(
      control.reason ||
      'Emergency Kill Switch is active. Agent execution halted.'
    );

    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  const runEntry = activeRuns.get(runId);

  if (!runEntry) return;

  if (runEntry.controller.signal.aborted) {
    const err = new Error(
      'Workflow aborted by Emergency Kill Switch.'
    );

    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  if (
    Date.now() - runEntry.startedAtMs >
    runEntry.workflowTimeoutMs
  ) {
    const err = new Error(
      `Workflow exceeded maximum execution timeout (${runEntry.workflowTimeoutMs}ms).`
    );

    err.code = 'WORKFLOW_TIMEOUT';
    throw err;
  }

  runEntry.stepCount += 1;

  if (runEntry.stepCount > runEntry.maxSteps) {
    const err = new Error(
      `Workflow exceeded maximum allowed steps (${runEntry.maxSteps}).`
    );

    err.code = 'MAX_STEPS_EXCEEDED';
    throw err;
  }
}

// Updated timeout and cancellation controller

async function runWithTimeout(
  fn,
  timeoutMs = DEFAULT_STEP_TIMEOUT_MS,
  abortSignal = null
) {
  return new Promise((resolve, reject) => {
    const stepController = new AbortController();

    let settled = false;
    let timer;

    const cleanup = () => {
      clearTimeout(timer);

      if (abortSignal) {
        abortSignal.removeEventListener('abort', onAbort);
      }
    };

    const fail = (code, message) => {
      if (settled) return;

      settled = true;
      cleanup();

      const err = new Error(message);
      err.code = code;

      stepController.abort(err);
      reject(err);
    };

    const onAbort = () => {
      fail(
        'KILL_SWITCH_ACTIVE',
        'Operation cancelled by Emergency Kill Switch.'
      );
    };

    if (abortSignal?.aborted) {
      onAbort();
      return;
    }

    if (abortSignal) {
      abortSignal.addEventListener('abort', onAbort, {
        once: true
      });
    }

    timer = setTimeout(() => {
      fail(
        'STEP_TIMEOUT',
        `Step timed out after ${timeoutMs}ms.`
      );
    }, timeoutMs);

    Promise.resolve()
      .then(() => {
        if (settled) return;

        return fn(stepController.signal);
      })
      .then((result) => {
        if (settled) return;

        settled = true;
        cleanup();
        resolve(result);
      })
      .catch((err) => {
        if (settled) return;

        settled = true;
        cleanup();
        reject(err);
      });
  });
}

function cancellableDelay(ms, abortSignal) {
  return new Promise((resolve, reject) => {
    if (!ms || ms <= 0) {
      resolve();
      return;
    }

    if (abortSignal && abortSignal.aborted) {
      const err = new Error(
        'Operation cancelled by Emergency Kill Switch.'
      );

      err.code = 'KILL_SWITCH_ACTIVE';
      reject(err);
      return;
    }

    const timer = setTimeout(() => {
      if (abortSignal) {
        abortSignal.removeEventListener('abort', onAbort);
      }

      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);

      const err = new Error(
        'Operation cancelled by Emergency Kill Switch.'
      );

      err.code = 'KILL_SWITCH_ACTIVE';
      reject(err);
    };

    if (abortSignal) {
      abortSignal.addEventListener('abort', onAbort, {
        once: true
      });
    }
  });
}

// Emergency Kill Switch

function activateKillSwitch(
  db,
  reason = 'Emergency Stop triggered by user'
) {
  const now = new Date().toISOString();

  const impactedRuns = db.prepare(`
    SELECT id FROM agent_runs
    WHERE status IN ('Running', 'Waiting for Approval')
  `).all();

  db.prepare(`
    UPDATE agent_control
    SET killSwitchActive = 1,
        requiresRestart = 1,
        activatedAt = ?,
        reason = ?,
        updatedAt = ?
    WHERE id = 1
  `).run(now, reason, now);

  // Abort all active workflows

  for (const [, entry] of activeRuns.entries()) {
    entry.controller.abort();
  }

  // Persist stopped state

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE agent_runs
      SET status = 'Stopped',
          killSwitchTriggered = 1,
          requiresApproval = 0,
          endedAt = ?,
          errorMessage = ?
      WHERE status IN ('Running', 'Waiting for Approval')
    `).run(now, reason);

    for (const r of impactedRuns) {
      db.prepare(`
        UPDATE agent_steps
        SET status = 'Stopped',
            endedAt = ?,
            message = ?
        WHERE runId = ?
          AND status IN ('Running', 'Pending')
      `).run(
        now,
        `Stopped by Emergency Kill Switch: ${reason}`,
        r.id
      );
      db.prepare(`
  UPDATE agent_runs
  SET completedSteps = (
    SELECT COUNT(*)
    FROM agent_steps
    WHERE runId = ? AND status = 'Completed'
  )
  WHERE id = ?
`).run(r.id, r.id);

      recordAuditEvent(db, {
        runId: r.id,
        action: 'EMERGENCY_KILL_SWITCH_ACTIVATED',
        toolName: 'executionController',
        sanitizedInput: { reason },
        sanitizedOutput: {
          status: 'Stopped',
          requiresRestart: true
        },
        permissionDecision: 'HALT',
        success: false,
        error: reason,
        isStopEvent: true,
      });
    }

    if (impactedRuns.length === 0) {
      recordAuditEvent(db, {
        runId: 'system_control',
        action: 'EMERGENCY_KILL_SWITCH_ACTIVATED',
        toolName: 'executionController',
        sanitizedInput: { reason },
        sanitizedOutput: {
          status: 'Stopped',
          requiresRestart: true
        },
        permissionDecision: 'HALT',
        success: true,
        isStopEvent: true,
      });
    }
  });

  tx();

  return getControlState(db);
}

// Restart Agent

function restartController(db) {
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE agent_control
    SET killSwitchActive = 0,
        requiresRestart = 0,
        reason = '',
        updatedAt = ?
    WHERE id = 1
  `).run(now);

  recordAuditEvent(db, {
    runId: 'system_control',
    action: 'AGENT_CONTROLLER_RESTARTED',
    toolName: 'executionController',
    sanitizedInput: {},
    sanitizedOutput: {
      killSwitchActive: false,
      requiresRestart: false
    },
    permissionDecision: 'ALLOW',
    success: true,
  });

  return getControlState(db);
}

module.exports = {
  MAX_STEPS,
  MAX_RETRIES,
  STEP_TIMEOUT_MS: DEFAULT_STEP_TIMEOUT_MS,
  WORKFLOW_TIMEOUT_MS: DEFAULT_WORKFLOW_TIMEOUT_MS,
  activeRuns,
  getControlState,
  hasActiveRun,
  registerRunController,
  unregisterRunController,
  assertCanProceed,
  runWithTimeout,
  cancellableDelay,
  activateKillSwitch,
  restartController,
};