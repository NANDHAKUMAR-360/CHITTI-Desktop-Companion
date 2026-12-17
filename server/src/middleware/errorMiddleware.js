const { AppError } = require('../utils/validators');

function notFoundHandler(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

function createErrorHandler(logger) {
  return function errorHandler(err, req, res, _next) {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      logger.warn('Malformed JSON payload', { path: req.originalUrl });
      return res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body'
        }
      });
    }

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error(err.message, { code: err.code, path: req.originalUrl });
      }
      return res.status(err.statusCode).json({
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {})
        }
      });
    }

    logger.error('Unhandled server error', {
      method: req.method,
      path: req.originalUrl,
      code: err && err.code ? err.code : undefined,
      error: err && err.message ? err.message : String(err)
    });

    return res.status(500).json({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error'
      }
    });
  };
}

module.exports = { notFoundHandler, createErrorHandler };
