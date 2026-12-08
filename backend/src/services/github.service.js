const fetch = require('node-fetch');
const env = require('../config/env');

function isConfigured() {
  return !!env.githubPat;
}

// Verifica si una rama ya existe en el repo del programa -- si el PAT no
// está configurado todavía, regresa null (desconocido) en vez de bloquear
// el registro de la versión; el resto de la app sigue funcionando.
async function branchExists(repo, branch) {
  if (!isConfigured()) return null;
  const res = await fetch(`https://api.github.com/repos/${repo}/branches/${encodeURIComponent(branch)}`, {
    headers: {
      Authorization: `Bearer ${env.githubPat}`,
      'User-Agent': 'qa-ticket-analyzer',
      Accept: 'application/vnd.github+json',
    },
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al verificar la rama "${branch}" en ${repo}.`);
  return true;
}

module.exports = { isConfigured, branchExists };
