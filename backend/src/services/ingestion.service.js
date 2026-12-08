const db = require('../db/connection');
const jira = require('./jira.service');
const { upsertTicketFromIssue } = require('./dedupe.service');

// Resuelve a qué versión registrada pertenece un issue de Jira, cruzando
// project key (-> programa) con fixVersions (-> versión). Si no hay una
// versión registrada que calce, el issue se ignora -- no se inventa una.
function resolveVersionForIssue(normalizedIssue) {
  const program = db.prepare('SELECT * FROM programs WHERE jira_project_key = ?').get(normalizedIssue.projectKey);
  if (!program) return null;
  for (const fixVersion of normalizedIssue.fixVersions) {
    const version = db.prepare('SELECT * FROM versions WHERE program_id = ? AND jira_fix_version = ?').get(program.id, fixVersion);
    if (version) return { program, version };
  }
  return null;
}

function ingestNormalizedIssue(normalizedIssue) {
  const match = resolveVersionForIssue(normalizedIssue);
  if (!match) {
    return { skipped: true, reason: `Sin versión registrada para el proyecto "${normalizedIssue.projectKey}" / fixVersions [${normalizedIssue.fixVersions.join(', ')}].` };
  }
  return upsertTicketFromIssue(normalizedIssue, { programId: match.program.id, versionId: match.version.id });
}

async function pollVersion(version) {
  const issues = await jira.searchIssues(version.jql);
  const results = issues.map((raw) => upsertTicketFromIssue(jira.normalizeIssue(raw), { programId: version.program_id, versionId: version.id }));
  db.prepare("UPDATE versions SET last_synced_at = datetime('now') WHERE id = ?").run(version.id);
  return results;
}

async function pollAllActiveVersions() {
  const versions = db.prepare("SELECT * FROM versions WHERE status IN ('monitoring', 'analyzing')").all();
  const summary = [];
  for (const version of versions) {
    try {
      const results = await pollVersion(version);
      summary.push({
        versionId: version.id,
        ok: true,
        new: results.filter((r) => r.isNew).length,
        updated: results.filter((r) => !r.isNew && r.changed).length,
      });
    } catch (err) {
      summary.push({ versionId: version.id, ok: false, error: err.message });
    }
  }
  return summary;
}

module.exports = { resolveVersionForIssue, ingestNormalizedIssue, pollVersion, pollAllActiveVersions };
