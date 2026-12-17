const crypto = require('crypto');
const { AppError } = require('../utils/validators');

const SESSION_COOKIE_NAME = 'chitti_dash_session';

function safeStringEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function signPayload(payloadObj, secret) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function issueSessionToken(config) {
  const now = Date.now();
  const expiresAtMs = now + config.dashboardSessionTtlMs;
  const token = signPayload({
    sub: 'dashboard',
    iat: now,
    exp: expiresAtMs
  }, config.dashboardSessionSecret);

  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
    maxAgeSec: Math.floor(config.dashboardSessionTtlMs / 1000)
  };
}

function verifySessionToken(token, config) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', config.dashboardSessionSecret)
    .update(payloadB64)
    .digest('base64url');

  if (!safeStringEquals(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (parsed.sub !== 'dashboard' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractCandidateTokens(req) {
  const candidates = [];
  const authHeader = req.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) candidates.push(bearer);
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    candidates.push(cookies[SESSION_COOKIE_NAME]);
  }
  return candidates;
}

function extractSessionToken(req) {
  const candidates = extractCandidateTokens(req);
  return candidates[0] || '';
}

function resolveValidClaims(req, config) {
  for (const token of extractCandidateTokens(req)) {
    const claims = verifySessionToken(token, config);
    if (claims) return claims;
  }
  return null;
}

function createDashboardAuthMiddleware(config, logger) {
  return function requireDashboardAuth(req, _res, next) {
    if (!config.dashboardAuthEnabled) {
      return next();
    }

    const claims = resolveValidClaims(req, config);
    if (!claims) {
      logger.warn('Dashboard auth failed', { path: req.originalUrl, ip: req.ip });
      return next(new AppError(401, 'DASHBOARD_UNAUTHORIZED', 'Dashboard session authentication required'));
    }

    req.dashboardSession = claims;
    return next();
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  safeStringEquals,
  issueSessionToken,
  verifySessionToken,
  extractSessionToken,
  resolveValidClaims,
  createDashboardAuthMiddleware
};
