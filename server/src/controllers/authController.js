const { AppError, isPlainObject } = require('../utils/validators');
const {
  SESSION_COOKIE_NAME,
  safeStringEquals,
  issueSessionToken,
  resolveValidClaims
} = require('../middleware/dashboardAuthMiddleware');

function createAuthController({ config, logger }) {
  function getSession(req, res) {
    if (!config.dashboardAuthEnabled) {
      return res.json({
        ok: true,
        authRequired: false,
        authenticated: true,
        expiresAt: null
      });
    }

    const claims = resolveValidClaims(req, config);
    return res.json({
      ok: true,
      authRequired: true,
      authenticated: Boolean(claims),
      expiresAt: claims ? new Date(claims.exp).toISOString() : null
    });
  }

  function login(req, res, next) {
    try {
      if (!config.dashboardAuthEnabled) {
        return res.json({
          ok: true,
          authRequired: false,
          authenticated: true,
          token: null,
          expiresAt: null
        });
      }

      if (!isPlainObject(req.body) || typeof req.body.passcode !== 'string' || !req.body.passcode.trim()) {
        throw new AppError(400, 'VALIDATION_ERROR', 'passcode is required');
      }

      if (!safeStringEquals(req.body.passcode.trim(), config.dashboardPasscode)) {
        logger.warn('Dashboard login failed: invalid passcode', { ip: req.ip });
        throw new AppError(401, 'INVALID_PASSCODE', 'Invalid dashboard passcode');
      }

      const session = issueSessionToken(config);
      const isHttps = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
      const origin = req.get('origin') || '';
      const isCrossOriginHttps = isHttps && Boolean(origin) && !origin.includes(req.get('host') || '');
      res.cookie(SESSION_COOKIE_NAME, session.token, {
        httpOnly: true,
        sameSite: isCrossOriginHttps ? 'none' : 'lax',
        secure: isHttps,
        maxAge: config.dashboardSessionTtlMs,
        path: '/'
      });

      logger.info('Dashboard session issued', { expiresAt: session.expiresAt });

      return res.json({
        ok: true,
        authRequired: true,
        authenticated: true,
        token: session.token,
        expiresAt: session.expiresAt
      });
    } catch (err) {
      return next(err);
    }
  }

  function logout(req, res) {
    const isHttps = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
    const origin = req.get('origin') || '';
    const isCrossOriginHttps = isHttps && Boolean(origin) && !origin.includes(req.get('host') || '');
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      ...(isCrossOriginHttps ? { sameSite: 'none', secure: true } : {})
    });
    res.json({ ok: true });
  }

  return {
    getSession,
    login,
    logout
  };
}

module.exports = { createAuthController };
