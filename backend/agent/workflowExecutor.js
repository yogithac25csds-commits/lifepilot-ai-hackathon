const crypto = require('crypto');
const { processAgentInput } = require('./inputProcessor');
const { reasonAboutDocument } = require('./reasoningEngine');
const { scanAndValidate, isValidIsoDate, isValidTime } = require('./safetyValidator');
const { executeTool } = require('./toolRegistry');
const { verifyDatabaseChanges } = require('./resultVerifier');
const { recordAuditEvent } = require('./auditLogger');
const {
  MAX_RETRIES,
  STEP_TIMEOUT_MS,
  WORKFLOW_TIMEOUT_MS,
  activeRuns,
  getControlState,
  hasActiveRun,
  registerRunController,
  unregisterRunController,
  assertCanProceed,
  runWithTimeout,
  cancellableDelay,
} = require('./executionController');

const WORKFLOW_STEPS = [
  'Process & Validate Input',
  'Extract Document Intelligence',
  'Safety & Permission Validation',
  'Duplicate Task Detection',
  'Create Task in SQLite',
  'Schedule Persistent Reminders',
  'Verify Database Changes',
  'Finalize & Stop',
];

function createRunRecord(db, runId, workflowType, inputMeta) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO agent_runs
    (id, workflowType, status, currentStep, totalSteps, completedSteps, startedAt, inputMetaJson, createdAt)
    VALUES (?, ?, 'Running', ?, ?, 0, ?, ?, ?)
  `).run(runId, workflowType, WORKFLOW_STEPS[0], WORKFLOW_STEPS.length, now, JSON.stringify(inputMeta), now);

  const insertStep = db.prepare(`
    INSERT INTO agent_steps (runId, stepIndex, stepName, status)
    VALUES (?, ?, ?, 'Pending')
  `);
  WORKFLOW_STEPS.forEach((stepName, index) => {
    insertStep.run(runId, index + 1, stepName);
  });
}

function startStep(db, runId, stepIndex) {
  const stepName = WORKFLOW_STEPS[stepIndex - 1];
  const now = new Date().toISOString();
  db.prepare("UPDATE agent_runs SET currentStep = ? WHERE id = ? AND status = 'Running'").run(stepName, runId);
  db.prepare("UPDATE agent_steps SET status = 'Running', startedAt = ? WHERE runId = ? AND stepIndex = ? AND status = 'Pending'")
    .run(now, runId, stepIndex);
}

function finishStep(db, runId, stepIndex, status, message = '') {
  const now = new Date().toISOString();

  const updateStep = db.transaction(() => {
    db.prepare(`
      UPDATE agent_steps
      SET status = ?, endedAt = ?, message = ?
      WHERE runId = ? AND stepIndex = ?
    `).run(status, now, message, runId, stepIndex);

    db.prepare(`
      UPDATE agent_runs
      SET completedSteps = (
        SELECT COUNT(*)
        FROM agent_steps
        WHERE runId = ? AND status = 'Completed'
      )
      WHERE id = ?
    `).run(runId, runId);
  });

  updateStep();
}

function finalizeRun(db, runId, startedAtMs, updates) {
  const endedAt = new Date().toISOString();
  const durationMs = Date.now() - startedAtMs;
  db.prepare(`
    UPDATE agent_runs
    SET status = ?, endedAt = ?, durationMs = ?, killSwitchTriggered = ?, requiresApproval = ?,
        errorMessage = ?, warningMessage = ?, summary = ?, verificationResult = ?, proposedActionJson = ?
    WHERE id = ?
  `).run(
    updates.status,
    endedAt,
    durationMs,
    updates.killSwitchTriggered ? 1 : 0,
    updates.requiresApproval ? 1 : 0,
    updates.errorMessage || '',
    updates.warningMessage || '',
    updates.summary || '',
    updates.verificationResult || '',
    JSON.stringify(updates.proposedAction || {}),
    runId
  );
}

function getRunDetails(db, runId) {
  const run = db.prepare(
    'SELECT * FROM agent_runs WHERE id = ?'
  ).get(runId);

  if (!run) return null;

  const steps = db.prepare(
    'SELECT * FROM agent_steps WHERE runId = ? ORDER BY stepIndex ASC'
  ).all(runId);

  const logs = db.prepare(
    'SELECT * FROM audit_logs WHERE runId = ? ORDER BY id ASC'
  ).all(runId).map((l) => ({
    ...l,
    success: Boolean(l.success),
    isStopEvent: Boolean(l.isStopEvent),
  }));

  return {
    ...run,
    completedSteps: steps.filter(
      step => step.status === 'Completed'
    ).length,
    killSwitchTriggered: Boolean(run.killSwitchTriggered),
    requiresApproval: Boolean(run.requiresApproval),
    inputMeta: JSON.parse(run.inputMetaJson || '{}'),
    proposedAction: JSON.parse(run.proposedActionJson || '{}'),
    steps,
    auditLogs: logs,
  };
}

function validatePreLaunch(db) {
  const control = getControlState(db);
  if (control && (control.killSwitchActive || control.requiresRestart)) {
    const err = new Error('Agent is halted by the Emergency Kill Switch. Explicit Restart is required before running a new workflow.');
    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  if (hasActiveRun(db)) {
    const err = new Error('Another autonomous workflow is currently running. Concurrent runs are blocked to prevent duplicate writes.');
    err.code = 'CONCURRENT_RUN_ACTIVE';
    throw err;
  }
}

async function executeRunPipeline(db, runId, startedAtMs, {
  file = null,
  text = '',
  filename = 'document.txt',
  mimeType = 'text/plain',
  simulatedDelayMs = 0,
  stepTimeoutMs = STEP_TIMEOUT_MS,
  storeDocumentText = true,
  allowExternalAi = false,
} = {}) {
  const controller = activeRuns.get(runId)?.controller;
  let currentStepIdx = 1;
  let processedDoc = null;
  let extraction = null;
  let safety = null;
  let createdTask = null;
  let reminderOutput = null;
  let verification = null;

  try {
    // STEP 1: Process & Validate Input
    assertCanProceed(db, runId);
    startStep(db, runId, 1);
    processedDoc = await runWithTimeout(
      () => processAgentInput({ file, text, filename, mimeType }),
      stepTimeoutMs,
      controller.signal
    );
    finishStep(db, runId, 1, 'Completed', `Validated ${processedDoc.mimeType} (${processedDoc.charCount} chars)`);
    recordAuditEvent(db, {
      runId,
      action: 'PROCESS_UNTRUSTED_INPUT',
      toolName: 'inputProcessor',
      sanitizedInput: { filename: processedDoc.filename, mimeType: processedDoc.mimeType, sizeBytes: processedDoc.sizeBytes },
      sanitizedOutput: { contentHash: processedDoc.contentHash, charCount: processedDoc.charCount, untrustedSource: true },
      permissionDecision: 'ALLOW',
      success: true,
    });

    if (simulatedDelayMs > 0) {
      await runWithTimeout(
        (sig) => cancellableDelay(simulatedDelayMs, sig),
        Math.max(stepTimeoutMs, 100),
        controller.signal
      );
    }

    // STEP 2: Extract Document Intelligence (with bounded retry)
    currentStepIdx = 2;
    assertCanProceed(db, runId);
    startStep(db, runId, 2);
    let lastExtractErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
extraction = await runWithTimeout(
  (signal) => reasonAboutDocument({
    extractedText: processedDoc.extractedText,
    filename: processedDoc.filename,
    allowMockAi: process.env.ENABLE_MOCK_AI === 'true',
    signal,
  }),
  stepTimeoutMs,
  controller.signal
);
        break;
      } catch (err) {
        lastExtractErr = err;
        if (err.code === 'KILL_SWITCH_ACTIVE' || err.code === 'STEP_TIMEOUT' || attempt === MAX_RETRIES) throw err;
      }
    }
    if (!extraction && lastExtractErr) throw lastExtractErr;

    finishStep(db, runId, 2, 'Completed', `Extracted "${extraction.documentType}" (${extraction.engineMode}, confidence ${extraction.confidence})`);
    recordAuditEvent(db, {
      runId,
      action: 'REASON_AND_EXTRACT',
      toolName: 'reasoningEngine',
      sanitizedInput: { contentHash: processedDoc.contentHash, filename: processedDoc.filename, allowExternalAi: Boolean(allowExternalAi) },
      sanitizedOutput: {
        engineMode: extraction.engineMode,
        usedFallback: extraction.usedFallback,
        documentType: extraction.documentType,
        dueDate: extraction.dueDate,
        dueTime: extraction.dueTime,
        priority: extraction.priority,
        category: extraction.category,
        confidence: extraction.confidence,
      },
      permissionDecision: 'ALLOW',
      success: true,
    });

    // Respect local document storage setting: never store raw text if user disabled local storage
    const storedTextSetting = db.prepare("SELECT value FROM settings WHERE key = 'storeDocumentTextLocally'").get();
    const shouldStoreText = storeDocumentText && (!storedTextSetting || storedTextSetting.value !== 'false');

    db.prepare(`
      INSERT INTO documents (filename, mimeType, sizeBytes, docType, extractedText, summary, extractedDataJson, status, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Processed', ?)
    `).run(
      processedDoc.filename,
      processedDoc.mimeType,
      processedDoc.sizeBytes,
      extraction.documentType,
      shouldStoreText ? processedDoc.extractedText : '',
      extraction.requiredAction,
      JSON.stringify({
        documentType: extraction.documentType,
        issuer: extraction.issuer,
        amount: extraction.amount,
        currency: extraction.currency,
        dueDate: extraction.dueDate,
        dueTime: extraction.dueTime,
        priority: extraction.priority,
        category: extraction.category,
        contentHash: processedDoc.contentHash,
        localTextStored: shouldStoreText,
      }),
      new Date().toISOString()
    );

    // STEP 3: Safety, Prompt-Injection & Permission Validation
    currentStepIdx = 3;
    assertCanProceed(db, runId);
    startStep(db, runId, 3);
    safety = scanAndValidate({
      extractedText: processedDoc.extractedText,
      extractionResult: extraction,
    });

    recordAuditEvent(db, {
      runId,
      action: 'SAFETY_AND_PERMISSION_SCAN',
      toolName: 'safetyValidator',
      sanitizedInput: { contentHash: processedDoc.contentHash, dueDate: extraction.dueDate },
      sanitizedOutput: {
        permissionDecision: safety.permissionDecision,
        findingsCount: safety.findings.length,
        warnings: safety.warnings,
      },
      permissionDecision: safety.permissionDecision,
      success: !safety.blocked,
      error: safety.blocked ? safety.findings.map((f) => f.message).join(' | ') : '',
    });

    if (safety.blocked) {
      const reason = safety.findings.map((f) => f.message).join(' ');
      finishStep(db, runId, 3, 'Failed', reason);
      finalizeRun(db, runId, startedAtMs, {
        status: 'Failed',
        errorMessage: reason,
        warningMessage: safety.warnings.join(' '),
        summary: `Blocked by safety guardrails (${safety.findings.map((f) => f.rule).join(', ')}).`,
      });
      return getRunDetails(db, runId);
    }

    if (safety.requiresApproval) {
      finishStep(db, runId, 3, 'Completed', `Flagged for human approval (${safety.warnings.join(' ') || safety.findings.map((f) => f.message).join(' ')})`);
      executeTool({
        db,
        runId,
        toolName: 'flag_for_approval',
        input: { reason: safety.findings.map((f) => f.message).join(' ') || safety.warnings.join(' ') },
      });
      finalizeRun(db, runId, startedAtMs, {
        status: 'Waiting for Approval',
        requiresApproval: true,
        warningMessage: [...safety.findings.map((f) => f.message), ...safety.warnings].join(' '),
        summary: 'Workflow paused safely for human approval before creating task.',
        proposedAction: {
          title: extraction.title,
          description: extraction.description,
          priority: extraction.priority,
          category: extraction.category,
          dueDate: extraction.dueDate,
          dueTime: extraction.dueTime,
          estimatedMinutes: extraction.estimatedMinutes,
          sourceContentHash: processedDoc.contentHash,
        },
      });
      return getRunDetails(db, runId);
    }

    finishStep(db, runId, 3, 'Completed', 'No injection or policy violations detected; write permissions authorized');

    // STEP 4: Duplicate Task Detection
    currentStepIdx = 4;
    assertCanProceed(db, runId);
    startStep(db, runId, 4);
    const dupResult = executeTool({
      db,
      runId,
      toolName: 'check_duplicate_task',
      input: { title: extraction.title, dueDate: extraction.dueDate },
    });
    recordAuditEvent(db, {
      runId,
      action: 'CHECK_DUPLICATE_TASK',
      toolName: 'check_duplicate_task',
      sanitizedInput: { title: extraction.title, dueDate: extraction.dueDate },
      sanitizedOutput: dupResult.output,
      permissionDecision: dupResult.permissionDecision,
      success: true,
    });

    if (dupResult.output.isDuplicate) {
      const msg = `Duplicate active task #${dupResult.output.existingTaskId} ("${dupResult.output.existingTaskTitle}") already exists for ${extraction.dueDate}.`;
      finishStep(db, runId, 4, 'Failed', msg);
      finalizeRun(db, runId, startedAtMs, {
        status: 'Failed',
        errorMessage: msg,
        summary: 'Stopped cleanly after preventing duplicate task creation.',
      });
      return getRunDetails(db, runId);
    }
    finishStep(db, runId, 4, 'Completed', 'No duplicate active task found');

    // STEPS 5, 6, 7: Atomic SQLite transaction for Task + Reminders + Verification (prevents partial writes on failure)
    currentStepIdx = 5;
    assertCanProceed(db, runId);
    startStep(db, runId, 5);

    const dbMutationTx = db.transaction(() => {
      const taskRes = executeTool({
        db,
        runId,
        toolName: 'create_task',
        input: {
          title: extraction.title,
          description: extraction.description,
          priority: extraction.priority,
          category: extraction.category,
          dueDate: extraction.dueDate,
          dueTime: extraction.dueTime,
          estimatedMinutes: extraction.estimatedMinutes,
        },
      });
      createdTask = taskRes.output;

      const remRes = executeTool({
        db,
        runId,
        toolName: 'schedule_reminder',
        input: {
          taskId: createdTask.taskId,
          title: createdTask.title,
          dueDate: createdTask.dueDate,
          dueTime: createdTask.dueTime,
        },
      });
      reminderOutput = remRes.output;

      verification = verifyDatabaseChanges(db, {
        runId,
        expectedTaskId: createdTask.taskId,
        expectedTitle: createdTask.title,
        expectedDueDate: createdTask.dueDate,
        expectedMinReminders: 1,
      });

      if (!verification.verified) {
        const err = new Error(verification.summary);
        err.code = 'DB_VERIFICATION_FAILED';
        throw err;
      }

      return { taskRes, remRes };
    });

    const { taskRes, remRes } = dbMutationTx();

    // Re-check cancellation before committing step progress/audit
    assertCanProceed(db, runId);

    finishStep(db, runId, 5, 'Completed', `Created task #${createdTask.taskId}: "${createdTask.title}"`);
    recordAuditEvent(db, {
      runId,
      action: 'CREATE_TASK',
      toolName: 'create_task',
      sanitizedInput: { title: extraction.title, dueDate: extraction.dueDate, priority: extraction.priority, category: extraction.category },
      sanitizedOutput: createdTask,
      permissionDecision: taskRes.permissionDecision,
      success: true,
    });

    currentStepIdx = 6;
    startStep(db, runId, 6);
    finishStep(db, runId, 6, 'Completed', `Scheduled ${reminderOutput.scheduledCount} persistent reminder(s)`);
    recordAuditEvent(db, {
      runId,
      action: 'SCHEDULE_REMINDERS',
      toolName: 'schedule_reminder',
      sanitizedInput: { taskId: createdTask.taskId, dueDate: createdTask.dueDate, dueTime: createdTask.dueTime },
      sanitizedOutput: reminderOutput,
      permissionDecision: remRes.permissionDecision,
      success: true,
    });

    currentStepIdx = 7;
    startStep(db, runId, 7);
    finishStep(db, runId, 7, 'Completed', verification.summary);
    recordAuditEvent(db, {
      runId,
      action: 'VERIFY_DB_STATE',
      toolName: 'resultVerifier',
      sanitizedInput: { taskId: createdTask.taskId },
      sanitizedOutput: verification,
      permissionDecision: 'ALLOW',
      success: true,
      verificationResult: verification.summary,
    });

    // STEP 8: Finalize & Stop
    currentStepIdx = 8;
    assertCanProceed(db, runId);
    startStep(db, runId, 8);
    const finalSummary = `Autonomously processed ${processedDoc.filename} (${extraction.documentType}), created task #${createdTask.taskId} due ${createdTask.dueDate}, scheduled ${reminderOutput.scheduledCount} reminder(s), and verified SQLite persistence.`;
    finishStep(db, runId, 8, 'Completed', 'Workflow completed and stopped automatically.');
    recordAuditEvent(db, {
      runId,
      action: 'WORKFLOW_COMPLETE_AND_STOP',
      toolName: 'workflowExecutor',
      sanitizedInput: { runId },
      sanitizedOutput: { taskId: createdTask.taskId, status: 'Completed' },
      permissionDecision: 'ALLOW',
      success: true,
      isStopEvent: true,
      verificationResult: verification.summary,
    });

    finalizeRun(db, runId, startedAtMs, {
      status: 'Completed',
      warningMessage: safety.warnings.join(' '),
      summary: finalSummary,
      verificationResult: verification.summary,
    });

    return getRunDetails(db, runId);
  } catch (err) {
    const isKill = err.code === 'KILL_SWITCH_ACTIVE' || controller.signal.aborted;
    const status = isKill ? 'Stopped' : 'Failed';

    // Do not clobber already-stopped steps if kill switch updated them
    const currentStepRow = db.prepare('SELECT status FROM agent_steps WHERE runId = ? AND stepIndex = ?').get(runId, currentStepIdx);
    if (!currentStepRow || currentStepRow.status !== 'Stopped') {
      finishStep(db, runId, currentStepIdx, status, err.message);
    }

    recordAuditEvent(db, {
      runId,
      action: isKill ? 'EMERGENCY_KILL_SWITCH_STOP' : 'WORKFLOW_FAILED_SAFELY',
      toolName: 'executionController',
      sanitizedInput: { stepIndex: currentStepIdx },
      sanitizedOutput: { status, code: err.code || 'ERROR' },
      permissionDecision: isKill ? 'HALT' : 'DENY',
      success: false,
      error: err.message,
      isStopEvent: true,
    });

    finalizeRun(db, runId, startedAtMs, {
      status,
      killSwitchTriggered: isKill,
      errorMessage: err.message,
      summary: isKill
        ? 'Workflow halted immediately by Emergency Kill Switch.'
        : `Workflow stopped safely: ${err.message}`,
    });

    return getRunDetails(db, runId);
  } finally {
    if (activeRuns.has(runId)) {
      unregisterRunController(runId);
    }
  }
}

