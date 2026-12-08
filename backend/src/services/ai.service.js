const fetch = require('node-fetch');
const { z } = require('zod');
const env = require('../config/env');
const db = require('../db/connection');

const DEFAULT_MODEL = 'claude-haiku-5-5';
const DEFAULT_FIX_MODEL = 'claude-sonnet-5-5';
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

// Precios aproximados por millón de tokens (USD) -- verifica contra
// console.anthropic.com/pricing si el presupuesto te importa con precisión.
const PRICING_PER_MILLION = {
  'claude-haiku-5-5': { input: 0.10, output: 0.50 },
  'claude-sonnet-5-5': { input: 2.00, output: 10.00 },
  'claude-opus-5-5': { input: 4.00, output: 20.00 },
};

function isConfigured() {
  return !!env.aiApiKey;
}

function estimateCostUsd(modelId, inputTokens, outputTokens) {
  const pricing = PRICING_PER_MILLION[modelId] || PRICING_PER_MILLION[DEFAULT_MODEL];
  return (inputTokens / 1e6) * pricing.input + (outputTokens / 1e6) * pricing.output;
}

function getMonthSpendUsd() {
  const row = db.prepare(`
    SELECT COALESCE(SUM(cost_usd), 0) AS spend FROM analyses
    WHERE created_at >= date('now', 'start of month')
  `).get();
  return row.spend;
}

function buildClassificationPrompt(ticket) {
  return [
    'Eres un asistente que clasifica tickets de QA/QC de una plataforma de video (streaming/TV).',
    'Clasifica el siguiente ticket en una de estas categorías:',
    '- "code": requiere un cambio de código para resolverse.',
    '- "config": se resuelve con un cambio de configuración/contenido, no código.',
    '- "info": falta información del reportante para poder diagnosticar.',
    '- "other": no aplica ninguna de las anteriores (duplicado, no reproducible, etc).',
    '',
    `Ticket ${ticket.jira_key} (${ticket.issue_type}):`,
    `Resumen: ${ticket.summary || '(sin resumen)'}`,
    `Descripción: ${ticket.description || '(sin descripción)'}`,
    `Estado en Jira: ${ticket.jira_status || 'desconocido'} / Prioridad: ${ticket.jira_priority || 'desconocida'}`,
    '',
    'Responde ÚNICAMENTE con un JSON (sin markdown, sin texto alrededor) con esta forma exacta:',
    '{"category": "code"|"config"|"info"|"other", "confidence": <entero 0-100>, "analysisText": "<explicación breve en español>", "proposedDocumentation": "<nota para comentar en el ticket de Jira, o null si no aplica>"}',
  ].join('\n');
}

const classificationSchema = z.object({
  category: z.enum(['code', 'config', 'info', 'other']),
  confidence: z.number().int().min(0).max(100),
  analysisText: z.string(),
  proposedDocumentation: z.string().nullable().optional(),
});

function parseClassificationResult(rawText) {
  const cleaned = rawText.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`La IA no devolvió JSON válido: ${err.message}`);
  }
  const result = classificationSchema.safeParse(parsed);
  if (!result.success) throw new Error(`JSON de la IA no cumple el esquema esperado: ${result.error.issues[0].message}`);
  return result.data;
}

// Confianza baja -- el documento pide que quede "Requiere revisión" en vez
// de confiar ciegamente en la categoría sugerida por el modelo.
function applyConfidenceThreshold(result, threshold) {
  if (result.confidence < threshold) {
    return {
      ...result,
      category: 'needs_review',
      analysisText: `[Confianza ${result.confidence}% por debajo del umbral (${threshold}%) -- categoría sugerida originalmente: "${result.category}".] ${result.analysisText}`,
    };
  }
  return result;
}

// Llamada HTTP directa a la API de Messages (mismo patrón que
// jira.service.js/github.service.js -- sin depender del SDK oficial para
// no agregar una dependencia nueva de npm).
async function callAnthropic(model, prompt, { maxTokens = 1024 } = {}) {
  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'x-api-key': env.aiApiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic respondió ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.json();
}

function checkBudget() {
  if (env.aiMonthlyBudgetUsd == null) return;
  const spend = getMonthSpendUsd();
  if (spend >= env.aiMonthlyBudgetUsd) {
    throw new Error(`Presupuesto mensual de IA alcanzado ($${spend.toFixed(2)} de $${env.aiMonthlyBudgetUsd}). Sube AI_MONTHLY_BUDGET_USD en .env si quieres seguir este mes.`);
  }
}

