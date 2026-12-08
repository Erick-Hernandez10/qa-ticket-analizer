const express = require('express');
const db = require('../db/connection');
const { requireAuth, requireProgramAccess } = require('../auth/middleware');
const { canDo, canAccessProgram } = require('../services/permissions.service');
const github = require('../services/github.service');
const { pollVersion } = require('../services/ingestion.service');
const { writeAuditLog } = require('../services/audit.service');
const versionGroups = require('../services/version-groups.service');

const router = express.Router();

router.get('/programs/:programId/versions', requireAuth, requireProgramAccess(), (req, res) => {
  const programId = parseInt(req.params.programId, 10);
  const versions = db.prepare(`
    SELECT v.*, vg.name AS group_name, (SELECT COUNT(*) FROM tickets t WHERE t.version_id = v.id) AS ticket_count
    FROM versions v LEFT JOIN version_groups vg ON vg.id = v.group_id
    WHERE v.program_id = ? ORDER BY v.created_at DESC
  `).all(programId);
  res.json({ versions });
});

router.get('/programs/:programId/version-groups', requireAuth, requireProgramAccess(), (req, res) => {
  res.json({ versionGroups: versionGroups.listVersionGroups(parseInt(req.params.programId, 10)) });
});

router.post('/programs/:programId/version-groups', requireAuth, requireProgramAccess(), (req, res) => {
  if (!canDo(req.user.role, 'merge')) return res.status(403).json({ error: 'Tu rol no puede fusionar versiones.' });
  const programId = parseInt(req.params.programId, 10);
  try {
    const groupId = versionGroups.createVersionGroup(programId, req.body.name, req.body.versionIds, req.user.id);
    writeAuditLog(req.user.id, 'version_group.create', 'version_group', groupId, null, { name: req.body.name, versionIds: req.body.versionIds });
    res.status(201).json({ versionGroupId: groupId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/version-groups/:id', requireAuth, (req, res) => {
  const groupId = parseInt(req.params.id, 10);
  const group = db.prepare('SELECT * FROM version_groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'Grupo no encontrado.' });
  if (!canAccessProgram(req.user, group.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  if (!canDo(req.user.role, 'merge')) return res.status(403).json({ error: 'Tu rol no puede separar versiones.' });

  versionGroups.deleteVersionGroup(groupId);
  writeAuditLog(req.user.id, 'version_group.delete', 'version_group', groupId, group, null);
  res.json({ ok: true });
});

router.get('/version-groups/:id/tickets', requireAuth, (req, res) => {
  const groupId = parseInt(req.params.id, 10);
  const group = db.prepare('SELECT * FROM version_groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'Grupo no encontrado.' });
  if (!canAccessProgram(req.user, group.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  res.json({ tickets: versionGroups.getGroupTickets(groupId) });
});

router.post('/programs/:programId/versions', requireAuth, requireProgramAccess(), async (req, res) => {
  if (!canDo(req.user.role, 'registerVersion')) return res.status(403).json({ error: 'Tu rol no puede registrar versiones.' });

  const programId = parseInt(req.params.programId, 10);
  const { version, branch, jiraFixVersion, jql, detectionMode, prMode } = req.body;
  if (!version || !branch || !jiraFixVersion || !jql) {
    return res.status(400).json({ error: 'Faltan campos obligatorios (version, branch, jiraFixVersion, jql).' });
  }

  const program = db.prepare('SELECT * FROM programs WHERE id = ?').get(programId);

  // No bloquea el registro si GitHub no está configurado o la rama no
  // existe todavía -- solo informa, como el resto de integraciones opcionales.
  let branchWarning = null;
  try {
    const exists = await github.branchExists(program.github_repo, branch);
    if (exists === false) branchWarning = `La rama "${branch}" no existe todavía en ${program.github_repo}.`;
  } catch (err) {
    branchWarning = `No se pudo verificar la rama en GitHub: ${err.message}`;
  }

  try {
    const result = db.prepare(`
      INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(programId, version, branch, jiraFixVersion, jql, detectionMode || 'webhook_polling', prMode || 'on_demand', req.user.id);
    const created = db.prepare('SELECT * FROM versions WHERE id = ?').get(result.lastInsertRowid);
    writeAuditLog(req.user.id, 'version.create', 'version', created.id, null, created);
    res.status(201).json({ version: created, branchWarning });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return res.status(409).json({ error: `Ya existe la versión "${version}" en este programa.` });
    throw err;
  }
});

function loadVersionOr404(req, res, next) {
  const version = db.prepare('SELECT * FROM versions WHERE id = ?').get(parseInt(req.params.id, 10));
  if (!version) return res.status(404).json({ error: 'Versión no encontrada.' });
  if (!canAccessProgram(req.user, version.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  req.version = version;
  next();
}

router.get('/versions/:id/tickets', requireAuth, loadVersionOr404, (req, res) => {
  const tickets = db.prepare(`
    SELECT t.*,
      (SELECT category FROM analyses a WHERE a.ticket_id = t.id ORDER BY a.created_at DESC LIMIT 1) AS latest_category,
      (SELECT confidence FROM analyses a WHERE a.ticket_id = t.id ORDER BY a.created_at DESC LIMIT 1) AS latest_confidence
    FROM tickets t WHERE t.version_id = ? ORDER BY t.jira_created_at DESC
  `).all(req.version.id);
  res.json({ tickets });
});

// Dispara un ciclo de polling para esta versión ya mismo -- sirve tanto
// para no esperar el intervalo configurado como para probar la ingesta
// sin depender de que el webhook de Jira ya esté expuesto por ngrok.
router.post('/versions/:id/sync', requireAuth, loadVersionOr404, async (req, res) => {
  try {
    const results = await pollVersion(req.version);
    res.json({
      synced: true,
      new: results.filter((r) => r.isNew).length,
      updated: results.filter((r) => !r.isNew && r.changed).length,
      skipped: results.filter((r) => r.skipped).length,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

module.exports = router;
