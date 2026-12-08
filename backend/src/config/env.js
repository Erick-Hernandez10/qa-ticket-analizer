require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

// Variables mínimas para arrancar (sesión + base de datos). Sin esto el
// servidor no sirve de nada, así que se revienta temprano en vez de fallar
// a medias más adelante.
const REQUIRED = ['SESSION_SECRET'];

// Variables que solo apagan una integración puntual -- "cada botón
// funciona... si algo no se puede implementar todavía, no lo muestres" --
// así que solo se advierte, nunca se bloquea el arranque por esto.
const OPTIONAL = [
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_ORG', 'GITHUB_PAT',
  'JIRA_BASE_URL', 'JIRA_SERVICE_ACCOUNT_EMAIL', 'JIRA_API_TOKEN', 'JIRA_WEBHOOK_SHARED_SECRET',
  'AI_API_KEY', 'AI_MONTHLY_BUDGET_USD',
];

const missing = REQUIRED.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`✖ Faltan variables de entorno obligatorias: ${missing.join(', ')}. Revisa .env (ver .env.example).`);
  process.exit(1);
}

OPTIONAL.forEach((k) => {
  if (!process.env[k]) console.log(`ℹ️ ${k} no está configurado -- las funciones que dependen de eso quedarán apagadas hasta que lo definas.`);
});

module.exports = {
  port: parseInt(process.env.PORT, 10) || 3001,
  nodeEnv: process.env.NODE_ENV || 'development',
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:3001',
  sessionSecret: process.env.SESSION_SECRET,
  dbPath: process.env.DB_PATH || './data/app.sqlite',

  githubClientId: process.env.GITHUB_CLIENT_ID,
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET,
  githubCallbackUrl: process.env.GITHUB_CALLBACK_URL,
  githubOrg: process.env.GITHUB_ORG,
  githubPat: process.env.GITHUB_PAT,

  jiraBaseUrl: process.env.JIRA_BASE_URL,
  jiraServiceAccountEmail: process.env.JIRA_SERVICE_ACCOUNT_EMAIL,
  jiraApiToken: process.env.JIRA_API_TOKEN,
  jiraWebhookSharedSecret: process.env.JIRA_WEBHOOK_SHARED_SECRET,

  aiApiKey: process.env.AI_API_KEY,
  aiModelClassification: process.env.AI_MODEL_CLASSIFICATION,
  aiModelFix: process.env.AI_MODEL_FIX,
  aiMonthlyBudgetUsd: parseFloat(process.env.AI_MONTHLY_BUDGET_USD) || null,

  pollingIntervalMinutes: parseInt(process.env.POLLING_INTERVAL_MINUTES, 10) || 10,
  confidenceThresholdDefault: parseInt(process.env.CONFIDENCE_THRESHOLD_DEFAULT, 10) || 70,
};