function buildFixPrompt(ticket, files) {
  const filesBlock = files.map((f) => `--- ${f.path} ---\n${f.content}`).join('\n\n');
  return [
    'Eres un asistente que propone fixes de código para tickets de QA/QC de una plataforma de video (streaming/TV).',
    `Ticket ${ticket.jira_key}: ${ticket.summary}`,
    `Descripción: ${ticket.description || '(sin descripción)'}`,
    '',
    'Archivos actuales relevantes (contenido completo):',
    filesBlock,
    '',
    'Si puedes proponer un fix, responde ÚNICAMENTE con un JSON (sin markdown, sin texto alrededor) con esta forma exacta:',
    '{"summary": "<resumen breve del cambio>", "changes": [{"path": "<una de las rutas de arriba, EXACTA>", "newContent": "<contenido completo del archivo ya corregido>"}]}',
    'Solo incluye en "changes" los archivos de la lista de arriba que de verdad necesitan modificarse -- nunca inventes una ruta que no esté en la lista.',
    'Si NO puedes proponer un fix con la información disponible, responde {"summary": "<explica qué falta>", "changes": []}.',
  ].join('\n');
}

const fixSchema = z.object({
  summary: z.string(),
  changes: z.array(z.object({ path: z.string(), newContent: z.string() })),
});

function parseFixResult(rawText, allowedPaths) {
  const cleaned = rawText.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`La IA no devolvió JSON válido: ${err.message}`);
  }
  const result = fixSchema.safeParse(parsed);
  if (!result.success) throw new Error(`JSON de la IA no cumple el esquema esperado: ${result.error.issues[0].message}`);

  // Nunca confiar en una ruta que la IA inventó -- solo las que se le
  // dieron como contexto, complementa (no sustituye) el chequeo de
  // carpetas bloqueadas que hace fix-pr.service.
  const invalid = result.data.changes.filter((c) => !allowedPaths.includes(c.path));
  if (invalid.length) throw new Error(`La IA propuso cambios a rutas no permitidas: ${invalid.map((c) => c.path).join(', ')}`);
  return result.data;
}

async function proposeFix(ticket, files, { actorId } = {}) {
  if (!isConfigured()) throw new Error('IA no está configurada (falta AI_API_KEY).');
  checkBudget();

  const model = env.aiModelFix || DEFAULT_FIX_MODEL;
  const prompt = buildFixPrompt(ticket, files);
  const response = await callAnthropic(model, prompt, { maxTokens: 4096 });

  const textBlock = (response.content || []).find((b) => b.type === 'text');
  if (!textBlock) throw new Error('La IA no devolvió texto en la respuesta.');

  const parsed = parseFixResult(textBlock.text, files.map((f) => f.path));
  const inputTokens = response.usage.input_tokens;
  const outputTokens = response.usage.output_tokens;
  const costUsd = estimateCostUsd(model, inputTokens, outputTokens);

  const info = db.prepare(`
    INSERT INTO analyses (ticket_id, category, confidence, analysis_text, proposed_fix, is_manual_override, model_used, tokens_used, input_tokens, output_tokens, cost_usd, created_by)
    VALUES (?, 'code', 100, ?, ?, 0, ?, ?, ?, ?, ?, ?)
  `).run(ticket.id, parsed.summary, JSON.stringify(parsed.changes), model, inputTokens + outputTokens, inputTokens, outputTokens, costUsd, actorId || null);

  return db.prepare('SELECT * FROM analyses WHERE id = ?').get(info.lastInsertRowid);
}

async function classifyTicket(ticket, { actorId } = {}) {
  if (!isConfigured()) throw new Error('IA no está configurada (falta AI_API_KEY).');
  checkBudget();

  const model = env.aiModelClassification || DEFAULT_MODEL;
  const prompt = buildClassificationPrompt(ticket);
  const response = await callAnthropic(model, prompt);

  const textBlock = (response.content || []).find((b) => b.type === 'text');
  if (!textBlock) throw new Error('La IA no devolvió texto en la respuesta.');

  const parsed = parseClassificationResult(textBlock.text);
  const final = applyConfidenceThreshold(parsed, env.confidenceThresholdDefault);
  const inputTokens = response.usage.input_tokens;
  const outputTokens = response.usage.output_tokens;
  const costUsd = estimateCostUsd(model, inputTokens, outputTokens);

  const info = db.prepare(`
    INSERT INTO analyses (ticket_id, category, confidence, analysis_text, proposed_documentation, is_manual_override, model_used, tokens_used, input_tokens, output_tokens, cost_usd, created_by)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
  `).run(ticket.id, final.category, final.confidence, final.analysisText, final.proposedDocumentation || null, model, inputTokens + outputTokens, inputTokens, outputTokens, costUsd, actorId || null);

  return db.prepare('SELECT * FROM analyses WHERE id = ?').get(info.lastInsertRowid);
}

module.exports = {
  isConfigured,
  getMonthSpendUsd,
  estimateCostUsd,
  buildClassificationPrompt,
  parseClassificationResult,
  applyConfidenceThreshold,
  classifyTicket,
  buildFixPrompt,
  parseFixResult,
  proposeFix,
  DEFAULT_MODEL,
  DEFAULT_FIX_MODEL,
  PRICING_PER_MILLION,
};