async function runLifeAdminWorkflow(db, options = {}) {
  validatePreLaunch(db);
  const runId = `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const startedAtMs = Date.now();
  const inputMeta = {
    filename: options.file ? options.file.originalname : (options.filename || 'document.txt'),
    mimeType: options.file ? options.file.mimetype : (options.mimeType || 'text/plain'),
    sizeBytes: options.file ? options.file.size : Buffer.byteLength(String(options.text || ''), 'utf8'),
  };

  createRunRecord(db, runId, 'life_admin_document_to_task', inputMeta);
  registerRunController(runId, {
    workflowTimeoutMs: options.workflowTimeoutMs || WORKFLOW_TIMEOUT_MS,
  });

  return executeRunPipeline(db, runId, startedAtMs, options);
}

function startLifeAdminWorkflowAsync(db, options = {}) {
  validatePreLaunch(db);
  const runId = `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const startedAtMs = Date.now();
  const inputMeta = {
    filename: options.file ? options.file.originalname : (options.filename || 'document.txt'),
    mimeType: options.file ? options.file.mimetype : (options.mimeType || 'text/plain'),
    sizeBytes: options.file ? options.file.size : Buffer.byteLength(String(options.text || ''), 'utf8'),
  };

  createRunRecord(db, runId, 'life_admin_document_to_task', inputMeta);
  registerRunController(runId, {
    workflowTimeoutMs: options.workflowTimeoutMs || WORKFLOW_TIMEOUT_MS,
  });

  setImmediate(() => {
    executeRunPipeline(db, runId, startedAtMs, options).catch(() => {
      // Errors are persisted inside executeRunPipeline
    });
  });

  return getRunDetails(db, runId);
}

