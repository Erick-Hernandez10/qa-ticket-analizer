const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const env = require('../config/env');

// ':memory:' es el modo in-memory de SQLite (usado en tests) -- no se debe
// resolver como ruta de archivo.
const dbPath = env.dbPath === ':memory:' ? env.dbPath : path.resolve(path.join(__dirname, '..', '..'), env.dbPath);
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

module.exports = db;
