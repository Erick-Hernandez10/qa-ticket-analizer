const express = require('express');
const db = require('../db/connection');
const { requireAuth } = require('../auth/middleware');
const { getVisibleProgramIds, canDo } = require('../services/permissions.service');

const router = express.Router();

router.get('/me', requireAuth, (req, res) => {
  const programIds = getVisibleProgramIds(req.user);
  const programs = programIds.length
    ? db.prepare(`SELECT id, name FROM programs WHERE id IN (${programIds.map(() => '?').join(',')})`).all(...programIds)
    : [];
  res.json({
    login: req.user.github_login,
    name: req.user.name,
    avatarUrl: req.user.avatar_url,
    role: req.user.role,
    programs,
    // El frontend usa esto para mostrar/ocultar botones (publicar en Jira,
    // registrar versión, etc.) sin hardcodear la matriz de roles.
    capabilities: {
      registerVersion: canDo(req.user.role, 'registerVersion'),
      merge: canDo(req.user.role, 'merge'),
      createPr: canDo(req.user.role, 'createPr'),
      publishJira: canDo(req.user.role, 'publishJira'),
      settings: canDo(req.user.role, 'settings'),
    },
  });
});

module.exports = router;
