// Nunca expone el stack trace al cliente -- lo manda a consola para
// depuración y responde un mensaje genérico.
module.exports = function errorHandler(err, req, res, next) {
  console.error('Error no manejado:', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Ocurrió un error inesperado.' });
};
