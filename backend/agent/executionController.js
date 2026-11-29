const MAX_STEPS = 8;
const MAX_RETRIES = 1;
const STEP_TIMEOUT_MS = 10000;
const WORKFLOW_TIMEOUT_MS = 30000;

const activeRuns = new Map();

function getControlState(db) {
  return db.prepare('SELECT * FROM agent_control WHERE id = 1').get();
}

function registerRunController(runId) {
  const controller = new AbortController();
  activeRuns.set(runId, {
    controller,
    startedAtMs: Date.now(),
    stepCount: 0,
  });
  return controller;
}

function unregisterRunController(runId) {
  activeRuns.delete(runId);
}

function assertCanProceed(db, runId) {
  const control = getControlState(db);
  if (control && (control.killSwitchActive || control.requiresRestart)) {
    const err = new Error(control.reason || 'Emergency Kill Switch is active. Agent execution halted.');
    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  const runEntry = activeRuns.get(runId);
  if (!runEntry) return;

  if (runEntry.controller.signal.aborted) {
    const err = new Error('Workflow aborted by Emergency Kill Switch.');
    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  if (Date.now() - runEntry.startedAtMs > WORKFLOW_TIMEOUT_MS) {
    const err = new Error(`Workflow exceeded maximum execution timeout (${WORKFLOW_TIMEOUT_MS}ms).`);
    err.code = 'WORKFLOW_TIMEOUT';
    throw err;
  }

  runEntry.stepCount += 1;
  if (runEntry.stepCount > MAX_STEPS) {
    const err = new Error(`Workflow exceeded maximum allowed steps (${MAX_STEPS}).`);
    err.code = 'MAX_STEPS_EXCEEDED';
    throw err;
  }
}

async function runWithTimeout(fn, timeoutMs = STEP_TIMEOUT_MS, abortSignal = null) {
  return new Promise((resolve, reject) => {
    if (abortSignal && abortSignal.aborted) {
      const err = new Error('Operation cancelled by Emergency Kill Switch.');
      err.code = 'KILL_SWITCH_ACTIVE';
      reject(err);
      return;
    }

    const timer = setTimeout(() => {
      const err = new Error(`Step timed out after ${timeoutMs}ms.`);
      err.code = 'STEP_TIMEOUT';
      reject(err);
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Operation cancelled by Emergency Kill Switch.');
      err.code = 'KILL_SWITCH_ACTIVE';
      reject(err);
    };

    if (abortSignal) {
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    Promise.resolve()
      .then(fn)
      .then((res) => {
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

function activateKillSwitch(db, reason = 'Emergency Stop triggered by user') {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE agent_control
    SET killSwitchActive = 1, requiresRestart = 1, activatedAt = ?, reason = ?, updatedAt = ?
    WHERE id = 1
  `).run(now, reason, now);

  // Abort all active in-flight runs
  for (const [, entry] of activeRuns.entries()) {
    entry.controller.abort();
  }

  // Mark any Running/Waiting runs in DB as Stopped
  db.prepare(`
    UPDATE agent_runs
    SET status = 'Stopped', killSwitchTriggered = 1, endedAt = ?, errorMessage = ?
    WHERE status IN ('Running', 'Waiting for Approval')
  `).run(now, reason);

  return getControlState(db);
}

function restartController(db) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE agent_control
    SET killSwitchActive = 0, requiresRestart = 0, reason = '', updatedAt = ?
    WHERE id = 1
  `).run(now);
  return getControlState(db);
}

module.exports = {
  MAX_STEPS,
  MAX_RETRIES,
  STEP_TIMEOUT_MS,
  WORKFLOW_TIMEOUT_MS,
  activeRuns,
  getControlState,
  registerRunController,
  unregisterRunController,
  assertCanProceed,
  runWithTimeout,
  activateKillSwitch,
  restartController,
};
