const fetch = require('node-fetch');
const env = require('../config/env');

function isConfigured() {
  return !!(env.jiraBaseUrl && env.jiraServiceAccountEmail && env.jiraApiToken);
}

function authHeader() {
  const token = Buffer.from(`${env.jiraServiceAccountEmail}:${env.jiraApiToken}`).toString('base64');
  return `Basic ${token}`;
}

async function searchIssues(jql, { maxResults = 100 } = {}) {
  if (!isConfigured()) throw new Error('Jira no está configurado (faltan JIRA_BASE_URL/JIRA_SERVICE_ACCOUNT_EMAIL/JIRA_API_TOKEN).');
  const fields = 'summary,description,status,priority,issuetype,created,updated,fixVersions,project';
  const url = `${env.jiraBaseUrl}/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&fields=${fields}`;
  const res = await fetch(url, { headers: { Authorization: authHeader(), Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Jira respondió ${res.status} al buscar issues: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const data = await res.json();
  return data.issues || [];
}

// El campo "description" de la API v3 viene en ADF (Atlassian Document
// Format), no texto plano -- se aplana a algo legible para guardar/mostrar.
function adfToPlainText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.text) return node.text;
  if (Array.isArray(node.content)) {
    const sep = node.type === 'paragraph' || node.type === 'heading' ? '\n' : '';
    return node.content.map(adfToPlainText).join(sep);
  }
  return '';
}

function normalizeIssue(issue) {
  const f = issue.fields || {};
  return {
    jiraKey: issue.key,
    summary: f.summary || '',
    description: adfToPlainText(f.description),
    status: f.status ? f.status.name : null,
    priority: f.priority ? f.priority.name : null,
    issueTypeName: f.issuetype ? f.issuetype.name : null,
    projectKey: f.project ? f.project.key : null,
    fixVersions: (f.fixVersions || []).map((v) => v.name),
    createdAt: f.created || null,
    updatedAt: f.updated || null,
  };
}

// Comenta en un issue de Jira -- se usa tanto para "Publicar documentación"
// como para "Pedir info", ambas acciones son siempre un comentario manual
// aprobado por un clic, nunca un cambio automático de estado.
async function addComment(issueKey, text) {
  if (!isConfigured()) throw new Error('Jira no está configurado (faltan JIRA_BASE_URL/JIRA_SERVICE_ACCOUNT_EMAIL/JIRA_API_TOKEN).');
  const res = await fetch(`${env.jiraBaseUrl}/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    }),
  });
  if (!res.ok) throw new Error(`Jira respondió ${res.status} al comentar: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.json();
}

module.exports = { isConfigured, searchIssues, normalizeIssue, adfToPlainText, addComment };
