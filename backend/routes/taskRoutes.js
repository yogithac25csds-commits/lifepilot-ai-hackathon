
const express = require('express');

const router = express.Router();

// Temporary task storage
let tasks = [];
let nextId = 1;

// GET: Retrieve all tasks
router.get('/', (req, res) => {
  res.json({
    success: true,
    tasks: tasks
  });
});

// POST: Create a new task
router.post('/', (req, res) => {
  const { title, description, priority, dueDate } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Task title is required'
    });
  }

  const newTask = {
    id: nextId++,
    title: title.trim(),
    description: description || '',
    priority: priority || 'Medium',
    dueDate: dueDate || '',
    completed: false,
    createdAt: new Date().toISOString()
  };

  tasks.push(newTask);

  res.status(201).json({
    success: true,
    message: 'Task created successfully',
    task: newTask
  });
});

// PATCH: Update task completion
router.patch('/:id/complete', (req, res) => {
  const task = tasks.find(
    (item) => item.id === Number(req.params.id)
  );

  if (!task) {
    return res.status(404).json({
      success: false,
      message: 'Task not found'
    });
  }

  task.completed = !task.completed;

  res.json({
    success: true,
    message: 'Task status updated',
    task: task
  });
});

// DELETE: Delete a task
router.delete('/:id', (req, res) => {
  const taskIndex = tasks.findIndex(
    (item) => item.id === Number(req.params.id)
  );

  if (taskIndex === -1) {
    return res.status(404).json({
      success: false,
      message: 'Task not found'
    });
  }

  tasks.splice(taskIndex, 1);

  res.json({
    success: true,
    message: 'Task deleted successfully'
  });
});

module.exports = router;
