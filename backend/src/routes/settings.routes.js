const express = require('express');
const { z } = require('zod');
const db = require('../db/connection');
const { requireAuth, requireRole } = require('../auth/middleware');
const { getRolePermissions, setRolePermissions } = require('../services/permissions.service');

const router = express.Router();

router.get('/settings/role-permissions', requireAuth, requireRole('admin'), (req, res) => {
  res.json({ rolePermissions: getRolePermissions() });
});

const roleShape = z.object({
  registerVersion: z.boolean(),
  merge: z.boolean(),
  createPr: z.boolean(),
  publishJira: z.boolean(),
  settings: z.boolean(),
});
const matrixSchema = z.object({ admin: roleShape, tech_lead: roleShape, scrum_master: roleShape, developer: roleShape });

router.put('/settings/role-permissions', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = matrixSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  setRolePermissions(parsed.data, req.user.id);
  res.json({ rolePermissions: parsed.data });
});

function serializeProgram(p) {
  return { ...p, issue_types: JSON.parse(p.issue_types), blocked_paths: JSON.parse(p.blocked_paths) };
}

// Ve/edita TODOS los programas, no solo los visibles para el usuario --
// administración es siempre a nivel admin, independiente del filtro por
// programa que aplica al resto de la app.
router.get('/admin/programs', requireAuth, requireRole('admin'), (req, res) => {
  const programs = db.prepare('SELECT * FROM programs ORDER BY name').all();
  res.json({ programs: programs.map(serializeProgram) });
});

router.patch('/admin/programs/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM programs WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Programa no encontrado.' });

  const { githubRepo, jiraProjectKey, branchPattern, issueTypes, blockedPaths } = req.body;
  db.prepare(`
    UPDATE programs SET
      github_repo = COALESCE(?, github_repo),
      jira_project_key = COALESCE(?, jira_project_key),
      branch_pattern = COALESCE(?, branch_pattern),
      issue_types = COALESCE(?, issue_types),
      blocked_paths = COALESCE(?, blocked_paths),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    githubRepo ?? null,
    jiraProjectKey ?? null,
    branchPattern ?? null,
    Array.isArray(issueTypes) ? JSON.stringify(issueTypes) : null,
    Array.isArray(blockedPaths) ? JSON.stringify(blockedPaths) : null,
    id,
  );
  res.json({ program: serializeProgram(db.prepare('SELECT * FROM programs WHERE id = ?').get(id)) });
});

router.get('/admin/audit-log', requireAuth, requireRole('admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT a.*, u.github_login AS actor_login
    FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 200
  `).all();
  res.json({ auditLog: rows });
});

module.exports = router;
