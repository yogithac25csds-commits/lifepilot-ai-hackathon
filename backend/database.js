
const Database = require("better-sqlite3");

const db = new Database("lifepilot.db");

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    priority TEXT DEFAULT 'Medium',
    dueDate TEXT DEFAULT '',
    completed INTEGER DEFAULT 0,
    createdAt TEXT NOT NULL
  )
`);

console.log("LifePilot AI database connected successfully!");

module.exports = db;
