import { useState } from "react";
import "./SmartPlanner.css";

const API = "http://localhost:5000/api/planner";

function getToday() {
  const date = new Date();

  return (
    date.getFullYear() +
    "-" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getDate()).padStart(2, "0")
  );
}

function formatTime(time) {
  const [hours, minutes] = time.split(":").map(Number);

  return `${hours % 12 || 12}:${String(minutes).padStart(
    2,
    "0"
  )} ${hours >= 12 ? "PM" : "AM"}`;
}

function getDuration(start, end) {
  const toMinutes = (time) => {
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
  };

  return toMinutes(end) - toMinutes(start);
}

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, options);
  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || "Planner request failed.");
  }

  return data;
}

export default function SmartPlanner() {
  const [planDate, setPlanDate] = useState(getToday);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("18:00");
  const [breakMinutes, setBreakMinutes] = useState(10);

  const [plan, setPlan] = useState(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function resetPreview() {
    setPlan(null);
    setSaved(false);
    setMessage("");
    setError("");
  }

  function validateInputs() {
    if (!planDate || !startTime || !endTime) {
      throw new Error("Please complete all planning fields.");
    }

    if (planDate < getToday()) {
      throw new Error("Please select today or a future date.");
    }

    if (endTime <= startTime) {
      throw new Error("End time must be later than start time.");
    }

    if (planDate === getToday()) {
      const now = new Date();

      const currentTime =
        String(now.getHours()).padStart(2, "0") +
        ":" +
        String(now.getMinutes()).padStart(2, "0");

      if (startTime < currentTime) {
        throw new Error("Please select a future start time.");
      }
    }
  }

  async function generateSchedule(save = false) {
    setError("");
    setMessage("");

    try {
      validateInputs();

      if (
        save &&
        !window.confirm(
          "Save the current schedule? Any existing schedule for this date will be replaced. Pending tasks will be checked again."
        )
      ) {
        return;
      }

      setLoading(true);

      const data = await request(
        save ? "/save" : "/generate",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            planDate,
            startTime,
            endTime,
            breakMinutes
          })
        }
      );

      setPlan(data.plan);
      setSaved(save);

      setMessage(
        save
          ? "Schedule saved successfully!"
          : "Smart schedule generated successfully!"
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadSchedule() {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const data = await request(`/${planDate}`);

      const tasks = data.blocks.filter(
        (block) => block.blockType === "task"
      );

      const taskMinutes = tasks.reduce(
        (total, block) =>
          total + getDuration(block.startTime, block.endTime),
        0
      );

      setPlan({
        planDate,
        blocks: data.blocks,
        unscheduled: [],
        summary: {
          scheduledTasks: tasks.length,
          taskMinutes
        }
      });

      setSaved(data.blocks.length > 0);

      setMessage(
        data.blocks.length
          ? "Saved schedule loaded successfully."
          : "No saved schedule found for this date."
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function clearSchedule() {
    if (
      !window.confirm(
        "Clear the saved schedule for this date? Your original tasks will not be deleted."
      )
    ) {
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      await request(`/${planDate}`, {
        method: "DELETE"
      });

      setPlan(null);
      setSaved(false);
      setMessage("Schedule cleared successfully.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const summary = plan?.summary;
  const blocks = plan?.blocks || [];

  return (
    <div className="sp-page">

      <header className="sp-header">
        <span className="sp-eyebrow">
          INTELLIGENT TIME MANAGEMENT
        </span>

        <h1>Smart Planner</h1>

        <p>
          Turn your pending tasks into an organized
          daily schedule.
        </p>
      </header>

      <section className="sp-card">

        <h2>Plan Your Day</h2>

        <p className="sp-muted">
          Choose your available time and let LifePilot
          organize your tasks.
        </p>

        <div className="sp-form-grid">

          <label>
            Planning Date
            <input
              type="date"
              value={planDate}
              disabled={loading}
              onChange={(e) => {
                setPlanDate(e.target.value);
                resetPreview();
              }}
            />
          </label>

          <label>
            Available From
            <input
              type="time"
              value={startTime}
              disabled={loading}
              onChange={(e) => {
                setStartTime(e.target.value);
                resetPreview();
              }}
            />
          </label>

          <label>
            Available Until
            <input
              type="time"
              value={endTime}
              disabled={loading}
              onChange={(e) => {
                setEndTime(e.target.value);
                resetPreview();
              }}
            />
          </label>

          <label>
            Break Duration
            <select
              value={breakMinutes}
              disabled={loading}
              onChange={(e) => {
                setBreakMinutes(Number(e.target.value));
                resetPreview();
              }}
            >
              <option value={0}>No breaks</option>
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={20}>20 minutes</option>
              <option value={30}>30 minutes</option>
            </select>
          </label>

        </div>

        <div className="sp-actions">

          <button
            className="sp-btn sp-primary"
            disabled={loading}
            onClick={() => generateSchedule(false)}
          >
            {loading
              ? "Processing..."
              : "✦ Generate Smart Schedule"}
          </button>

          <button
            className="sp-btn sp-secondary"
            disabled={loading || !planDate}
            onClick={loadSchedule}
          >
            Load Saved Schedule
          </button>

        </div>

      </section>

      {message && (
        <div className="sp-message" role="status">
          {message}
        </div>
      )}

      {error && (
        <div className="sp-error" role="alert">
          {error}
        </div>
      )}

      {summary && (
        <div className="sp-stats">

          <div className="sp-stat">
            <span>Tasks Planned</span>
            <strong>{summary.scheduledTasks}</strong>
          </div>

          <div className="sp-stat">
            <span>Work Duration</span>
            <strong>{summary.taskMinutes}m</strong>
          </div>

          <div className="sp-stat">
            <span>Unscheduled Tasks</span>
            <strong>
              {summary.unscheduledTasks ?? "—"}
            </strong>
          </div>

          <div className="sp-stat">
            <span>Remaining Time</span>
            <strong>
              {summary.remainingMinutes !== undefined
                ? `${summary.remainingMinutes}m`
                : "—"}
            </strong>
          </div>

        </div>
      )}

      <section className="sp-card">

        <div className="sp-section-heading">

          <div>
            <h2>Your Daily Timeline</h2>
            <p className="sp-muted">{planDate}</p>
          </div>

          {plan && blocks.length > 0 && (
            <span className="sp-status">
              {saved ? "Saved" : "Preview"}
            </span>
          )}

        </div>

        {blocks.length === 0 ? (

          <div className="sp-empty">
            <span>📅</span>
            <h3>No schedule to display</h3>
            <p>
              Generate a smart schedule or load a
              previously saved plan.
            </p>
          </div>

        ) : (

          <div className="sp-timeline">

            {blocks.map((block, index) => {

              const isBreak = block.blockType === "break";

              const priority = isBreak
                ? "break"
                : (block.priority || "Medium").toLowerCase();

              return (
                <div
                  className={`sp-block sp-${priority}`}
                  key={block.id ?? index}
                >

                  <div className="sp-time">
                    <strong>
                      {formatTime(block.startTime)}
                    </strong>
                    <span>
                      {formatTime(block.endTime)}
                    </span>
                  </div>

                  <div className="sp-block-content">

                    <h3>{block.title}</h3>

                    <div className="sp-block-meta">

                      <span className="sp-priority">
                        {isBreak
                          ? "Break"
                          : `${block.priority || "Medium"} Priority`}
                      </span>

                      <span>
                        {getDuration(
                          block.startTime,
                          block.endTime
                        )} min
                      </span>

                      {block.completed === 1 && (
                        <span>Completed</span>
                      )}

                    </div>

                  </div>

                </div>
              );
            })}

          </div>

        )}

        {plan?.unscheduled?.length > 0 && (

          <div className="sp-unscheduled">

            <h3>Unscheduled Tasks</h3>

            {plan.unscheduled.map((task) => (
              <div
                className="sp-unscheduled-item"
                key={task.taskId}
              >
                <strong>{task.title}</strong>
                <p>{task.reason}</p>
              </div>
            ))}

          </div>

        )}

        {plan && (

          <div className="sp-actions">

            <button
              className="sp-btn sp-primary"
              disabled={loading || saved || !blocks.length}
              onClick={() => generateSchedule(true)}
            >
              {saved ? "✓ Schedule Saved" : "Save Schedule"}
            </button>

            <button
              className="sp-btn sp-secondary"
              disabled={loading}
              onClick={() => generateSchedule(false)}
            >
              Regenerate
            </button>

            <button
              className="sp-btn sp-danger"
              disabled={loading}
              onClick={clearSchedule}
            >
              Clear Saved Schedule
            </button>

          </div>

        )}

      </section>

      <div className="sp-note">
        Smart Planner uses task priorities, deadlines and
        estimated durations to allocate time. Your original
        tasks remain unchanged.
      </div>

    </div>
  );
}