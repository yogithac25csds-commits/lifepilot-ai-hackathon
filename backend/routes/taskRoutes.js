
const express = require('express');
const router = express.Router();
const db = require('../database');

// GET: Retrieve all tasks
router.get('/', (req, res) => {
  const tasks = db.prepare(
    'SELECT * FROM tasks ORDER BY id DESC'
  ).all();

  res.json({
    success: true,
    tasks: tasks.map(task => ({
      ...task,
      completed: Boolean(task.completed)
    }))
  });
});

// POST: Create a new task
router.post('/', (req, res) => {
  const { title, description, priority, dueDate } = req.body;

  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Task title is required'
    });
  }

  const createdAt = new Date().toISOString();

  const result = db.prepare(`
    INSERT INTO tasks
    (title, description, priority, dueDate, completed, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    title.trim(),
    description || '',
    priority || 'Medium',
    dueDate || '',
    0,
    createdAt
  );

  const task = db.prepare(
    'SELECT * FROM tasks WHERE id = ?'
  ).get(result.lastInsertRowid);

  res.status(201).json({
    success: true,
    message: 'Task created successfully',
    task: {
      ...task,
      completed: Boolean(task.completed)
    }
  });
});

// PATCH: Complete or undo a task
router.patch('/:id/complete', (req, res) => {
  const task = db.prepare(
    'SELECT * FROM tasks WHERE id = ?'
  ).get(req.params.id);

  if (!task) {
    return res.status(404).json({
      success: false,
      message: 'Task not found'
    });
  }

  const newStatus = task.completed ? 0 : 1;

  db.prepare(
    'UPDATE tasks SET completed = ? WHERE id = ?'
  ).run(newStatus, task.id);

  res.json({
    success: true,
    message: 'Task status updated',
    task: {
      ...task,
      completed: Boolean(newStatus)
    }
  });
});

// DELETE: Delete a task
router.delete('/:id', (req, res) => {
  const result = db.prepare(
    'DELETE FROM tasks WHERE id = ?'
  ).run(req.params.id);

  if (result.changes === 0) {
    return res.status(404).json({
      success: false,
      message: 'Task not found'
    });
  }

  res.json({
    success: true,
    message: 'Task deleted successfully'
  });
});

module.exports = router;
