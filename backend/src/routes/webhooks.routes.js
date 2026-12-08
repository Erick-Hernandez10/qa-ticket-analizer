const express = require('express');
const crypto = require('crypto');
const env = require('../config/env');
const jira = require('../services/jira.service');
const { ingestNormalizedIssue } = require('../services/ingestion.service');

const router = express.Router();

function secretMatches(provided) {
  if (!provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(env.jiraWebhookSharedSecret));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Jira Automation manda el secreto compartido como query param o header
// propio (no firma HMAC por default) -- se compara en tiempo constante.
// app.js ya aplica express.json() a nivel global, así que aquí no se vuelve
// a parsear el body (leer el stream dos veces lo deja colgado).
router.post('/jira', (req, res) => {
  if (!env.jiraWebhookSharedSecret) {
    return res.status(503).json({ error: 'Webhook de Jira no configurado (falta JIRA_WEBHOOK_SHARED_SECRET).' });
  }
  const provided = req.query.secret || req.headers['x-jira-webhook-secret'];
  if (!secretMatches(provided)) return res.status(401).json({ error: 'Secreto inválido.' });

  const issue = req.body && req.body.issue;
  if (!issue) return res.status(400).json({ error: 'Payload sin "issue".' });

  const normalized = jira.normalizeIssue(issue);
  const result = ingestNormalizedIssue(normalized);
  res.json({ received: true, jiraKey: normalized.jiraKey, ...result });
});

module.exports = router;
