import SmartPlanner from "./components/SmartPlanner";
import { useEffect, useState } from 'react';
import ReminderManager from './components/ReminderManager';
import AgentControl from './components/AgentControl';
import AuditLogs from './components/AuditLogs';
import Documents from './components/Documents';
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
  const [activePage, setActivePage] = useState('Dashboard');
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

  const [search, setSearch] = useState('');
  const [taskFilter, setTaskFilter] = useState('All');

  // Load backend status and tasks
  useEffect(() => {
    let active = true;

    async function initWorkspace() {
      try {
        const response = await fetch(`${API_URL}/health`);

        if (!response.ok) {
          throw new Error('Backend unavailable');
        }

        if (active) setBackendStatus('Connected');
      } catch {
        if (active) setBackendStatus('Disconnected');
      }

      try {
        const response = await fetch(`${API_URL}/tasks`);

        if (!response.ok) {
          throw new Error('Could not load tasks');
        }

        const data = await response.json();

        if (active) setTasks(data.tasks || []);
      } catch {
        if (active) {
          setMessage('Unable to load tasks. Check your backend.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    initWorkspace();

    return () => {
      active = false;
    };
  }, [activePage]);

  // Enable browser notifications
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

  // Get selected deadline date
  function getScheduledDate() {
    if (scheduleOption === 'today') {
      return getLocalDate();
    }

    if (scheduleOption === 'tomorrow') {
      return getLocalDate(1);
    }

    return customDate;
  }

  // Add a new task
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

      setTasks(previousTasks => [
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

  // Complete or undo a task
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

      setTasks(previousTasks =>
        previousTasks.map(task =>
          task.id === id ? data.task : task
        )
      );

      setMessage('Task updated successfully!');
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Delete a task
  async function deleteTask(id) {
    const confirmed = window.confirm(
      'Are you sure you want to delete this task?'
    );

    if (!confirmed) return;

    try {
      const response = await fetch(
        `${API_URL}/tasks/${id}`,
        { method: 'DELETE' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not delete task');
      }

      setTasks(previousTasks =>
        previousTasks.filter(task => task.id !== id)
      );

      setMessage('Task deleted successfully!');
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Format deadline date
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

  // Format deadline time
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

  // Check overdue tasks
  function isOverdue(task) {
    if (task.completed || !task.dueDate) return false;

    const deadline = new Date(
      `${task.dueDate}T${task.dueTime || '23:59'}`
    );

    return deadline < new Date();
  }

  // Dashboard statistics
  const completedTasks = tasks.filter(
    task => task.completed
  ).length;

  const pendingTasks = tasks.length - completedTasks;

  const overdueTasks = tasks.filter(isOverdue).length;

  const productivity = tasks.length
    ? Math.round((completedTasks / tasks.length) * 100)
    : 0;

  // Search and filter tasks
  const filteredTasks = tasks.filter(task => {
    const matchesSearch =
      (task.title || '').toLowerCase().includes(search.toLowerCase()) ||
      (task.description || '').toLowerCase().includes(search.toLowerCase());

    const matchesFilter =
      taskFilter === 'All' ||
      (taskFilter === 'Completed' && task.completed) ||
      (taskFilter === 'Pending' && !task.completed) ||
      (taskFilter === 'Overdue' && isOverdue(task));

    return matchesSearch && matchesFilter;
  });

  // Sidebar navigation
  const menuItems = [
    { icon: '🏠', name: 'Dashboard' },
    { icon: '🤖', name: 'AI Agent' },
    { icon: '✓', name: 'My Tasks' },
    { icon: '📅', name: 'Smart Planner' },
    { icon: '🔔', name: 'Reminders' },
    { icon: '📁', name: 'Documents' },
    { icon: '💬', name: 'AI Assistant' },
    { icon: '📊', name: 'Analytics' },
    { icon: '🛡️', name: 'Audit Logs' },
    { icon: '⚙️', name: 'Settings' },
  ];

  function navigate(page) {
    setActivePage(page);
    setMessage('');
    window.scrollTo(0, 0);
  }

  // Reusable task list
  function renderTaskList() {
    return (
      <div className="panel">
        <div className="panel-heading">
          <h3>My Tasks</h3>
          <span>{filteredTasks.length} tasks</span>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            marginBottom: '20px',
          }}
        >
          <input
            type="search"
            placeholder="Search tasks..."
            aria-label="Search tasks"
            value={search}
            onChange={event => setSearch(event.target.value)}
            style={{
              flex: '1',
              minWidth: '150px',
              padding: '12px',
              border: '1px solid #d8dcec',
              borderRadius: '8px',
            }}
          />

          <select
            aria-label="Filter tasks"
            value={taskFilter}
            onChange={event => setTaskFilter(event.target.value)}
            style={{
              padding: '12px',
              border: '1px solid #d8dcec',
              borderRadius: '8px',
            }}
          >
            <option>All</option>
            <option>Pending</option>
            <option>Completed</option>
            <option>Overdue</option>
          </select>
        </div>

        {loading ? (
          <p>Loading tasks...</p>
        ) : filteredTasks.length === 0 ? (
          <p>No matching tasks found.</p>
        ) : (
          filteredTasks.map(task => (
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

                <small
                  style={{
                    color: task.completed
                      ? '#059669'
                      : isOverdue(task)
                        ? '#dc2626'
                        : '#d97706',
                    fontWeight: '600',
                  }}
                >
                  {task.completed
                    ? 'Completed'
                    : isOverdue(task)
                      ? 'Overdue'
                      : 'Pending'}
                </small>
              </div>

              <div
                className="task-actions"
                style={{
                  display: 'flex',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  style={{
                    background: '#ede9fe',
                    color: '#6544dc',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    cursor: 'pointer',
                  }}
                >
                  {task.completed ? 'Undo' : 'Complete'}
                </button>

                <button
                  type="button"
                  onClick={() => deleteTask(task.id)}
                  style={{
                    background: '#fee2e2',
                    color: '#dc2626',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    cursor: 'pointer',
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  // Reusable add task form
  function renderTaskForm() {
    return (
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
            onChange={event => setTitle(event.target.value)}
            required
          />

          <label htmlFor="task-description">
            Description
          </label>

          <textarea
            id="task-description"
            placeholder="Enter task description"
            value={description}
            onChange={event =>
              setDescription(event.target.value)
            }
          />

          <label htmlFor="task-priority">
            Priority
          </label>

          <select
            id="task-priority"
            value={priority}
            onChange={event =>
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
            onChange={event =>
              setScheduleOption(event.target.value)
            }
          >
            <option value="today">Today</option>
            <option value="tomorrow">Tomorrow</option>
            <option value="custom">
              Choose another date
            </option>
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
                onChange={event =>
                  setCustomDate(event.target.value)
                }
                required
              />
            </>
          )}

          <div className="time-choice">
            <label>
              Set a specific deadline time?
            </label>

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
                onChange={event =>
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
      </div>
    );
  }

  // Reusable notification panel
  function renderNotificationPanel() {
    return (
      <section className="panel notification-panel">
        <div>
          <h3>🔔 Smart Reminders</h3>

          <p>
            Get notified before your task deadlines.
          </p>

          <small>
            Notification status: {notificationStatus}
          </small>

          <p>
            Browser reminders require LifePilot AI
            to remain open.
          </p>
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
    );
  }

  return (
    <div className="app">

      <ReminderManager
        tasks={tasks.filter(task => !task.completed)}
      />

      {/* Sidebar */}

      <aside className="sidebar">
        <h2 className="logo">
          LifePilot<span> AI</span>
        </h2>

        <p className="menu-label">WORKSPACE</p>

        <nav>
          {menuItems.map(item => (
            <a
              key={item.name}
              href={`#${item.name.toLowerCase().replaceAll(' ', '-')}`}
              className={
                activePage === item.name ? 'active' : ''
              }
              aria-current={
                activePage === item.name ? 'page' : undefined
              }
              onClick={event => {
                event.preventDefault();
                navigate(item.name);
              }}
              style={{ cursor: 'pointer' }}
            >
              {item.icon} {item.name}
            </a>
          ))}
        </nav>

        <div className="profile">
          <div className="avatar">U</div>

          <div>
            <strong>Welcome, User</strong>
            <small>Personal Workspace</small>
          </div>
        </div>
      </aside>

      {/* Main workspace */}

      <main className="main">

        <header className="topbar">
          <div>
            <h2>{activePage}</h2>

            <p>
              {activePage === 'Dashboard'
                ? 'Your personal productivity overview'
                : 'LifePilot AI Workspace'}
            </p>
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

            <button
              className="profile-button"
              type="button"
              onClick={() => navigate('Settings')}
            >
              Settings
            </button>
          </div>
        </header>

        {message && (
          <p
            className="task-message"
            role="status"
          >
            {message}
          </p>
        )}

        {/* Dashboard page */}

        {activePage === 'Dashboard' && (
          <>
            <section className="welcome">
              <div>
                <h1>Good day! 👋</h1>

                <p>
                  Your life, organized.
                  Your AI, in control.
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
                <span>Overdue</span>

                <h2 style={{ color: '#dc2626' }}>
                  {overdueTasks}
                </h2>

                <small>Requires attention</small>
              </div>
            </section>

            <section
              className="panel"
              style={{ marginBottom: '24px' }}
            >
              <h3>Task Completion Progress</h3>

              <h2>{productivity}%</h2>

              <div
                role="progressbar"
                aria-label="Task completion"
                aria-valuenow={productivity}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{
                  height: '12px',
                  background: '#ede9fe',
                  borderRadius: '20px',
                  overflow: 'hidden',
                  margin: '16px 0',
                }}
              >
                <div
                  style={{
                    width: `${productivity}%`,
                    height: '100%',
                    background: '#7950e8',
                    borderRadius: '20px',
                  }}
                />
              </div>

              <small>
                {completedTasks} of {tasks.length} tasks completed
              </small>
            </section>

            {/* Agent quick access */}

            <section
              className="panel"
              style={{
                marginBottom: '24px',
                background: '#f5f3ff',
                border: '1px solid #ddd6fe',
              }}
            >
              <h2>🤖 Your Autonomous AI Agent</h2>

              <p>
                Upload a bill, invoice or renewal document.
                LifePilot will analyse it, identify deadlines,
                create tasks and schedule reminders.
              </p>

              <button
                className="primary-button"
                type="button"
                onClick={() => navigate('AI Agent')}
              >
                Open Agent Control Centre
              </button>
            </section>

            {renderNotificationPanel()}

            <section className="content-grid">
              {renderTaskList()}
              {renderTaskForm()}
            </section>

            <section className="panel assistant">
              <div className="assistant-icon">🤖</div>

              <h3>Meet your AI Assistant</h3>

              <p>
                Organise your tasks, plan your day
                and manage your responsibilities.
              </p>

              <button
                className="primary-button"
                type="button"
                disabled
              >
                AI Assistant — Coming Soon
              </button>
            </section>
          </>
        )}

        {/* Agent Control Centre */}

        {activePage === 'AI Agent' && (
          <AgentControl />
        )}

        {/* Audit Logs page */}

        {activePage === 'Audit Logs' && (
          <AuditLogs />
        )}

        {/* Documents Management page */}

        {activePage === 'Documents' && (
          <Documents
            onOpenAgent={() => navigate('AI Agent')}
          />
        )}
        {/* Smart Planner page */}

{activePage === 'Smart Planner' && (
  <SmartPlanner />
)}

        {/* My Tasks page */}

        {activePage === 'My Tasks' && (
          <>
            <section className="welcome">
              <h1>Manage Your Tasks</h1>

              <p>
                Create, organise and track your responsibilities.
              </p>
            </section>

            <section className="content-grid">
              {renderTaskList()}
              {renderTaskForm()}
            </section>
          </>
        )}

        {/* Reminders page */}

        {activePage === 'Reminders' && (
          <>
            {renderNotificationPanel()}

            <section className="panel">
              <h3>Pending Task Deadlines</h3>

              {pendingTasks === 0 ? (
                <p>No pending tasks.</p>
              ) : (
                tasks
                  .filter(task => !task.completed)
                  .map(task => (
                    <div
                      className="task"
                      key={task.id}
                    >
                      <div>
                        <strong>{task.title}</strong>

                        <small>
                          {formatTaskDate(task.dueDate)}

                          {task.dueTime &&
                            ` · ${formatTaskTime(task.dueTime)}`}
                        </small>
                      </div>

                      <span
                        style={{
                          color: isOverdue(task)
                            ? '#dc2626'
                            : '#7950e8',
                        }}
                      >
                        {isOverdue(task)
                          ? 'Overdue'
                          : 'Pending'}
                      </span>
                    </div>
                  ))
              )}
            </section>
          </>
        )}

        {/* Upcoming features */}
{![
  'Dashboard',
  'AI Agent',
  'My Tasks',
  'Reminders',
  'Audit Logs',
  'Documents',
  'Smart Planner',
].includes(activePage) && (
          <section
            className="panel"
            style={{
              textAlign: 'center',
              padding: '50px 24px',
            }}
          >
            <div style={{ fontSize: '48px' }}>
              {menuItems.find(
                item => item.name === activePage
              )?.icon}
            </div>

            <h2>{activePage}</h2>

            <p>
              This feature is currently under development.
            </p>

            <p>Coming Soon</p>

            <button
              className="primary-button"
              type="button"
              onClick={() => navigate('Dashboard')}
            >
              Back to Dashboard
            </button>
          </section>
        )}

      </main>
    </div>
  );
}

export default App;
