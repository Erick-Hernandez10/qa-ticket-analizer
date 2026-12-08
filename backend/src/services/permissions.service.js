const db = require('../db/connection');

const DEFAULT_ROLE_PERMISSIONS = {
  admin: { registerVersion: true, merge: true, createPr: true, publishJira: true, settings: true },
  tech_lead: { registerVersion: true, merge: true, createPr: true, publishJira: true, settings: false },
  scrum_master: { registerVersion: true, merge: true, createPr: false, publishJira: true, settings: false },
  developer: { registerVersion: false, merge: false, createPr: true, publishJira: false, settings: false },
};

// La matriz es editable desde Configuración → Usuarios y permisos (vive en
// settings.role_permissions); si no existe todavía, se usa la de arriba.
function getRolePermissions() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'role_permissions'").get();
  if (!row) return DEFAULT_ROLE_PERMISSIONS;
  try {
    return JSON.parse(row.value);
  } catch {
    return DEFAULT_ROLE_PERMISSIONS;
  }
}

function canDo(role, action) {
  const matrix = getRolePermissions();
  return !!(matrix[role] && matrix[role][action]);
}

function setRolePermissions(matrix, updatedBy) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_by) VALUES ('role_permissions', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
  `).run(JSON.stringify(matrix), updatedBy);
}

// Programas visibles para un usuario: admin ve todos, el resto solo los
// asignados en user_programs. Esto se resuelve en cada consulta del
// backend, nunca confiando en lo que mande el cliente.
function getVisibleProgramIds(user) {
  if (user.role === 'admin') {
    return db.prepare('SELECT id FROM programs').all().map((r) => r.id);
  }
  return db.prepare('SELECT program_id AS id FROM user_programs WHERE user_id = ?').all(user.id).map((r) => r.id);
}

function canAccessProgram(user, programId) {
  if (user.role === 'admin') return true;
  const row = db.prepare('SELECT 1 FROM user_programs WHERE user_id = ? AND program_id = ?').get(user.id, programId);
  return !!row;
}

module.exports = { DEFAULT_ROLE_PERMISSIONS, getRolePermissions, canDo, setRolePermissions, getVisibleProgramIds, canAccessProgram };