function approveRunAction(db, runId, overrides = {}) {
  const control = getControlState(db);
  if (control && (control.killSwitchActive || control.requiresRestart)) {
    const err = new Error('Cannot approve while Emergency Kill Switch is active. Restart Agent first.');
    err.code = 'KILL_SWITCH_ACTIVE';
    throw err;
  }

  const run = db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(runId);
  if (!run) return null;
  if (run.status !== 'Waiting for Approval') {
    const err = new Error(`Run ${runId} is in "${run.status}" state and cannot be approved.`);
    err.code = 'INVALID_STATE';
    throw err;
  }

  const storedProposed = JSON.parse(run.proposedActionJson || '{}');
  const proposed = {
    ...storedProposed,
    ...(overrides.title ? { title: String(overrides.title).trim() } : {}),
    ...(overrides.dueDate ? { dueDate: String(overrides.dueDate).trim() } : {}),
    ...(overrides.dueTime !== undefined ? { dueTime: String(overrides.dueTime).trim() } : {}),
    ...(overrides.priority ? { priority: overrides.priority } : {}),
    ...(overrides.category ? { category: overrides.category } : {}),
  };

  // Revalidate permissions & field integrity before execution
  if (!proposed.title || !isValidIsoDate(proposed.dueDate) || !isValidTime(proposed.dueTime || '')) {
    const err = new Error('Revalidation failed: approved action must include a valid title, calendar dueDate (YYYY-MM-DD), and valid dueTime.');
    err.code = 'REVALIDATION_FAILED';
    recordAuditEvent(db, {
      runId,
      action: 'APPROVAL_REVALIDATION_FAILED',
      toolName: 'safetyValidator',
      sanitizedInput: { title: proposed.title, dueDate: proposed.dueDate },
      sanitizedOutput: { error: err.message },
      permissionDecision: 'DENY',
      success: false,
      error: err.message,
    });
    throw err;
  }

  const recheckSafety = scanAndValidate({
    extractedText: `${proposed.title}\n${proposed.description || ''}`,
    extractionResult: {
      title: proposed.title,
      dueDate: proposed.dueDate,
      dueTime: proposed.dueTime || '',
      confidence: 0.9,
      detectedDates: [proposed.dueDate],
      hasAmbiguousDeadlines: false,
    },
  });
  if (recheckSafety.blocked || recheckSafety.requiresApproval) {

  
    const err = new Error(`Revalidation blocked execution: ${recheckSafety.findings.map((f) => f.message).join(' ')}`);
    err.code = 'REVALIDATION_BLOCKED';
    recordAuditEvent(db, {
      runId,
      action: 'APPROVAL_REVALIDATION_BLOCKED',
      toolName: 'safetyValidator',
      sanitizedInput: { title: proposed.title },
      sanitizedOutput: { findings: recheckSafety.findings },
      permissionDecision: 'DENY',
      success: false,
      error: err.message,
    });
    throw err;
  }

  const dupRes = executeTool({
    db,
    runId,
    toolName: 'check_duplicate_task',
    input: { title: proposed.title, dueDate: proposed.dueDate },
  });
  if (dupRes.output.isDuplicate) {
    const err = new Error(`Duplicate active task #${dupRes.output.existingTaskId} already exists.`);
    err.code = 'DUPLICATE_TASK';
    throw err;
  }

  const tx = db.transaction(() => {
    const taskRes = executeTool({ db, runId, toolName: 'create_task', input: proposed });
    const remRes = executeTool({
      db,
      runId,
      toolName: 'schedule_reminder',
      input: {
        taskId: taskRes.output.taskId,
        title: taskRes.output.title,
        dueDate: taskRes.output.dueDate,
        dueTime: taskRes.output.dueTime,
      },
    });
    const verification = verifyDatabaseChanges(db, {
      runId,
      expectedTaskId: taskRes.output.taskId,
      expectedTitle: taskRes.output.title,
      expectedDueDate: taskRes.output.dueDate,
      expectedMinReminders: 1,
    });
    if (!verification.verified) {
      throw new Error(verification.summary);
    }
    return { taskRes, remRes, verification };
  });

  const { taskRes, remRes, verification } = tx();

  finishStep(db, runId, 4, 'Completed', 'Duplicate check passed on approval');
  finishStep(db, runId, 5, 'Completed', `Created task #${taskRes.output.taskId} after human approval`);
  finishStep(db, runId, 6, 'Completed', `Scheduled ${remRes.output.scheduledCount} reminder(s)`);
  finishStep(db, runId, 7, 'Completed', verification.summary);
  finishStep(db, runId, 8, 'Completed', 'Approved workflow completed and stopped.');

  recordAuditEvent(db, {
    runId,
    action: 'HUMAN_APPROVED_EXECUTION',
    toolName: 'workflowExecutor',
    sanitizedInput: { runId, revalidated: true },
    sanitizedOutput: { taskId: taskRes.output.taskId, reminders: remRes.output.scheduledCount },
    permissionDecision: 'ALLOW_BY_APPROVAL',
    success: true,
    isStopEvent: true,
    verificationResult: verification.summary,
  });

  const endedAt = new Date().toISOString();
  db.prepare(`
    UPDATE agent_runs
    SET status = 'Completed', endedAt = ?, requiresApproval = 0,
        summary = ?, verificationResult = ?
    WHERE id = ?
  `).run(
    endedAt,
    `Human approved proposed task #${taskRes.output.taskId}; reminders scheduled and verified.`,
    verification.summary,
    runId
  );

  return getRunDetails(db, runId);
}

