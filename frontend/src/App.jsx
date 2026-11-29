
import { useEffect, useState } from 'react';
import './App.css';

const API_URL = 'http://localhost:5000/api';

function App() {
  const [tasks, setTasks] = useState([]);
  const [backendStatus, setBackendStatus] = useState('Checking...');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [dueDate, setDueDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  // Check backend and load tasks
  useEffect(() => {
    checkBackend();
    fetchTasks();
  }, []);

  async function checkBackend() {
    try {
      const response = await fetch(`${API_URL}/health`);
      if (!response.ok) throw new Error('Backend unavailable');
      setBackendStatus('Connected');
    } catch {
      setBackendStatus('Disconnected');
    }
  }

  async function fetchTasks() {
    try {
      const response = await fetch(`${API_URL}/tasks`);
      if (!response.ok) throw new Error('Could not load tasks');

      const data = await response.json();
      setTasks(data.tasks);
    } catch (error) {
      setMessage('Unable to load tasks. Check your backend.');
    } finally {
      setLoading(false);
    }
  }

  // Add a new task
  async function addTask(event) {
    event.preventDefault();

    if (!title.trim()) {
      setMessage('Please enter a task title.');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title,
          description,
          priority,
          dueDate,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not add task');
      }

      setTasks((previousTasks) => [
        ...previousTasks,
        data.task,
      ]);

      setTitle('');
      setDescription('');
      setPriority('Medium');
      setDueDate('');
      setMessage('Task added successfully!');
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Mark task as completed or pending
  async function toggleTask(id) {
    try {
      const response = await fetch(
        `${API_URL}/tasks/${id}/complete`,
        { method: 'PATCH' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not update task');
      }

      setTasks((previousTasks) =>
        previousTasks.map((task) =>
          task.id === id ? data.task : task
        )
      );
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Delete a task
  async function deleteTask(id) {
    try {
      const response = await fetch(
        `${API_URL}/tasks/${id}`,
        { method: 'DELETE' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not delete task');
      }

      setTasks((previousTasks) =>
        previousTasks.filter((task) => task.id !== id)
      );

      setMessage('Task deleted successfully!');
    } catch (error) {
      setMessage(error.message);
    }
  }

  const completedTasks = tasks.filter(
    (task) => task.completed
  ).length;

  const pendingTasks = tasks.length - completedTasks;

  const productivity = tasks.length
    ? Math.round((completedTasks / tasks.length) * 100)
    : 0;

  return (
    <div className="app">

      <aside className="sidebar">
        <h2 className="logo">LifePilot<span> AI</span></h2>

        <p className="menu-label">WORKSPACE</p>

        <nav>
          <a className="active">🏠 Dashboard</a>
          <a>✓ My Tasks</a>
          <a>📅 Smart Planner</a>
          <a>🔔 Reminders</a>
          <a>📁 Documents</a>
          <a>🤖 AI Assistant</a>
          <a>📊 Analytics</a>
        </nav>

        <div className="profile">
          <div className="avatar">Y</div>
          <div>
            <strong>Welcome, User</strong>
            <small>Personal Workspace</small>
          </div>
        </div>
      </aside>

      <main className="main">

        <header className="topbar">
          <div>
            <h2>Dashboard</h2>
            <p>Your personal productivity overview</p>
          </div>

          <div className="topbar-right">
            <span className={`backend-status ${
              backendStatus === 'Connected' ? 'online' : 'offline'
            }`}>
              ● {backendStatus}
            </span>
            <button className="profile-button">My Profile</button>
          </div>
        </header>

        <section className="welcome">
          <div>
            <h1>Good day! 👋</h1>
            <p>Let's make today productive and organised.</p>
          </div>
        </section>

        <section className="stats">

          <div className="stat-card">
            <span>Total Tasks</span>
            <h2>{tasks.length}</h2>
            <small>Tasks in your workspace</small>
          </div>

          <div className="stat-card">
            <span>Completed</span>
            <h2>{completedTasks}</h2>
            <small>Tasks finished</small>
          </div>

          <div className="stat-card">
            <span>Pending</span>
            <h2>{pendingTasks}</h2>
            <small>Tasks remaining</small>
          </div>

          <div className="stat-card">
            <span>Productivity</span>
            <h2>{productivity}%</h2>
            <small>Completion progress</small>
          </div>

        </section>

        <section className="content-grid">

          <div className="panel">
            <div className="panel-heading">
              <h3>My Tasks</h3>
              <span>{tasks.length} tasks</span>
            </div>

            {loading ? (
              <p>Loading tasks...</p>
            ) : tasks.length === 0 ? (
              <p>No tasks yet. Add your first task below!</p>
            ) : (
              tasks.map((task) => (
                <div className="task" key={task.id}>
                  <div>
                    <strong className={
                      task.completed ? 'completed-task' : ''
                    }>
                      {task.title}
                    </strong>

                    {task.description && (
                      <small>{task.description}</small>
                    )}

                    <small>
                      {task.priority} Priority
                      {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                    </small>
                  </div>

                  <div className="task-actions">
                    <button
                      onClick={() => toggleTask(task.id)}
                    >
                      {task.completed ? 'Undo' : 'Complete'}
                    </button>

                    <button
                      onClick={() => deleteTask(task.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="panel">
            <h3>Add a New Task</h3>

            <form className="task-form" onSubmit={addTask}>
              <label>Task Title</label>
              <input
                type="text"
                placeholder="Enter task title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
              />

              <label>Description</label>
              <textarea
                placeholder="Enter task description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />

              <label>Priority</label>
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
              >
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>

              <label>Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />

              <button className="primary-button" type="submit">
                + Add Task
              </button>
            </form>

            {message && <p className="task-message">{message}</p>}
          </div>

        </section>

        <section className="panel assistant">
          <div className="assistant-icon">🤖</div>
          <h3>Meet your AI Assistant</h3>
          <p>
            Ask LifePilot to organise your tasks,
            plan your day and manage your responsibilities.
          </p>
          <button className="primary-button" disabled>
            AI Assistant — Coming Soon
          </button>
        </section>

      </main>
    </div>
  );
}

export default App;
