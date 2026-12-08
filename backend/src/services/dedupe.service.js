const crypto = require('crypto');
const db = require('../db/connection');

function computeContentHash(normalizedIssue) {
  const raw = [normalizedIssue.summary, normalizedIssue.description, normalizedIssue.status, normalizedIssue.priority].join('\u0000');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

// El documento solo distingue QA/QC -- cualquier otro tipo de issue de Jira
// se ignora (nunca entra a la tabla tickets).
function mapIssueTypeToColumn(issueTypeName) {
  const name = (issueTypeName || '').toUpperCase();
  if (name.includes('QC')) return 'QC';
  if (name.includes('QA')) return 'QA';
  return null;
}

// jira_key es UNIQUE en la tabla -- este upsert es lo que hace que ver el
// mismo ticket por webhook y por el siguiente ciclo de polling nunca lo
// duplique, sin importar cuál de los dos lo vio primero.
const upsertStmt = db.prepare(`
  INSERT INTO tickets (jira_key, program_id, version_id, issue_type, summary, description, jira_status, jira_priority, content_hash, jira_created_at, jira_updated_at, last_synced_at)
  VALUES (@jiraKey, @programId, @versionId, @issueType, @summary, @description, @jiraStatus, @jiraPriority, @contentHash, @jiraCreatedAt, @jiraUpdatedAt, datetime('now'))
  ON CONFLICT(jira_key) DO UPDATE SET
    version_id = excluded.version_id,
    summary = excluded.summary,
    description = excluded.description,
    jira_status = excluded.jira_status,
    jira_priority = excluded.jira_priority,
    content_hash = excluded.content_hash,
    jira_updated_at = excluded.jira_updated_at,
    last_synced_at = datetime('now')
`);

function upsertTicketFromIssue(normalizedIssue, { programId, versionId }) {
  const issueType = mapIssueTypeToColumn(normalizedIssue.issueTypeName);
  if (!issueType) {
    return { skipped: true, reason: `Tipo de issue "${normalizedIssue.issueTypeName}" no es QA/QC.` };
  }

  const before = db.prepare('SELECT content_hash FROM tickets WHERE jira_key = ?').get(normalizedIssue.jiraKey);
  const contentHash = computeContentHash(normalizedIssue);

  upsertStmt.run({
    jiraKey: normalizedIssue.jiraKey,
    programId,
    versionId,
    issueType,
    summary: normalizedIssue.summary,
    description: normalizedIssue.description,
    jiraStatus: normalizedIssue.status,
    jiraPriority: normalizedIssue.priority,
    contentHash,
    jiraCreatedAt: normalizedIssue.createdAt,
    jiraUpdatedAt: normalizedIssue.updatedAt,
  });

  const ticket = db.prepare('SELECT * FROM tickets WHERE jira_key = ?').get(normalizedIssue.jiraKey);
  const isNew = !before;
  const changed = isNew || before.content_hash !== contentHash;
  return { ticket, isNew, changed, skipped: false };
}

module.exports = { computeContentHash, mapIssueTypeToColumn, upsertTicketFromIssue };
