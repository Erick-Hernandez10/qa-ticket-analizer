const env = require('./config/env');
const app = require('./app');
const { startPollingWorker } = require('./jobs/polling-worker');

app.listen(env.port, () => {
  console.log(`✓ qa-ticket-analyzer backend escuchando en http://localhost:${env.port}`);
  console.log(`  APP_BASE_URL configurado: ${env.appBaseUrl}`);
  startPollingWorker();
});
