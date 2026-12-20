const { AppError, isPlainObject, validateDeviceId } = require('../utils/validators');

function createReminderController({ reminderQueueService, config }) {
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
        `Client is not authorized to access reminders for device ${requestedDeviceId}`
      );
    }

    return authorizedDeviceId;
  }

  function requireReminderId(req) {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid reminder ID is required');
    }
    return id;
  }

  async function getQueue(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const refresh = req.query.refresh === '1';
      const overview = await reminderQueueService.getQueueOverview(deviceId, { refresh });
      res.json({
        ok: true,
        ...overview
      });
    } catch (err) {
      next(err);
    }
  }

  async function getActive(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const refresh = req.query.refresh === '1';
      const state = await reminderQueueService.getActiveState(deviceId, { refresh });
      res.json({
        ok: true,
        deviceId,
        ...state
      });
    } catch (err) {
      next(err);
    }
  }

  async function dismissSingle(req, res, next) {
    try {
      if (req.body !== undefined && !isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      const deviceId = resolveAuthorizedDeviceId(req);
      const reminderId = requireReminderId(req);
      const body = req.body || {};

      const { reminder, deduplicated } = await reminderQueueService.dismissReminder(deviceId, reminderId, {
        dismissSource: body.dismissSource !== undefined ? body.dismissSource : 'DASHBOARD',
        dismissedAt: body.dismissedAt,
        slotKey: body.slotKey
      });

      res.json({
        ok: true,
        deviceId,
        deduplicated,
        reminder
      });
    } catch (err) {
      next(err);
    }
  }

  async function dismissBatch(req, res, next) {
    try {
      if (!isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      const deviceId = resolveAuthorizedDeviceId(req);
      const items = req.body.dismissals !== undefined ? req.body.dismissals : req.body.reminderIds;
      if (items === undefined) {
        throw new AppError(400, 'VALIDATION_ERROR', 'dismissals or reminderIds array is required');
      }

      const result = await reminderQueueService.dismissBatch(deviceId, items, {
        defaultSource: req.body.dismissSource || 'DASHBOARD'
      });

      res.json({
        ok: true,
        deviceId,
        result
      });
    } catch (err) {
      next(err);
    }
  }

  async function snooze(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const reminderId = requireReminderId(req);
      const reminder = await reminderQueueService.snoozeReminder(deviceId, reminderId, req.body);
      res.json({
        ok: true,
        deviceId,
        reminder
      });
    } catch (err) {
      next(err);
    }
  }

  async function expire(req, res, next) {
    try {
      const deviceId = resolveAuthorizedDeviceId(req);
      const reminderId = requireReminderId(req);
      const reminder = await reminderQueueService.expireReminder(deviceId, reminderId);
      res.json({
        ok: true,
        deviceId,
        reminder
      });
    } catch (err) {
      next(err);
    }
  }

  return {
    getQueue,
    getActive,
    dismissSingle,
    dismissBatch,
    snooze,
    expire
  };
}

module.exports = { createReminderController };
