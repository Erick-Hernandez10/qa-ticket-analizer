const crypto = require('crypto');
const fetch = require('node-fetch');
const env = require('../config/env');
const db = require('../db/connection');
const { makeSessionCookie, parseCookies, setCookie, isHttps, COOKIE_NAME, SESSION_MAX_AGE_MS } = require('./session');

const STATE_COOKIE = 'qa_analyzer_oauth_state';

function registerGithubOAuthRoutes(app) {
  app.get('/auth/github', (req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(res, STATE_COOKIE, state, { maxAge: 600, secure: isHttps(req) });
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(env.githubClientId || '')}` +
      `&redirect_uri=${encodeURIComponent(env.githubCallbackUrl || '')}&scope=read:org&state=${state}`;
    res.redirect(url);
  });

  app.get('/auth/callback', async (req, res) => {
    try {
      const { code, state } = req.query;
      const cookies = parseCookies(req);
      if (!code || !state || state !== cookies[STATE_COOKIE]) {
        return res.status(400).send('Estado inválido o vencido, intenta iniciar sesión de nuevo en /auth/github.');
      }

      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: env.githubClientId,
          client_secret: env.githubClientSecret,
          code,
          redirect_uri: env.githubCallbackUrl,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return res.status(401).send('No se pudo autenticar con GitHub: ' + (tokenData.error_description || tokenData.error || 'sin token de acceso'));
      }

      const userRes = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${tokenData.access_token}`, 'User-Agent': 'qa-ticket-analyzer' },
      });
      const ghUser = await userRes.json();
      const login = (ghUser.login || '').toLowerCase();
      if (!login) return res.status(401).send('GitHub no devolvió un usuario válido.');

      // Restringe a la organización configurada (si GITHUB_ORG está vacío,
      // de momento no se restringe -- se advierte al arrancar en env.js).
      if (env.githubOrg) {
        const membershipRes = await fetch(`https://api.github.com/orgs/${env.githubOrg}/members/${login}`, {
          headers: { Authorization: `Bearer ${tokenData.access_token}`, 'User-Agent': 'qa-ticket-analyzer' },
        });
        if (membershipRes.status !== 204) {
          return res.status(403).send(`Tu usuario de GitHub no pertenece a la organización "${env.githubOrg}".`);
        }
      }

      let user = db.prepare('SELECT * FROM users WHERE github_login = ?').get(login);

      if (!user) {
        const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
        if (userCount === 0) {
          // Primer usuario del sistema: se vuelve admin automáticamente,
          // para no depender de un insert manual a mano para arrancar.
          const insert = db.prepare(`
            INSERT INTO users (github_login, github_id, name, avatar_url, role, status, last_login_at)
            VALUES (?, ?, ?, ?, 'admin', 'active', datetime('now'))
          `);
          const info = insert.run(login, ghUser.id, ghUser.name || login, ghUser.avatar_url);
          user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
          console.log(`✓ Primer usuario del sistema: "${login}" dado de alta como admin automáticamente.`);
        } else {
          return res.status(403).send('Tu cuenta no tiene acceso todavía. Pide a un administrador que te dé de alta.');
        }
      }

      if (user.status !== 'active') {
        return res.status(403).send('Tu cuenta no tiene acceso todavía. Pide a un administrador que te dé de alta.');
      }

      db.prepare('UPDATE users SET last_login_at = datetime(\'now\') WHERE id = ?').run(user.id);

      setCookie(res, COOKIE_NAME, makeSessionCookie(user.id), {
        maxAge: Math.floor(SESSION_MAX_AGE_MS / 1000),
        secure: isHttps(req),
      });
      setCookie(res, STATE_COOKIE, '', { maxAge: 0, secure: isHttps(req) });
      res.redirect(env.appBaseUrl);
    } catch (err) {
      console.error('Error en el login con GitHub:', err);
      res.status(500).send('Error en el login con GitHub: ' + err.message);
    }
  });

  app.post('/auth/logout', (req, res) => {
    setCookie(res, COOKIE_NAME, '', { maxAge: 0, secure: isHttps(req) });
    res.json({ ok: true });
  });
}

module.exports = { registerGithubOAuthRoutes };
