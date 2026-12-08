process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/connection');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0001_init.sql'), 'utf8'));
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0002_analyses_cost_tracking.sql'), 'utf8'));

const { parseClassificationResult, applyConfidenceThreshold, estimateCostUsd, getMonthSpendUsd, parseFixResult, DEFAULT_MODEL } = require('./ai.service');

test('parseClassificationResult acepta JSON válido', () => {
  const raw = '{"category":"code","confidence":85,"analysisText":"explicación","proposedDocumentation":null}';
  const result = parseClassificationResult(raw);
  assert.equal(result.category, 'code');
  assert.equal(result.confidence, 85);
});

test('parseClassificationResult quita fences de markdown si la IA los agrega', () => {
  const raw = '```json\n{"category":"config","confidence":90,"analysisText":"x"}\n```';
  const result = parseClassificationResult(raw);
  assert.equal(result.category, 'config');
});

test('parseClassificationResult rechaza JSON malformado', () => {
  assert.throws(() => parseClassificationResult('no es json'), /no devolvió JSON válido/);
});

test('parseClassificationResult rechaza una categoría fuera del esquema', () => {
  const raw = '{"category":"bug","confidence":90,"analysisText":"x"}';
  assert.throws(() => parseClassificationResult(raw), /esquema esperado/);
});

test('applyConfidenceThreshold respeta la categoría cuando la confianza es suficiente', () => {
  const result = applyConfidenceThreshold({ category: 'code', confidence: 80, analysisText: 'x' }, 70);
  assert.equal(result.category, 'code');
});

test('applyConfidenceThreshold fuerza needs_review cuando la confianza es baja', () => {
  const result = applyConfidenceThreshold({ category: 'code', confidence: 40, analysisText: 'x' }, 70);
  assert.equal(result.category, 'needs_review');
  assert.match(result.analysisText, /40%/);
});

test('estimateCostUsd calcula el costo aproximado con el pricing de Haiku', () => {
  const cost = estimateCostUsd(DEFAULT_MODEL, 1_000_000, 1_000_000);
  assert.equal(cost, 0.10 + 0.50);
});

test('getMonthSpendUsd suma el costo de los analyses del mes actual', () => {
  const programId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES ('SPEND','org/spend','SPEND')`).run().lastInsertRowid;
  const versionId = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '1.0.0', 'release/1.0.0', '1.0.0', 'project=SPEND', 'polling_only', 'on_demand')
  `).run(programId).lastInsertRowid;
  const ticketId = db.prepare(`
    INSERT INTO tickets (jira_key, program_id, version_id, issue_type, summary)
    VALUES ('SPEND-1', ?, ?, 'QA', 'x')
  `).run(programId, versionId).lastInsertRowid;

  db.prepare(`
    INSERT INTO analyses (ticket_id, category, confidence, analysis_text, is_manual_override, model_used, tokens_used, input_tokens, output_tokens, cost_usd)
    VALUES (?, 'code', 90, 'x', 0, 'claude-haiku-5-5', 100, 80, 20, 0.0123)
  `).run(ticketId);
  db.prepare(`
    INSERT INTO analyses (ticket_id, category, confidence, analysis_text, is_manual_override, model_used, tokens_used, input_tokens, output_tokens, cost_usd)
    VALUES (?, 'config', 95, 'y', 0, 'claude-haiku-5-5', 200, 150, 50, 0.0321)
  `).run(ticketId);

  const spend = getMonthSpendUsd();
  assert.ok(Math.abs(spend - 0.0444) < 1e-6);
});

test('parseFixResult acepta cambios solo sobre las rutas permitidas', () => {
  const raw = '{"summary":"fix","changes":[{"path":"src/a.js","newContent":"x"}]}';
  const result = parseFixResult(raw, ['src/a.js', 'src/b.js']);
  assert.equal(result.changes[0].path, 'src/a.js');
});

test('parseFixResult rechaza si la IA inventa una ruta fuera de lo permitido', () => {
  const raw = '{"summary":"fix","changes":[{"path":"src/other.js","newContent":"x"}]}';
  assert.throws(() => parseFixResult(raw, ['src/a.js']), /rutas no permitidas/);
});
