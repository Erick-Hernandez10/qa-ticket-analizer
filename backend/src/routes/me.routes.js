const express = require('express');
const db = require('../db/connection');
const { requireAuth } = require('../auth/middleware');
const { getVisibleProgramIds } = require('../services/permissions.service');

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
  });
});

module.exports = router;
