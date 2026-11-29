const path = require("path");
const Database = require("better-sqlite3");

const dbPath = process.env.LIFEPILOT_DB_PATH || path.join(__dirname, "lifepilot.db");
const db = new Database(dbPath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Base tasks table (preserves existing records)
db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    priority TEXT DEFAULT 'Medium',
    dueDate TEXT DEFAULT '',
    dueTime TEXT DEFAULT '',
    completed INTEGER DEFAULT 0,
    createdAt TEXT NOT NULL
  )
`);

/**
 * Safely adds a column to an existing table if it does not already exist.
 */
function ensureColumn(tableName, columnName, columnDef) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const exists = columns.some((col) => col.name === columnName);
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}

// Non-destructive migrations for tasks
ensureColumn("tasks", "dueTime", "TEXT DEFAULT ''");
ensureColumn("tasks", "category", "TEXT DEFAULT 'Personal'");
ensureColumn("tasks", "estimatedMinutes", "INTEGER DEFAULT 45");
ensureColumn("tasks", "scheduledStart", "TEXT DEFAULT ''");
ensureColumn("tasks", "scheduledEnd", "TEXT DEFAULT ''");
ensureColumn("tasks", "sourceRunId", "TEXT DEFAULT ''");
ensureColumn("tasks", "completedAt", "TEXT DEFAULT ''");
ensureColumn("tasks", "updatedAt", "TEXT DEFAULT ''");

// Persistent tables for Autonomous Agent, Safety Control, Audit Trail, Reminders, Documents, Planner, and Settings
db.exec(`
  CREATE TABLE IF NOT EXISTS agent_control (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    killSwitchActive INTEGER NOT NULL DEFAULT 0,
    requiresRestart INTEGER NOT NULL DEFAULT 0,
    activatedAt TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_runs (
    id TEXT PRIMARY KEY,
    workflowType TEXT NOT NULL,
    status TEXT NOT NULL,
    currentStep TEXT DEFAULT '',
    totalSteps INTEGER DEFAULT 0,
    completedSteps INTEGER DEFAULT 0,
    startedAt TEXT NOT NULL,
    endedAt TEXT DEFAULT '',
    durationMs INTEGER DEFAULT 0,
    killSwitchTriggered INTEGER DEFAULT 0,
    requiresApproval INTEGER DEFAULT 0,
    errorMessage TEXT DEFAULT '',
    warningMessage TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    verificationResult TEXT DEFAULT '',
    inputMetaJson TEXT DEFAULT '{}',
    proposedActionJson TEXT DEFAULT '{}',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    runId TEXT NOT NULL,
    stepIndex INTEGER NOT NULL,
    stepName TEXT NOT NULL,
    status TEXT NOT NULL,
    startedAt TEXT DEFAULT '',
    endedAt TEXT DEFAULT '',
    message TEXT DEFAULT '',
    FOREIGN KEY (runId) REFERENCES agent_runs(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    runId TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    action TEXT NOT NULL,
    toolName TEXT DEFAULT '',
    sanitizedInput TEXT DEFAULT '{}',
    sanitizedOutput TEXT DEFAULT '{}',
    permissionDecision TEXT DEFAULT 'ALLOW',
    success INTEGER NOT NULL DEFAULT 1,
    error TEXT DEFAULT '',
    isStopEvent INTEGER NOT NULL DEFAULT 0,
    verificationResult TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    taskId INTEGER,
    dedupeKey TEXT UNIQUE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    triggerAt TEXT NOT NULL,
    delivered INTEGER DEFAULT 0,
    read INTEGER DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    mimeType TEXT NOT NULL,
    sizeBytes INTEGER NOT NULL,
    docType TEXT DEFAULT 'General',
    extractedText TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    extractedDataJson TEXT DEFAULT '{}',
    status TEXT DEFAULT 'Processed',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS planner_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    taskId INTEGER,
    planDate TEXT NOT NULL,
    startTime TEXT NOT NULL,
    endTime TEXT NOT NULL,
    title TEXT NOT NULL,
    blockType TEXT DEFAULT 'task',
    approved INTEGER DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
`);

const nowIso = new Date().toISOString();

db.prepare(`
  INSERT OR IGNORE INTO agent_control (id, killSwitchActive, requiresRestart, activatedAt, reason, updatedAt)
  VALUES (1, 0, 0, '', '', ?)
`).run(nowIso);

const defaultSettings = [
  ["displayName", "User"],
  ["theme", "dark"],
  ["soundEnabled", "true"],
  ["morningReminderTime", "09:00"],
  ["reminder24hEnabled", "true"],
  ["reminder30mEnabled", "true"],
  ["allowExternalAiTransmission", "false"],
  ["storeDocumentTextLocally", "true"],
];

const insertSetting = db.prepare(`
  INSERT OR IGNORE INTO settings (key, value, updatedAt)
  VALUES (?, ?, ?)
`);
for (const [key, value] of defaultSettings) {
  insertSetting.run(key, value, nowIso);
}

console.log(`LifePilot AI database connected successfully (${dbPath})!`);

module.exports = db;
