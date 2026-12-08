const db = require('../db/connection');
const { verifySessionCookie, parseCookies, COOKIE_NAME } = require('./session');
const { canAccessProgram } = require('../services/permissions.service');

// Resuelve req.user en cada request a partir de la cookie -- nunca se
// confía en nada que mande el cliente aparte de esa cookie firmada.
function attachUser(req, res, next) {
  const cookies = parseCookies(req);
  const session = verifySessionCookie(cookies[COOKIE_NAME]);
  if (!session) return next();
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND status = \'active\'').get(session.userId);
  if (user) req.user = user;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'No autenticado. Inicia sesión en /auth/github.' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'No autenticado.' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Tu rol no tiene acceso a esta acción.' });
    next();
  };
}

// Filtra por programa EN EL BACKEND -- para endpoints con :programId (o
// equivalente) en la ruta. Un TL de STVCL nunca puede ver datos de AAF
// aunque llame la API directo, sin importar lo que muestre la interfaz.
function requireProgramAccess(paramName = 'programId') {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'No autenticado.' });
    const programId = parseInt(req.params[paramName], 10);
    if (!programId || !canAccessProgram(req.user, programId)) {
      return res.status(403).json({ error: 'No tienes acceso a ese programa.' });
    }
    next();
  };
}

module.exports = { attachUser, requireAuth, requireRole, requireProgramAccess };
