'use strict';
/**
 * Admin auth: one password (ADMIN_PASSWORD). A successful login sets a signed,
 * httpOnly, SameSite=Strict cookie. The signature key includes the password,
 * so changing ADMIN_PASSWORD logs every device out.
 */
const crypto = require('crypto');
const config = require('../config');

const COOKIE = 'zz_admin';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const key = () => crypto.createHash('sha256').update(`${config.sessionSecret}|${config.adminPassword}`).digest();
const sign = (payload) => crypto.createHmac('sha256', key()).update(payload).digest('base64url');

function checkPassword(input) {
  if (typeof input !== 'string' || !input) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(config.adminPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

function issue(res) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE_MS })).toString('base64url');
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.isProd,
    maxAge: MAX_AGE_MS,
    path: '/',
  });
}

function clear(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function isAuthed(req) {
  const raw = req.cookies?.[COOKIE];
  if (typeof raw !== 'string' || !raw.includes('.')) return false;
  const [payload, sig] = raw.split('.');
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now();
  } catch {
    return false;
  }
}

/**
 * Protects /api/admin/*. Writes must also carry the X-Requested-With header,
 * which browsers will not send cross-site without a CORS preflight (CSRF guard).
 */
function requireAdmin(req, res, next) {
  if (!isAuthed(req)) return res.status(401).json({ error: 'unauthorized' });
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'zizu') {
    return res.status(403).json({ error: 'csrf' });
  }
  next();
}

module.exports = { checkPassword, issue, clear, isAuthed, requireAdmin };
