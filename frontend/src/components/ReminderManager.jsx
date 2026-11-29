import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'lifepilot_fired_reminders_v1';

function loadFiredKeys() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveFiredKeys(keysSet) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...keysSet].slice(-250)));
  } catch {
    // Ignore storage quota errors
  }
}

function playNotificationTone() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

function ReminderManager({ tasks = [], soundEnabled = true, morningTime = '09:00', onNotify }) {
  const [popups, setPopups] = useState([]);
  const firedRef = useRef(loadFiredKeys());

  useEffect(() => {
    function evaluateReminders() {
      if (!Array.isArray(tasks) || tasks.length === 0) return;

      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      for (const task of tasks) {
        if (task.completed || !task.dueDate) continue;

        let dueDateTime;
        if (task.dueTime) {
          dueDateTime = new Date(`${task.dueDate}T${task.dueTime}:00`);
        } else {
          dueDateTime = new Date(`${task.dueDate}T${morningTime}:00`);
        }

        if (Number.isNaN(dueDateTime.getTime())) continue;

        const diffMinutes = (dueDateTime.getTime() - now.getTime()) / 60000;
        let triggerType = null;
        let triggerLabel = '';

        if (diffMinutes < -1) {
          triggerType = 'overdue';
          triggerLabel = 'Overdue deadline';
        } else if (task.dueTime && diffMinutes >= 0 && diffMinutes <= 30) {
          triggerType = '30m';
          triggerLabel = 'Due within 30 minutes';
        } else if (!task.dueTime && task.dueDate === todayStr && diffMinutes <= 0 && diffMinutes >= -180) {
          triggerType = 'morning';
          triggerLabel = 'Scheduled for today';
        } else if (diffMinutes > 30 && diffMinutes <= 24 * 60) {
          triggerType = '24h';
          triggerLabel = 'Due within 24 hours';
        }

        if (!triggerType) continue;

        const dedupeKey = `${task.id}:${task.dueDate}:${task.dueTime || 'untimed'}:${triggerType}`;
        if (firedRef.current.has(dedupeKey)) continue;

        firedRef.current.add(dedupeKey);
        saveFiredKeys(firedRef.current);

        const item = {
          id: dedupeKey,
          title: task.title,
          label: triggerLabel,
          type: triggerType,
        };

        setPopups((prev) => [item, ...prev].slice(0, 3));

        if (typeof onNotify === 'function') {
          onNotify(item);
        }

        if (soundEnabled) {
          playNotificationTone();
        }

        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification(`LifePilot AI — ${triggerLabel}`, {
              body: task.title,
            });
          } catch {
            // Ignore browser notification errors
          }
        }
      }
    }

    evaluateReminders();
    const intervalId = setInterval(evaluateReminders, 30000);
    return () => clearInterval(intervalId);
  }, [tasks, soundEnabled, morningTime, onNotify]);

  if (popups.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        right: '20px',
        bottom: '20px',
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        maxWidth: '340px',
      }}
      role="status"
      aria-live="polite"
    >
      {popups.map((popup) => (
        <div
          key={popup.id}
          style={{
            background: '#1e1b4b',
            color: '#f8fafc',
            border: '1px solid #6366f1',
            borderRadius: '12px',
            padding: '12px 14px',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.3)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#a5b4fc' }}>
              {popup.label}
            </div>
            <div style={{ fontSize: '14px', marginTop: '4px' }}>{popup.title}</div>
          </div>
          <button
            type="button"
            onClick={() => setPopups((prev) => prev.filter((p) => p.id !== popup.id))}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#cbd5e1',
              cursor: 'pointer',
              fontSize: '14px',
              lineHeight: 1,
            }}
            aria-label="Dismiss reminder"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

export default ReminderManager;