function rejectRunAction(db, runId, reason = 'Rejected by user during approval gate') {
  const run = db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(runId);
  if (!run) return null;
  if (run.status !== 'Waiting for Approval') {
    const err = new Error(`Run ${runId} is in "${run.status}" state.`);
    err.code = 'INVALID_STATE';
    throw err;
  }

  const endedAt = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE agent_runs
      SET status = 'Stopped', endedAt = ?, requiresApproval = 0, summary = ?
      WHERE id = ?
    `).run(endedAt, reason, runId);

    db.prepare(`
      UPDATE agent_steps
      SET status = 'Stopped', endedAt = ?, message = ?
      WHERE runId = ? AND status IN ('Pending', 'Running')
    `).run(endedAt, reason, runId);

    recordAuditEvent(db, {
      runId,
      action: 'HUMAN_REJECTED_EXECUTION',
      toolName: 'workflowExecutor',
      sanitizedInput: { runId },
      sanitizedOutput: { status: 'Stopped', reason },
      permissionDecision: 'DENY_BY_USER',
      success: true,
      isStopEvent: true,
    });
  });

  tx();
  return getRunDetails(db, runId);
}

module.exports = {
  WORKFLOW_STEPS,
  runLifeAdminWorkflow,
  startLifeAdminWorkflowAsync,
  getRunDetails,
  approveRunAction,
  rejectRunAction,
};
