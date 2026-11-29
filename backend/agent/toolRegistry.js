const { getLocalTodayIso } = require('./safetyValidator');

const ALLOWED_TOOLS = {
  check_duplicate_task: {
    permission: 'READ_ONLY',
    description: 'Check SQLite tasks table for an existing active task with matching title/issuer and due date.',
  },
  create_task: {
    permission: 'WRITE_TASK',
    description: 'Insert a validated Life Admin task into SQLite tasks table.',
  },
  schedule_reminder: {
    permission: 'WRITE_REMINDER',
    description: 'Schedule persistent 24h / 30m / morning reminders in SQLite notifications table.',
  },
  flag_for_approval: {
    permission: 'SAFE_HOLD',
    description: 'Pause workflow and request human approval before mutating tasks.',
  },
};

const DENIED_TOOLS = new Set([
  'execute_shell',
  'run_sql',
  'send_email',
  'execute_payment',
  'delete_files',
  'read_env',
]);

function normalizeTitle(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function executeTool({ db, runId, toolName, input }) {
  if (DENIED_TOOLS.has(toolName) || !ALLOWED_TOOLS[toolName]) {
    const err = new Error(`Tool "${toolName}" is not permitted by LifePilot safety policy.`);
    err.code = 'UNAUTHORIZED_TOOL';
    err.permissionDecision = 'DENY';
    throw err;
  }

  if (toolName === 'check_duplicate_task') {
    const normalizedNew = normalizeTitle(input.title);
    const existingTasks = db
      .prepare('SELECT id, title, dueDate, completed, sourceRunId FROM tasks WHERE dueDate = ? AND completed = 0')
      .all(input.dueDate || '');

    const match = existingTasks.find((t) => {
      const existingNorm = normalizeTitle(t.title);
      return existingNorm === normalizedNew || (normalizedNew.length > 10 && existingNorm.includes(normalizedNew.slice(0, 20)));
    });

    return {
      permissionDecision: 'ALLOW',
      output: {
        isDuplicate: Boolean(match),
        existingTaskId: match ? match.id : null,
        existingTaskTitle: match ? match.title : null,
      },
    };
  }

  if (toolName === 'create_task') {
    const now = new Date().toISOString();
    const result = db.prepare(`
      INSERT INTO tasks
      (title, description, priority, category, dueDate, dueTime, estimatedMinutes, sourceRunId, completed, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      input.title.trim(),
      input.description || '',
      input.priority || 'Medium',
      input.category || 'Personal',
      input.dueDate,
      input.dueTime || '',
      input.estimatedMinutes || 30,
      runId,
      now,
      now
    );

    const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(result.lastInsertRowid);
    return {
      permissionDecision: 'ALLOW',
      output: {
        taskId: created.id,
        title: created.title,
        dueDate: created.dueDate,
        dueTime: created.dueTime,
        priority: created.priority,
        category: created.category,
      },
    };
  }

  if (toolName === 'schedule_reminder') {
    const { taskId, title, dueDate, dueTime } = input;
    const now = new Date().toISOString();
    const scheduled = [];

    const morningRow = db.prepare("SELECT value FROM settings WHERE key = 'morningReminderTime'").get();
    const morningTime = morningRow ? morningRow.value : '09:00';
    const baseTime = dueTime || morningTime;
    const dueDt = new Date(`${dueDate}T${baseTime}:00`);

    if (Number.isNaN(dueDt.getTime())) {
      return {
        permissionDecision: 'ALLOW',
        output: { scheduledCount: 0, reminders: [] },
      };
    }

    const candidates = [];
    // 24 hours before
    const r24 = new Date(dueDt.getTime() - 24 * 60 * 60 * 1000);
    candidates.push({
      type: '24h',
      triggerAt: r24.toISOString(),
      message: `24-hour reminder: ${title} is due on ${dueDate}${dueTime ? ` at ${dueTime}` : ''}.`,
    });

    if (dueTime) {
      // 30 minutes before timed deadline
      const r30 = new Date(dueDt.getTime() - 30 * 60 * 1000);
      candidates.push({
        type: '30m',
        triggerAt: r30.toISOString(),
        message: `30-minute deadline alert: ${title} is due at ${dueTime}.`,
      });
    } else {
      // Morning reminder on due date for untimed tasks
      candidates.push({
        type: 'morning',
        triggerAt: `${dueDate}T${morningTime}:00`,
        message: `Morning reminder (${morningTime}): ${title} is due today (${getLocalTodayIso() === dueDate ? 'today' : dueDate}).`,
      });
    }

    const insertNotif = db.prepare(`
      INSERT OR IGNORE INTO notifications (taskId, dedupeKey, type, title, message, triggerAt, delivered, read, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
    `);

    for (const c of candidates) {
      const dedupeKey = `${taskId}:${dueDate}:${dueTime || 'untimed'}:${c.type}`;
      const info = insertNotif.run(taskId, dedupeKey, c.type, title, c.message, c.triggerAt, now);
      if (info.changes > 0) {
        scheduled.push({ id: info.lastInsertRowid, type: c.type, triggerAt: c.triggerAt, dedupeKey });
      }
    }

    return {
      permissionDecision: 'ALLOW',
      output: {
        scheduledCount: scheduled.length,
        reminders: scheduled,
      },
    };
  }

  if (toolName === 'flag_for_approval') {
    return {
      permissionDecision: 'REQUIRE_APPROVAL',
      output: {
        queuedForApproval: true,
        reason: input.reason || 'Human review required before creating task.',
      },
    };
  }

  return { permissionDecision: 'DENY', output: {} };
}

module.exports = {
  ALLOWED_TOOLS,
  DENIED_TOOLS,
  executeTool,
};
