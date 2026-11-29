const express = require('express');
const router = express.Router();
const db = require('../database');

const ALLOWED_PRIORITIES = new Set(['High', 'Medium', 'Low']);
const ALLOWED_CATEGORIES = new Set(['Personal', 'Education', 'Work', 'Health', 'Other']);

function formatTask(task) {
  return {
    ...task,
    completed: Boolean(task.completed),
  };
}

// GET: Retrieve all tasks
router.get('/', (req, res) => {
  const tasks = db.prepare('SELECT * FROM tasks ORDER BY id DESC').all();

  res.json({
    success: true,
    tasks: tasks.map(formatTask),
  });
});

// POST: Create a new task
router.post('/', (req, res) => {
  const {
    title,
    description = '',
    priority = 'Medium',
    category = 'Personal',
    dueDate = '',
    dueTime = '',
    estimatedMinutes = 45,
    scheduledStart = '',
    scheduledEnd = '',
    sourceRunId = '',
  } = req.body;

  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Task title is required',
    });
  }

  const safePriority = ALLOWED_PRIORITIES.has(priority) ? priority : 'Medium';
  const safeCategory = ALLOWED_CATEGORIES.has(category) ? category : 'Personal';
  const safeMinutes = Number.isFinite(Number(estimatedMinutes)) && Number(estimatedMinutes) > 0
    ? Math.min(Number(estimatedMinutes), 480)
    : 45;

  const now = new Date().toISOString();

  const result = db.prepare(`
    INSERT INTO tasks
    (title, description, priority, category, dueDate, dueTime, estimatedMinutes, scheduledStart, scheduledEnd, sourceRunId, completed, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    title.trim(),
    typeof description === 'string' ? description.trim() : '',
    safePriority,
    safeCategory,
    typeof dueDate === 'string' ? dueDate : '',
    typeof dueTime === 'string' ? dueTime : '',
    safeMinutes,
    typeof scheduledStart === 'string' ? scheduledStart : '',
    typeof scheduledEnd === 'string' ? scheduledEnd : '',
    typeof sourceRunId === 'string' ? sourceRunId : '',
    0,
    now,
    now
  );

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(result.lastInsertRowid);

  res.status(201).json({
    success: true,
    message: 'Task created successfully',
    task: formatTask(task),
  });
});

// PUT: Update an existing task
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);

  if (!existing) {
    return res.status(404).json({
      success: false,
      message: 'Task not found',
    });
  }

  const {
    title,
    description,
    priority,
    category,
    dueDate,
    dueTime,
    estimatedMinutes,
    scheduledStart,
    scheduledEnd,
  } = req.body;

  const nextTitle = typeof title === 'string' ? title.trim() : existing.title;
  if (!nextTitle) {
    return res.status(400).json({
      success: false,
      message: 'Task title cannot be empty',
    });
  }

  const nextPriority = priority !== undefined
    ? (ALLOWED_PRIORITIES.has(priority) ? priority : existing.priority)
    : existing.priority;
  const nextCategory = category !== undefined
    ? (ALLOWED_CATEGORIES.has(category) ? category : existing.category)
    : existing.category;
  const nextMinutes = estimatedMinutes !== undefined && Number.isFinite(Number(estimatedMinutes)) && Number(estimatedMinutes) > 0
    ? Math.min(Number(estimatedMinutes), 480)
    : existing.estimatedMinutes;

  const updatedAt = new Date().toISOString();

  db.prepare(`
    UPDATE tasks
    SET title = ?, description = ?, priority = ?, category = ?, dueDate = ?, dueTime = ?,
        estimatedMinutes = ?, scheduledStart = ?, scheduledEnd = ?, updatedAt = ?
    WHERE id = ?
  `).run(
    nextTitle,
    description !== undefined && typeof description === 'string' ? description.trim() : existing.description,
    nextPriority,
    nextCategory,
    dueDate !== undefined && typeof dueDate === 'string' ? dueDate : existing.dueDate,
    dueTime !== undefined && typeof dueTime === 'string' ? dueTime : existing.dueTime,
    nextMinutes,
    scheduledStart !== undefined && typeof scheduledStart === 'string' ? scheduledStart : existing.scheduledStart,
    scheduledEnd !== undefined && typeof scheduledEnd === 'string' ? scheduledEnd : existing.scheduledEnd,
    updatedAt,
    existing.id
  );

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id);

  res.json({
    success: true,
    message: 'Task updated successfully',
    task: formatTask(updated),
  });
});

// PATCH: Complete or undo a task
router.patch('/:id/complete', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);

  if (!task) {
    return res.status(404).json({
      success: false,
      message: 'Task not found',
    });
  }

  const newStatus = task.completed ? 0 : 1;
  const now = new Date().toISOString();
  const completedAt = newStatus === 1 ? now : '';

  db.prepare(
    'UPDATE tasks SET completed = ?, completedAt = ?, updatedAt = ? WHERE id = ?'
  ).run(newStatus, completedAt, now, task.id);

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id);

  res.json({
    success: true,
    message: 'Task status updated',
    task: formatTask(updated),
  });
});

// DELETE: Delete a task
router.delete('/:id', (req, res) => {
  const result = db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);

  if (result.changes === 0) {
    return res.status(404).json({
      success: false,
      message: 'Task not found',
    });
  }

  res.json({
    success: true,
    message: 'Task deleted successfully',
  });
});

module.exports = router;
