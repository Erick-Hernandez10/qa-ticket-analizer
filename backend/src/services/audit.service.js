const db = require('../db/connection');

function writeAuditLog(actorId, action, entityType, entityId, before, after) {
  db.prepare(`
    INSERT INTO audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorId, action, entityType, entityId, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
}

module.exports = { writeAuditLog };
