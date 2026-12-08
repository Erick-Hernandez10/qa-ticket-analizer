const express = require('express');
const { z } = require('zod');
const db = require('../db/connection');
const { requireAuth, requireRole } = require('../auth/middleware');
const { writeAuditLog } = require('../services/audit.service');

const router = express.Router();

// Alta de usuarios -- solo admin. La pantalla de Configuración → Usuarios y
// permisos (Etapa 6) es la interfaz; esto es la API que ya pide el
// documento ("GET|POST|DELETE /users"), necesaria desde ya porque si no,
// nadie más que el primer admin automático podría usar el sistema hasta
// que esa pantalla exista.
router.get('/users', requireAuth, requireRole('admin'), (req, res) => {
  const users = db.prepare('SELECT id, github_login, name, avatar_url, role, status, created_at, last_login_at FROM users ORDER BY created_at').all();
  const programsByUser = db.prepare('SELECT user_id, program_id FROM user_programs').all();
  res.json({
    users: users.map((u) => ({
      ...u,
      programIds: programsByUser.filter((p) => p.user_id === u.id).map((p) => p.program_id),
    })),
  });
});

const createUserSchema = z.object({
  githubLogin: z.string().min(1),
  role: z.enum(['admin', 'tech_lead', 'scrum_master', 'developer']),
  programIds: z.array(z.number().int()).default([]),
});

router.post('/users', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const { githubLogin, role, programIds } = parsed.data;
  const login = githubLogin.trim().toLowerCase();

  const existing = db.prepare('SELECT id FROM users WHERE github_login = ?').get(login);
  if (existing) return res.status(409).json({ error: 'Ese usuario de GitHub ya está dado de alta.' });

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO users (github_login, name, role, status) VALUES (?, ?, ?, 'invited')
    `).run(login, login, role);
    const userId = info.lastInsertRowid;
    const insertProgram = db.prepare('INSERT INTO user_programs (user_id, program_id) VALUES (?, ?)');
    programIds.forEach((pid) => insertProgram.run(userId, pid));
    return userId;
  });
  const userId = tx();

  writeAuditLog(req.user.id, 'user.created', 'user', userId, null, { githubLogin: login, role, programIds });
  res.status(201).json({ id: userId, githubLogin: login, role, status: 'invited', programIds });
});

router.delete('/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });
  if (user.id === req.user.id) return res.status(400).json({ error: 'No puedes quitarte acceso a ti mismo.' });

  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  writeAuditLog(req.user.id, 'user.removed', 'user', id, { githubLogin: user.github_login, role: user.role }, null);
  res.json({ ok: true });
});

module.exports = router;
