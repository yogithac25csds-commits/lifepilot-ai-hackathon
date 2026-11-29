
const express = require('express');
const cors = require('cors');
const db = require('./database');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Import routes
const taskRoutes = require('./routes/taskRoutes');
const agentRoutes = require('./routes/agentRoutes');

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
    message: 'LifePilot AI API is working!',
    aiEngineMode: process.env.GEMINI_API_KEY ? 'gemini-ready' : 'deterministic-fallback'
  });
});

// APIs
app.use('/api/tasks', taskRoutes);
app.use('/api/agent', agentRoutes);

// Start server when run directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(
      `LifePilot AI server running at http://localhost:${PORT}`
    );
  });
}

module.exports = app;
