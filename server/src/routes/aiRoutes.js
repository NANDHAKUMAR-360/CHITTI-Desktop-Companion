const express = require('express');
const { AppError } = require('../utils/validators');

function createRateLimiter({ maxRequests = 20, windowMs = 60000 }) {
  const hits = new Map();

  return function aiRateLimiter(req, _res, next) {
    const key = req.ip || 'local';
    const now = Date.now();
    const windowStart = now - windowMs;

    const recent = (hits.get(key) || []).filter((ts) => ts > windowStart);
    if (recent.length >= maxRequests) {
      return next(new AppError(429, 'RATE_LIMITED', 'Too many AI chat requests. Please wait a moment.'));
    }
    recent.push(now);
    hits.set(key, recent);

    if (hits.size > 500) {
      for (const [k, list] of hits.entries()) {
        if (list.every((ts) => ts <= windowStart)) hits.delete(k);
      }
    }
    return next();
  };
}

function createAiRouter({ aiController, requireDashboardAuth, config }) {
  const router = express.Router();

  if (requireDashboardAuth) {
    router.use(requireDashboardAuth);
  }

  const rateLimiter = createRateLimiter({
    maxRequests: config.geminiRateLimitMax,
    windowMs: config.geminiRateLimitWindowMs
  });

  const audioJsonParser = express.json({ limit: '1600kb' });

  router.get('/status', aiController.getStatus);
  router.get('/context', aiController.getContext);
  router.post('/chat', rateLimiter, aiController.chat);
  router.post('/reminders/confirm', aiController.confirmReminder);
  router.post('/reminders/cancel', aiController.cancelReminder);
  router.post('/transcribe', rateLimiter, audioJsonParser, aiController.transcribe);
  router.delete('/session/:sessionId', aiController.resetSession);
  router.get('/proactive', aiController.getProactiveState);
  router.put('/proactive/settings', aiController.updateProactiveSettings);
  router.post('/proactive/check', aiController.checkProactive);

  return router;
}

module.exports = { createAiRouter };
