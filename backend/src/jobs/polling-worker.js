const env = require('../config/env');
const jira = require('../services/jira.service');
const { pollAllActiveVersions } = require('../services/ingestion.service');

let timer = null;

// El webhook de Jira cubre la detección en <1 min; este polling es la red
// de respaldo (y el único mecanismo para versiones en modo "polling_only").
// Si Jira no está configurado todavía, se apaga solo -- "Sincronizar ahora"
// en la pantalla de Versiones sigue disponible para pruebas manuales.
function startPollingWorker() {
  if (!jira.isConfigured()) {
    console.log('ℹ️ Jira no está configurado -- el polling automático queda apagado hasta que llenes JIRA_BASE_URL/JIRA_SERVICE_ACCOUNT_EMAIL/JIRA_API_TOKEN.');
    return;
  }
  const intervalMs = env.pollingIntervalMinutes * 60 * 1000;
  timer = setInterval(() => {
    pollAllActiveVersions()
      .then((summary) => {
        const withErrors = summary.filter((s) => !s.ok);
        if (withErrors.length) console.error('Polling de Jira terminó con errores:', withErrors);
      })
      .catch((err) => console.error('Polling de Jira falló:', err.message));
  }, intervalMs);
  console.log(`✓ Polling de Jira activo cada ${env.pollingIntervalMinutes} minutos.`);
}

function stopPollingWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { startPollingWorker, stopPollingWorker };
