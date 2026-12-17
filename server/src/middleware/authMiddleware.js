const crypto = require('crypto');
const { AppError } = require('../utils/validators');

function extractToken(req) {
  const authHeader = req.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.get('x-device-token');
  if (customHeader) {
    return customHeader.trim();
  }
  return '';
}

function safeTokenEquals(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createDeviceAuthMiddleware(config, logger) {
  return function requireDeviceAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
      logger.warn('Device auth failed: missing token', {
        path: req.originalUrl,
        ip: req.ip
      });
      return next(new AppError(401, 'UNAUTHORIZED', 'Device authentication token required'));
    }

    if (!safeTokenEquals(token, config.deviceToken)) {
      logger.warn('Device auth failed: invalid token', {
        path: req.originalUrl,
        ip: req.ip
      });
      return next(new AppError(403, 'FORBIDDEN', 'Invalid device authentication token'));
    }

    return next();
  };
}

module.exports = { createDeviceAuthMiddleware };
