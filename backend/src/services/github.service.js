const fetch = require('node-fetch');
const env = require('../config/env');

function isConfigured() {
  return !!env.githubPat;
}

function ghHeaders() {
  return {
    Authorization: `Bearer ${env.githubPat}`,
    'User-Agent': 'qa-ticket-analyzer',
    Accept: 'application/vnd.github+json',
  };
}

function encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

// Verifica si una rama ya existe en el repo del programa -- si el PAT no
// está configurado todavía, regresa null (desconocido) en vez de bloquear
// el registro de la versión; el resto de la app sigue funcionando.
async function branchExists(repo, branch) {
  if (!isConfigured()) return null;
  const res = await fetch(`https://api.github.com/repos/${repo}/branches/${encodeURIComponent(branch)}`, { headers: ghHeaders() });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al verificar la rama "${branch}" en ${repo}.`);
  return true;
}

// Todo lo de abajo usa la API de contenidos/git de GitHub en vez de clonar
// el repo localmente -- no necesita espacio en disco ni git instalado.
async function getFileContent(repo, path, ref) {
  if (!isConfigured()) throw new Error('GitHub no está configurado (falta GITHUB_PAT).');
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, { headers: ghHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al leer "${path}".`);
  const data = await res.json();
  return { sha: data.sha, content: Buffer.from(data.content, 'base64').toString('utf8') };
}

async function getRefSha(repo, branch) {
  const res = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, { headers: ghHeaders() });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al leer la rama "${branch}".`);
  const data = await res.json();
  return data.object.sha;
}

async function createBranch(repo, newBranch, fromBranch) {
  const sha = await getRefSha(repo, fromBranch);
  const res = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {
    method: 'POST',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha }),
  });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al crear la rama "${newBranch}": ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.json();
}

async function updateFileContent(repo, path, newContent, message, branch, previousSha) {
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${encodePath(path)}`, {
    method: 'PUT',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(newContent, 'utf8').toString('base64'), branch, sha: previousSha || undefined }),
  });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al escribir "${path}": ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.json();
}

async function createDraftPullRequest(repo, { title, head, base, body }) {
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
    method: 'POST',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, head, base, body, draft: true }),
  });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al abrir el Pull Request: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.json();
}

// Estado combinado de CI -- se consulta por un botón "Actualizar CI" en vez
// de un worker en segundo plano (más simple, suficiente para el MVP).
async function getCombinedStatus(repo, ref) {
  const res = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}/status`, { headers: ghHeaders() });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al leer el estado de CI.`);
  const data = await res.json();
  if (data.state === 'success') return 'passed';
  if (data.state === 'failure' || data.state === 'error') return 'failed';
  return 'running';
}

async function closePullRequest(repo, prNumber) {
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}`, {
    method: 'PATCH',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: 'closed' }),
  });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al cerrar el Pull Request.`);
  return res.json();
}

module.exports = {
  isConfigured, branchExists, getFileContent, createBranch, updateFileContent,
  createDraftPullRequest, getCombinedStatus, closePullRequest,
};
