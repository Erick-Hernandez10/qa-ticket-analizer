const express = require('express');
const db = require('../db/connection');
const { requireAuth, requireProgramAccess } = require('../auth/middleware');
const { canDo, canAccessProgram } = require('../services/permissions.service');
const ai = require('../services/ai.service');
const github = require('../services/github.service');
const { createDraftPrForTicket } = require('../services/fix-pr.service');
const { writeAuditLog } = require('../services/audit.service');

const router = express.Router();

function loadTicketWithContextOr404(req, res, next) {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(parseInt(req.params.id, 10));
  if (!ticket) return res.status(404).json({ error: 'Ticket no encontrado.' });
  if (!canAccessProgram(req.user, ticket.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  req.ticket = ticket;
  req.version = db.prepare('SELECT * FROM versions WHERE id = ?').get(ticket.version_id);
  req.program = db.prepare('SELECT * FROM programs WHERE id = ?').get(ticket.program_id);
  next();
}

// Pide a la IA un fix sobre archivos puntuales (el tech lead/dev dice cuáles
// -- descubrir el archivo correcto en un repo desconocido queda fuera de
// alcance del MVP). No toca GitHub todavía, solo guarda la propuesta.
router.post('/tickets/:id/propose-fix', requireAuth, loadTicketWithContextOr404, async (req, res) => {
  const { filePaths } = req.body;
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    return res.status(400).json({ error: 'Pasa al menos una ruta de archivo (filePaths).' });
  }
  try {
    const files = [];
    for (const path of filePaths) {
      const file = await github.getFileContent(req.program.github_repo, path, req.version.branch);
      if (!file) return res.status(404).json({ error: `No se encontró "${path}" en la rama ${req.version.branch}.` });
      files.push({ path, content: file.content });
    }
    const analysis = await ai.proposeFix(req.ticket, files, { actorId: req.user.id });
    res.status(201).json({ analysis });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/tickets/:id/create-pr', requireAuth, loadTicketWithContextOr404, async (req, res) => {
  if (!canDo(req.user.role, 'createPr')) return res.status(403).json({ error: 'Tu rol no puede abrir Pull Requests.' });

  const latest = db.prepare('SELECT * FROM analyses WHERE ticket_id = ? ORDER BY created_at DESC LIMIT 1').get(req.ticket.id);
  if (!latest || !latest.proposed_fix) return res.status(400).json({ error: 'No hay un fix propuesto todavía. Usa "Generar fix" primero.' });

  let changes;
  try {
    changes = JSON.parse(latest.proposed_fix);
  } catch {
    return res.status(400).json({ error: 'El fix propuesto guardado no es válido.' });
  }

  try {
    const pullRequest = await createDraftPrForTicket(req.ticket, req.version, req.program, changes, { actorId: req.user.id });
    res.status(201).json({ pullRequest });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

router.get('/programs/:programId/pull-requests', requireAuth, requireProgramAccess(), (req, res) => {
  const programId = parseInt(req.params.programId, 10);
  const pullRequests = db.prepare(`
    SELECT pr.*, t.jira_key, t.summary AS ticket_summary
    FROM pull_requests pr JOIN tickets t ON t.id = pr.ticket_id
    WHERE t.program_id = ? ORDER BY pr.created_at DESC
  `).all(programId);
  res.json({ pullRequests });
});

function loadPrOr404(req, res, next) {
  const pr = db.prepare('SELECT * FROM pull_requests WHERE id = ?').get(parseInt(req.params.id, 10));
  if (!pr) return res.status(404).json({ error: 'Pull Request no encontrado.' });
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(pr.ticket_id);
  if (!canAccessProgram(req.user, ticket.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  req.pr = pr;
  next();
}

// "Actualizar CI" por botón en vez de un worker en segundo plano -- igual
// de válido para el MVP y una pieza menos corriendo todo el tiempo.
router.post('/pull-requests/:id/refresh-ci', requireAuth, loadPrOr404, async (req, res) => {
  try {
    const ciStatus = await github.getCombinedStatus(req.pr.repo, req.pr.source_branch);
    db.prepare("UPDATE pull_requests SET ci_status = ?, updated_at = datetime('now') WHERE id = ?").run(ciStatus, req.pr.id);
    res.json({ ciStatus });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/pull-requests/:id/discard', requireAuth, loadPrOr404, async (req, res) => {
  if (!canDo(req.user.role, 'createPr')) return res.status(403).json({ error: 'Tu rol no puede descartar Pull Requests.' });
  const reason = (req.body && req.body.reason) || 'Descartado sin motivo especificado.';

  try {
    if (req.pr.pr_number) await github.closePullRequest(req.pr.repo, req.pr.pr_number);
  } catch {
    // No bloquea el descarte local si falla el cierre en GitHub -- se registra igual.
  }

  db.prepare("UPDATE pull_requests SET status = 'discarded', discard_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, req.pr.id);
  const updated = db.prepare('SELECT * FROM pull_requests WHERE id = ?').get(req.pr.id);
  writeAuditLog(req.user.id, 'pull_request.discard', 'pull_request', req.pr.id, null, updated);
  res.json({ pullRequest: updated });
});

module.exports = router;
