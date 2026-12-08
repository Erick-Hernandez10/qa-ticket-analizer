const express = require('express');
const db = require('../db/connection');
const { requireAuth } = require('../auth/middleware');
const { getVisibleProgramIds } = require('../services/permissions.service');

const router = express.Router();

// Lista los programas visibles para el usuario autenticado -- filtrado en
// el backend (getVisibleProgramIds), nunca confiando en query params del
// cliente. Este es el endpoint que prueba que el filtro por programa
// funciona llamando la API directo, no solo por la interfaz.
router.get('/programs', requireAuth, (req, res) => {
  const programIds = getVisibleProgramIds(req.user);
  const programs = programIds.length
    ? db.prepare(`SELECT id, name, github_repo, jira_project_key FROM programs WHERE id IN (${programIds.map(() => '?').join(',')})`).all(...programIds)
    : [];
  res.json({ programs });
});

module.exports = router;
