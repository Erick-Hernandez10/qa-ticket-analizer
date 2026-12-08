const db = require('../db/connection');
const github = require('./github.service');
const { writeAuditLog } = require('./audit.service');

function getBlockedPaths(program) {
  try {
    const parsed = JSON.parse(program.blocked_paths || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isPathBlocked(path, blockedPaths) {
  return blockedPaths.some((blocked) => path === blocked || path.startsWith(blocked.endsWith('/') ? blocked : `${blocked}/`));
}

// Abre el PR en draft contra la rama de la versión, sin clonar el repo
// (todo vía la API de contenidos/git de GitHub). El chequeo de carpetas
// bloqueadas corre ANTES de crear la rama o cualquier commit -- si algo
// está bloqueado, no se toca el repo en absoluto.
async function createDraftPrForTicket(ticket, version, program, changes, { actorId, title, body } = {}) {
  if (!changes || !changes.length) throw new Error('No hay cambios propuestos para abrir un PR.');

  const blockedPaths = getBlockedPaths(program);
  const blocked = changes.map((c) => c.path).filter((p) => isPathBlocked(p, blockedPaths));
  if (blocked.length) {
    throw new Error(`El fix toca carpetas bloqueadas: ${blocked.join(', ')}. No se creó ninguna rama ni commit.`);
  }

  const branchName = `fix/${ticket.jira_key.toLowerCase()}-${Date.now()}`;
  await github.createBranch(program.github_repo, branchName, version.branch);

  for (const change of changes) {
    const existing = await github.getFileContent(program.github_repo, change.path, branchName);
    await github.updateFileContent(
      program.github_repo,
      change.path,
      change.newContent,
      `fix(${ticket.jira_key}): ${title || 'fix propuesto'}`,
      branchName,
      existing ? existing.sha : undefined,
    );
  }

  const pr = await github.createDraftPullRequest(program.github_repo, {
    title: title || `${ticket.jira_key}: fix propuesto`,
    head: branchName,
    base: version.branch,
    body: body || `PR en draft generado para ${ticket.jira_key}. Requiere revisión humana antes de marcarse "Ready for review" -- nunca se mergea automáticamente.`,
  });

  const info = db.prepare(`
    INSERT INTO pull_requests (ticket_id, pr_number, repo, source_branch, target_branch, status, created_by)
    VALUES (?, ?, ?, ?, ?, 'draft', ?)
  `).run(ticket.id, pr.number, program.github_repo, branchName, version.branch, actorId || null);

  const record = db.prepare('SELECT * FROM pull_requests WHERE id = ?').get(info.lastInsertRowid);
  writeAuditLog(actorId, 'pull_request.create', 'pull_request', record.id, null, record);
  return record;
}

module.exports = { isPathBlocked, getBlockedPaths, createDraftPrForTicket };
