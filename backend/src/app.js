const path = require('path');
const fs = require('fs');
const express = require('express');
const env = require('./config/env');
const { attachUser } = require('./auth/middleware');
const { registerGithubOAuthRoutes } = require('./auth/github-oauth');
const meRoutes = require('./routes/me.routes');
const programsRoutes = require('./routes/programs.routes');
const usersRoutes = require('./routes/users.routes');
const versionsRoutes = require('./routes/versions.routes');
const ticketsRoutes = require('./routes/tickets.routes');
const pullRequestsRoutes = require('./routes/pull-requests.routes');
const settingsRoutes = require('./routes/settings.routes');
const webhooksRoutes = require('./routes/webhooks.routes');
const errorHandler = require('./middlewares/error-handler');

const app = express();

app.use(express.json());
app.use(attachUser);

registerGithubOAuthRoutes(app);
app.use('/webhooks', webhooksRoutes);
app.use('/api', meRoutes);
app.use('/api', programsRoutes);
app.use('/api', usersRoutes);
app.use('/api', versionsRoutes);
app.use('/api', ticketsRoutes);
app.use('/api', pullRequestsRoutes);
app.use('/api', settingsRoutes);

// En producción (build hecho), Express sirve el frontend compilado desde el
// mismo proceso/puerto -- así solo hay un túnel de ngrok que exponer.
const frontendDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/auth')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

app.use(errorHandler);

module.exports = app;
