function verifyDatabaseChanges(db, { runId, expectedTaskId, expectedTitle, expectedDueDate, expectedMinReminders = 1 }) {
  const checks = [];

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(expectedTaskId);
  const taskExists = Boolean(task);
  checks.push({ name: 'task_exists', passed: taskExists, detail: taskExists ? `Task #${expectedTaskId} found in SQLite` : 'Task missing' });

  const fieldsMatch = taskExists && task.title === expectedTitle && task.dueDate === expectedDueDate && task.sourceRunId === runId;
  checks.push({
    name: 'task_fields_match',
    passed: fieldsMatch,
    detail: fieldsMatch ? 'Title, dueDate, and sourceRunId match' : 'Task fields mismatch',
  });

  const reminders = db.prepare('SELECT id, type, triggerAt FROM notifications WHERE taskId = ?').all(expectedTaskId);
  const remindersOk = reminders.length >= expectedMinReminders;
  checks.push({
    name: 'reminders_persisted',
    passed: remindersOk,
    detail: `${reminders.length} reminder(s) persisted in SQLite`,
  });

  const allPassed = checks.every((c) => c.passed);

  return {
    verified: allPassed,
    checks,
    summary: allPassed
      ? `Verified task #${expectedTaskId} and ${reminders.length} persistent reminder(s) in SQLite.`
      : 'Database verification failed on one or more checks.',
  };
}

module.exports = {
  verifyDatabaseChanges,
};
