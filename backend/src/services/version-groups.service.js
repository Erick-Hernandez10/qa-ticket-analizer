const db = require('../db/connection');

// Fusionar solo asigna group_id a versiones existentes -- nunca mueve ni
// copia tickets. Por eso separar (deleteVersionGroup) es perfectamente
// reversible: no hay nada que reconstruir, solo se borra la etiqueta.
function createVersionGroup(programId, name, versionIds, actorId) {
  if (!name || !Array.isArray(versionIds) || versionIds.length < 2) {
    throw new Error('Falta "name" o al menos 2 versionIds para fusionar.');
  }
  const versions = db.prepare(`SELECT * FROM versions WHERE id IN (${versionIds.map(() => '?').join(',')})`).all(...versionIds);
  if (versions.length !== versionIds.length || versions.some((v) => v.program_id !== programId)) {
    throw new Error('Alguna versión no existe o no pertenece a este programa.');
  }

  const tx = db.transaction(() => {
    const groupId = db.prepare('INSERT INTO version_groups (program_id, name, created_by) VALUES (?, ?, ?)').run(programId, name, actorId).lastInsertRowid;
    const update = db.prepare('UPDATE versions SET group_id = ? WHERE id = ?');
    versionIds.forEach((vid) => update.run(groupId, vid));
    return groupId;
  });
  return tx();
}

// "Separar": todas las versiones del grupo vuelven a group_id NULL y el
// grupo se borra -- cada versión queda exactamente como antes de fusionar.
function deleteVersionGroup(groupId) {
  const tx = db.transaction(() => {
    db.prepare('UPDATE versions SET group_id = NULL WHERE group_id = ?').run(groupId);
    db.prepare('DELETE FROM version_groups WHERE id = ?').run(groupId);
  });
  tx();
}

function listVersionGroups(programId) {
  const groups = db.prepare('SELECT * FROM version_groups WHERE program_id = ? ORDER BY created_at DESC').all(programId);
  return groups.map((g) => ({
    ...g,
    versions: db.prepare('SELECT id, version, branch FROM versions WHERE group_id = ?').all(g.id),
  }));
}

// jira_key es único en toda la tabla -- un ticket nunca pertenece a dos
// versiones, así que la unión por group_id ya garantiza que cada ticket
// sale una sola vez, sin necesidad de deduplicar aquí.
function getGroupTickets(groupId) {
  return db.prepare(`
    SELECT t.*, v.version AS origin_version,
      (SELECT category FROM analyses a WHERE a.ticket_id = t.id ORDER BY a.created_at DESC LIMIT 1) AS latest_category,
      (SELECT confidence FROM analyses a WHERE a.ticket_id = t.id ORDER BY a.created_at DESC LIMIT 1) AS latest_confidence
    FROM tickets t JOIN versions v ON v.id = t.version_id
    WHERE v.group_id = ? ORDER BY t.jira_created_at DESC
  `).all(groupId);
}

module.exports = { createVersionGroup, deleteVersionGroup, listVersionGroups, getGroupTickets };
