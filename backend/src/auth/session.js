// Cookie de sesión firmada con HMAC -- mismo patrón que c:\Dashboard\auth.js:
// no hay store de sesiones en servidor, el payload (solo el id de usuario)
// viaja firmado en la propia cookie.
const crypto = require('crypto');
const env = require('../config/env');

const COOKIE_NAME = 'qa_analyzer_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 días

function sign(value) {
  return crypto.createHmac('sha256', env.sessionSecret).update(value).digest('base64url');
}

function makeSessionCookie(userId) {
  const payload = JSON.stringify({ userId, iat: Date.now() });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function verifySessionCookie(value) {
  if (!value) return null;
  const [encoded, sig] = value.split('.');
  if (!encoded || !sig) return null;
  const expected = sign(encoded);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.userId || !payload.iat) return null;
    if (Date.now() - payload.iat > SESSION_MAX_AGE_MS) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function setCookie(res, name, value, opts) {
  const parts = [`${name}=${value}`, 'HttpOnly', 'Path=/', `SameSite=${opts.sameSite || 'Lax'}`];
  if (opts.maxAge != null) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.secure) parts.push('Secure');
  const existing = res.getHeader('Set-Cookie');
  const cookies = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
  cookies.push(parts.join('; '));
  res.setHeader('Set-Cookie', cookies);
}

function isHttps(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

module.exports = {
  COOKIE_NAME, SESSION_MAX_AGE_MS,
  makeSessionCookie, verifySessionCookie, parseCookies, setCookie, isHttps,
};
