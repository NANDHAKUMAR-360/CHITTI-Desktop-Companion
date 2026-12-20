const { AppError, isPlainObject, validateDeviceId } = require('../utils/validators');

function createHydrationController({ hydrationService, config }) {
  function resolveAuthorizedDeviceId(req) {
    const authorizedDeviceId = req.dashboardSession?.deviceId || config.defaultDeviceId;
    const rawQuery = req.query?.deviceId;
    const rawBody = isPlainObject(req.body) ? req.body.deviceId : undefined;

    if (rawQuery !== undefined && rawBody !== undefined && String(rawQuery).trim() !== String(rawBody).trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Query deviceId does not match request body deviceId');
    }

    const requestedRaw = rawBody !== undefined ? rawBody : rawQuery;
    const requestedDeviceId = validateDeviceId(requestedRaw, authorizedDeviceId);

    if (requestedDeviceId !== authorizedDeviceId) {
      throw new AppError(
        403,
        'DEVICE_ACCESS_FORBIDDEN',
        `Client is not authorized to access hydration data for device ${requestedDeviceId}`
      );
    }

    return authorizedDeviceId;
  }

  async function getHydration(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const refresh = req.query.refresh === '1';
      const data = await hydrationService.getHydration(deviceId, { refresh });
      res.json({
        ok: true,
        deviceId,
        ...data
      });
    } catch (err) {
      next(err);
    }
  }

  async function getStatus(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const refresh = req.query.refresh === '1';
      const status = await hydrationService.getDailyStatus(deviceId, { refresh });
      res.json({
        ok: true,
        status
      });
    } catch (err) {
      next(err);
    }
  }

  async function updateConfig(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const data = await hydrationService.updateConfig(deviceId, req.body);
      res.json({
        ok: true,
        deviceId,
        ...data
      });
    } catch (err) {
      next(err);
    }
  }

  async function recordIntake(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const idempotencyKey = req.get('idempotency-key') || undefined;
      const result = await hydrationService.recordIntake(deviceId, req.body, { idempotencyKey });
      res.status(result.deduplicated ? 200 : 201).json({
        ok: true,
        deviceId,
        ...result
      });
    } catch (err) {
      next(err);
    }
  }

  return {
    getHydration,
    getStatus,
    updateConfig,
    recordIntake
  };
}

module.exports = { createHydrationController };
