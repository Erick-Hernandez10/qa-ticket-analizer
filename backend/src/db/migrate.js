const fs = require('fs');
const path = require('path');
const db = require('./connection');

db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

const dir = path.join(__dirname, 'migrations');
const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
let ran = 0;
for (const file of files) {
  if (applied.has(file)) continue;
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    db.exec('COMMIT');
    console.log(`✓ Migración aplicada: ${file}`);
    ran++;
  } catch (err) {
    db.exec('ROLLBACK');
    console.error(`✖ Falló la migración ${file}:`, err.message);
    process.exit(1);
  }
}

console.log(ran ? `Listo: ${ran} migración(es) aplicada(s).` : 'Nada por migrar, la base ya está al día.');
