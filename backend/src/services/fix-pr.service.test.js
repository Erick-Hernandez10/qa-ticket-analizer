process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');

const { isPathBlocked, getBlockedPaths, createDraftPrForTicket } = require('./fix-pr.service');

test('isPathBlocked detecta coincidencia exacta y por prefijo de carpeta', () => {
  const blocked = ['vendor', 'legal/contracts'];
  assert.equal(isPathBlocked('vendor', blocked), true);
  assert.equal(isPathBlocked('vendor/lib.js', blocked), true);
  assert.equal(isPathBlocked('legal/contracts/a.pdf', blocked), true);
  assert.equal(isPathBlocked('src/app.js', blocked), false);
  assert.equal(isPathBlocked('vendored-thing.js', blocked), false);
});

test('getBlockedPaths regresa [] si el programa no tiene blocked_paths válido', () => {
  assert.deepEqual(getBlockedPaths({ blocked_paths: null }), []);
  assert.deepEqual(getBlockedPaths({ blocked_paths: 'no-es-json' }), []);
  assert.deepEqual(getBlockedPaths({ blocked_paths: '["a","b"]' }), ['a', 'b']);
});

test('createDraftPrForTicket rechaza el fix sin tocar GitHub si toca una carpeta bloqueada', async () => {
  const program = { github_repo: 'org/repo', blocked_paths: '["vendor"]' };
  const version = { branch: 'release/1.0.0' };
  const ticket = { jira_key: 'X-1' };
  await assert.rejects(
    () => createDraftPrForTicket(ticket, version, program, [{ path: 'vendor/lib.js', newContent: 'x' }]),
    /carpetas bloqueadas/,
  );
});

test('createDraftPrForTicket rechaza si no hay cambios propuestos', async () => {
  const program = { github_repo: 'org/repo', blocked_paths: '[]' };
  await assert.rejects(
    () => createDraftPrForTicket({ jira_key: 'X-1' }, { branch: 'main' }, program, []),
    /No hay cambios/,
  );
});
