
import { useEffect, useState } from 'react';
import ReminderManager from './components/ReminderManager';
import './App.css';

const API_URL = 'http://localhost:5000/api';

function getLocalDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function App() {
  const [tasks, setTasks] = useState([]);
  const [backendStatus, setBackendStatus] = useState('Checking...');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('Medium');

  const [scheduleOption, setScheduleOption] = useState('today');
  const [customDate, setCustomDate] = useState('');
  const [hasSpecificTime, setHasSpecificTime] = useState(false);
  const [dueTime, setDueTime] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const [notificationStatus, setNotificationStatus] = useState(
    typeof Notification === 'undefined'
      ? 'unsupported'
      : Notification.permission
  );

  useEffect(() => {
    async function initWorkspace() {
      try {
        const response = await fetch(`${API_URL}/health`);
        if (!response.ok) throw new Error('Backend unavailable');
        setBackendStatus('Connected');
      } catch {
        setBackendStatus('Disconnected');
      }

      try {
        const response = await fetch(`${API_URL}/tasks`);
        if (!response.ok) throw new Error('Could not load tasks');
        const data = await response.json();
        setTasks(data.tasks || []);
      } catch {
        setMessage('Unable to load tasks. Check your backend.');
      } finally {
        setLoading(false);
      }
    }

    initWorkspace();
  }, []);

  async function enableNotifications() {
    if (typeof Notification === 'undefined') {
      setNotificationStatus('unsupported');
      setMessage('Browser notifications are not supported.');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationStatus(permission);

      if (permission === 'granted') {
        setMessage('Notifications enabled successfully!');
      } else {
        setMessage('Notification permission was not granted.');
      }
    } catch {
      setMessage('Unable to enable notifications.');
    }
  }

  function getScheduledDate() {
    if (scheduleOption === 'today') {
      return getLocalDate();
    }

    if (scheduleOption === 'tomorrow') {
      return getLocalDate(1);
    }

    return customDate;
  }

  async function addTask(event) {
    event.preventDefault();

    if (!title.trim()) {
      setMessage('Please enter a task title.');
      return;
    }

    const selectedDate = getScheduledDate();

    if (!selectedDate || selectedDate < getLocalDate()) {
      setMessage('Please choose today or a future date.');
      return;
    }

    if (hasSpecificTime && !dueTime) {
      setMessage('Please select a deadline time.');
      return;
    }

    if (
      hasSpecificTime &&
      selectedDate === getLocalDate() &&
      `${selectedDate}T${dueTime}` <=
        `${getLocalDate()}T${new Date().toTimeString().slice(0, 5)}`
    ) {
      setMessage('Please choose a future deadline time.');
      return;
    }

    setSaving(true);
    setMessage('');

    try {
      const response = await fetch(`${API_URL}/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: title.trim(),
          description,
          priority,
          dueDate: selectedDate,
          dueTime: hasSpecificTime ? dueTime : '',
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not add task');
      }

      setTasks((previousTasks) => [
        data.task,
        ...previousTasks,
      ]);

      setTitle('');
      setDescription('');
      setPriority('Medium');
      setScheduleOption('today');
      setCustomDate('');
      setHasSpecificTime(false);
      setDueTime('');

      setMessage('Task added successfully!');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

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

  function formatTaskDate(dateString) {
    if (!dateString) return 'No date';

    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);

    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  function formatTaskTime(timeString) {
    if (!timeString) return '';

    const [hours, minutes] = timeString.split(':').map(Number);
    const date = new Date();
    date.setHours(hours, minutes, 0, 0);

    return date.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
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
      <ReminderManager tasks={tasks} />

      <aside className="sidebar">
        <h2 className="logo">
          LifePilot<span> AI</span>
        </h2>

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
            <span
              className={`backend-status ${
                backendStatus === 'Connected'
                  ? 'online'
                  : 'offline'
              }`}
            >
              ● {backendStatus}
            </span>

            <button className="profile-button" type="button">
              My Profile
            </button>
          </div>
        </header>

        <section className="welcome">
          <div>
            <h1>Good day! 👋</h1>
            <p>
              Let's make today productive and organised.
            </p>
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

        <section className="panel notification-panel">
          <div>
            <h3>🔔 Smart Reminders</h3>
            <p>
              Get notified before your task deadlines.
            </p>
            <small>
              Notification status: {notificationStatus}
            </small>
          </div>

          {notificationStatus !== 'granted' && (
            <button
              className="primary-button"
              type="button"
              onClick={enableNotifications}
              disabled={notificationStatus === 'unsupported'}
            >
              Enable Notifications
            </button>
          )}

          {notificationStatus === 'granted' && (
            <span className="notification-enabled">
              ✓ Notifications Enabled
            </span>
          )}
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
              <p>No tasks yet. Add your first task!</p>
            ) : (
              tasks.map((task) => (
                <div className="task" key={task.id}>
                  <div>
                    <strong
                      className={
                        task.completed ? 'completed-task' : ''
                      }
                    >
                      {task.title}
                    </strong>

                    {task.description && (
                      <small>{task.description}</small>
                    )}

                    <small>
                      {task.priority} Priority
                      {' · '}
                      {formatTaskDate(task.dueDate)}
                      {task.dueTime &&
                        ` · ${formatTaskTime(task.dueTime)}`}
                    </small>
                  </div>

                  <div className="task-actions">
                    <button
                      type="button"
                      onClick={() => toggleTask(task.id)}
                    >
                      {task.completed ? 'Undo' : 'Complete'}
                    </button>

                    <button
                      type="button"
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

            <form
              className="task-form improved-task-form"
              onSubmit={addTask}
            >
              <label htmlFor="task-title">Task Title</label>
              <input
                id="task-title"
                type="text"
                placeholder="Enter task title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
              />

              <label htmlFor="task-description">
                Description
              </label>
              <textarea
                id="task-description"
                placeholder="Enter task description"
                value={description}
                onChange={(event) =>
                  setDescription(event.target.value)
                }
              />

              <label htmlFor="task-priority">
                Priority
              </label>
              <select
                id="task-priority"
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value)
                }
              >
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>

              <label htmlFor="task-schedule">
                When is this task scheduled?
              </label>
              <select
                id="task-schedule"
                value={scheduleOption}
                onChange={(event) =>
                  setScheduleOption(event.target.value)
                }
              >
                <option value="today">Today</option>
                <option value="tomorrow">Tomorrow</option>
                <option value="custom">Choose another date</option>
              </select>

              {scheduleOption === 'custom' && (
                <>
                  <label htmlFor="custom-date">
                    Select Date
                  </label>
                  <input
                    id="custom-date"
                    type="date"
                    min={getLocalDate()}
                    value={customDate}
                    onChange={(event) =>
                      setCustomDate(event.target.value)
                    }
                    required
                  />
                </>
              )}

              <div className="time-choice">
                <label>Set a specific deadline time?</label>

                <div className="time-radio-options">
                  <label>
                    <input
                      type="radio"
                      name="specificTime"
                      checked={hasSpecificTime}
                      onChange={() =>
                        setHasSpecificTime(true)
                      }
                    />
                    Yes
                  </label>

                  <label>
                    <input
                      type="radio"
                      name="specificTime"
                      checked={!hasSpecificTime}
                      onChange={() => {
                        setHasSpecificTime(false);
                        setDueTime('');
                      }}
                    />
                    No
                  </label>
                </div>
              </div>

              {hasSpecificTime && (
                <>
                  <label htmlFor="task-time">
                    Deadline Time
                  </label>
                  <input
                    id="task-time"
                    type="time"
                    value={dueTime}
                    onChange={(event) =>
                      setDueTime(event.target.value)
                    }
                    required
                  />
                </>
              )}

              <button
                className="primary-button"
                type="submit"
                disabled={saving}
              >
                {saving ? 'Saving...' : '+ Save Task'}
              </button>

              <small className="form-hint">
                Tip: Press Enter in the task title field
                to save the task.
              </small>
            </form>

            {message && (
              <p className="task-message">{message}</p>
            )}
          </div>
        </section>

        <section className="panel assistant">
          <div className="assistant-icon">🤖</div>
          <h3>Meet your AI Assistant</h3>
          <p>
            Ask LifePilot to organise your tasks,
            plan your day and manage your responsibilities.
          </p>
          <button
            className="primary-button"
            type="button"
            disabled
          >
            AI Assistant — Coming Soon
          </button>
        </section>
      </main>
    </div>
  );
}

export default App;
