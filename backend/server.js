
const express = require('express');
const cors = require('cors');
const db = require('./database');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Import task routes
const taskRoutes = require('./routes/taskRoutes');

// Middleware
app.use(cors());
app.use(express.json());

// Welcome route
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to LifePilot AI Backend!',
    status: 'Server is running successfully'
  });
});

// Health check API
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'LifePilot AI API is working!'
  });
});

// Task management API
app.use('/api/tasks', taskRoutes);

// Start server
app.listen(PORT, () => {
  console.log(
    `LifePilot AI server running at http://localhost:${PORT}`
  );
});
