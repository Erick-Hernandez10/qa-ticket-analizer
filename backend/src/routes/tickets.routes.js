const express = require('express');
const db = require('../db/connection');
const { requireAuth } = require('../auth/middleware');
const { canDo, canAccessProgram } = require('../services/permissions.service');
const ai = require('../services/ai.service');
const jira = require('../services/jira.service');
const { writeAuditLog } = require('../services/audit.service');

const router = express.Router();

function loadTicketOr404(req, res, next) {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(parseInt(req.params.id, 10));
  if (!ticket) return res.status(404).json({ error: 'Ticket no encontrado.' });
  if (!canAccessProgram(req.user, ticket.program_id)) return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
  req.ticket = ticket;
  next();
}

function latestAnalysis(ticketId) {
  return db.prepare('SELECT * FROM analyses WHERE ticket_id = ? ORDER BY created_at DESC LIMIT 1').get(ticketId);
}

router.get('/tickets/:id', requireAuth, loadTicketOr404, (req, res) => {
  const analyses = db.prepare('SELECT * FROM analyses WHERE ticket_id = ? ORDER BY created_at DESC').all(req.ticket.id);
  const jiraActions = db.prepare('SELECT * FROM jira_actions WHERE ticket_id = ? ORDER BY created_at DESC').all(req.ticket.id);
  res.json({ ticket: req.ticket, analyses, jiraActions });
});

// Clasificar (o re-clasificar) con IA -- cualquiera con acceso al programa
// puede disparar un análisis; publicar en Jira es lo que queda restringido
// por rol (ver /publish-documentation y /request-info).
router.post('/tickets/:id/analyze', requireAuth, loadTicketOr404, async (req, res) => {
  try {
    const analysis = await ai.classifyTicket(req.ticket, { actorId: req.user.id });
    writeAuditLog(req.user.id, 'ticket.analyze', 'ticket', req.ticket.id, null, analysis);
    res.status(201).json({ analysis });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

const VALID_CATEGORIES = ['code', 'config', 'other', 'info', 'needs_review'];

router.post('/tickets/:id/override', requireAuth, loadTicketOr404, (req, res) => {
  const { category, confidence, analysisText } = req.body;
  if (!VALID_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Categoría inválida.' });
  const conf = Number.isInteger(confidence) ? Math.max(0, Math.min(100, confidence)) : 100;

  const info = db.prepare(`
    INSERT INTO analyses (ticket_id, category, confidence, analysis_text, is_manual_override, created_by)
    VALUES (?, ?, ?, ?, 1, ?)
  `).run(req.ticket.id, category, conf, analysisText || `Reclasificado manualmente por ${req.user.github_login}.`, req.user.id);

  const analysis = db.prepare('SELECT * FROM analyses WHERE id = ?').get(info.lastInsertRowid);
  writeAuditLog(req.user.id, 'ticket.override', 'ticket', req.ticket.id, null, analysis);
  res.status(201).json({ analysis });
});

function recordJiraComment(ticketId, text, approvedBy) {
  return (async () => {
    let result = 'success';
    let errorMessage = null;
    try {
      await jira.addComment(db.prepare('SELECT jira_key FROM tickets WHERE id = ?').get(ticketId).jira_key, text);
    } catch (err) {
      result = 'failed';
      errorMessage = err.message;
    }
    const info = db.prepare(`
      INSERT INTO jira_actions (ticket_id, action_type, content, approved_by, result, error_message)
      VALUES (?, 'comment', ?, ?, ?, ?)
    `).run(ticketId, text, approvedBy, result, errorMessage);
    return db.prepare('SELECT * FROM jira_actions WHERE id = ?').get(info.lastInsertRowid);
  })();
}

router.post('/tickets/:id/publish-documentation', requireAuth, loadTicketOr404, async (req, res) => {
  if (!canDo(req.user.role, 'publishJira')) return res.status(403).json({ error: 'Tu rol no puede publicar en Jira.' });
  const analysis = latestAnalysis(req.ticket.id);
  const text = (req.body && req.body.text) || (analysis && analysis.proposed_documentation);
  if (!text) return res.status(400).json({ error: 'No hay documentación propuesta para publicar. Analiza el ticket primero o escribe el texto a mano.' });

  const jiraAction = await recordJiraComment(req.ticket.id, text, req.user.id);
  writeAuditLog(req.user.id, 'ticket.publish_documentation', 'ticket', req.ticket.id, null, jiraAction);
  if (jiraAction.result === 'failed') return res.status(502).json({ error: jiraAction.error_message, jiraAction });
  res.status(201).json({ jiraAction });
});

const DEFAULT_REQUEST_INFO_TEXT = 'Se necesita más información para poder diagnosticar este ticket. ¿Podrías agregar pasos de reproducción, evidencia (logs/capturas) y el dispositivo/versión exactos?';

router.post('/tickets/:id/request-info', requireAuth, loadTicketOr404, async (req, res) => {
  if (!canDo(req.user.role, 'publishJira')) return res.status(403).json({ error: 'Tu rol no puede comentar en Jira.' });
  const text = (req.body && req.body.text) || DEFAULT_REQUEST_INFO_TEXT;

  const jiraAction = await recordJiraComment(req.ticket.id, text, req.user.id);
  writeAuditLog(req.user.id, 'ticket.request_info', 'ticket', req.ticket.id, null, jiraAction);
  if (jiraAction.result === 'failed') return res.status(502).json({ error: jiraAction.error_message, jiraAction });
  res.status(201).json({ jiraAction });
});

module.exports = router;
