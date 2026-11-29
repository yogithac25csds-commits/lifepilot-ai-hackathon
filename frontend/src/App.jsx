
import './App.css'

function App() {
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
          <button className="profile-button">My Profile</button>
        </header>

        <section className="welcome">
          <div>
            <h1>Good day! 👋</h1>
            <p>Let's make today productive and organised.</p>
          </div>
          <button className="primary-button">+ Add New Task</button>
        </section>

        <section className="stats">
          <div className="stat-card">
            <span>Total Tasks</span>
            <h2>12</h2>
            <small>Tasks in your workspace</small>
          </div>
          <div className="stat-card">
            <span>Completed</span>
            <h2>07</h2>
            <small>Tasks finished</small>
          </div>
          <div className="stat-card">
            <span>Pending</span>
            <h2>05</h2>
            <small>Tasks remaining</small>
          </div>
          <div className="stat-card">
            <span>Productivity</span>
            <h2>75%</h2>
            <small>Weekly progress</small>
          </div>
        </section>

        <section className="content-grid">
          <div className="panel">
            <div className="panel-heading">
              <h3>Today's Tasks</h3>
              <span>View all →</span>
            </div>

            <div className="task">
              <div>
                <strong>Complete project documentation</strong>
                <small>High Priority · Today</small>
              </div>
              <span className="pending">Pending</span>
            </div>

            <div className="task">
              <div>
                <strong>Review Java concepts</strong>
                <small>Medium Priority · Today</small>
              </div>
              <span className="done">Completed</span>
            </div>

            <div className="task">
              <div>
                <strong>Prepare weekly schedule</strong>
                <small>Low Priority · Today</small>
              </div>
              <span className="pending">Pending</span>
            </div>
          </div>

          <div className="panel assistant">
            <div className="assistant-icon">🤖</div>
            <h3>Meet your AI Assistant</h3>
            <p>
              Ask LifePilot to organise your tasks,
              plan your day and manage your responsibilities.
            </p>
            <button className="primary-button">
              Start a conversation →
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}

export default App
