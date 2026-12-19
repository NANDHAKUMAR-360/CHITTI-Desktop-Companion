const {
  AppError,
  isPlainObject,
  validateDeviceId,
  validateDeviceStatusPayload,
  validateAckIds
} = require('../utils/validators');

function createDeviceController({ deviceService, commandService, scheduleService, config }) {
  async function heartbeat(req, res, next) {
    try {
      const statusPayload = validateDeviceStatusPayload(req.body, config.defaultDeviceId, {
        requireCoreFields: true
      });
      const device = await deviceService.recordHeartbeat(statusPayload);
      const pending = await commandService.getPendingCommands(device.deviceId, { markDelivered: false });

      res.json({
        ok: true,
        device,
        pendingCount: pending.length,
        pollingIntervalMs: config.pollingIntervalMs,
        serverTime: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  }

  async function sync(req, res, next) {
    try {
      if (!isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }

      const rawAckIds = req.body.acknowledgedIds !== undefined
        ? req.body.acknowledgedIds
        : req.body.ackIds;
      const ackIds = validateAckIds(rawAckIds);

      let deviceId = validateDeviceId(req.body.deviceId, config.defaultDeviceId);
      let device = null;

      if (req.body.status !== undefined) {
        const nested = { deviceId, ...req.body.status };
        const validatedStatus = validateDeviceStatusPayload(nested, config.defaultDeviceId, {
          requireCoreFields: true
        });
        deviceId = validatedStatus.deviceId;
        device = await deviceService.recordHeartbeat(validatedStatus);
      } else {
        const statusCandidate = Object.fromEntries(
          Object.entries(req.body).filter(([k]) => k !== 'acknowledgedIds' && k !== 'ackIds')
        );
        const hasStatusFields = Object.keys(statusCandidate).some((k) => k !== 'deviceId');
        if (hasStatusFields || ackIds.length === 0) {
          const validatedStatus = validateDeviceStatusPayload(statusCandidate, config.defaultDeviceId, {
            requireCoreFields: true
          });
          deviceId = validatedStatus.deviceId;
          device = await deviceService.recordHeartbeat(validatedStatus);
        } else {
          device = await deviceService.getDeviceStatus(deviceId);
        }
      }

      const ackResult = await commandService.acknowledgeCommands(deviceId, ackIds);
      const commands = await commandService.getPendingCommands(deviceId, {
        markDelivered: true,
        deviceFormat: true
      });
      // Firmware v4.4.0 does not consume scheduleReserved; skip 3-table schedule reads on hot sync unless explicitly requested
      const schedule = req.query.includeSchedule === '1'
        ? await scheduleService.getScheduleSnapshot(deviceId)
        : { enabled: true, syncVersion: 0 };

      res.json({
        ok: true,
        deviceId,
        device,
        ackResult,
        commands,
        scheduleReserved: {
          enabled: schedule.enabled,
          syncVersion: schedule.syncVersion
        },
        pollingIntervalMs: config.pollingIntervalMs,
        serverTime: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  }

  async function getStatus(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const device = await deviceService.getDeviceStatus(deviceId);
      const pending = await commandService.getPendingCommands(deviceId, { markDelivered: false });

      res.json({
        ok: true,
        device,
        pendingCount: pending.length
      });
    } catch (err) {
      next(err);
    }
  }

  async function acknowledge(req, res, next) {
    try {
      if (!isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      const deviceId = validateDeviceId(req.body.deviceId, config.defaultDeviceId);
      const rawIds = req.body.acknowledgedIds !== undefined
        ? req.body.acknowledgedIds
        : (req.body.id ? [req.body.id] : req.body.commandIds);

      if (rawIds === undefined) {
        throw new AppError(400, 'VALIDATION_ERROR', 'acknowledgedIds (or commandIds/id) is required');
      }

      const ackIds = validateAckIds(rawIds);
      const ackResult = await commandService.acknowledgeCommands(deviceId, ackIds);

      res.json({
        ok: true,
        deviceId,
        ackResult
      });
    } catch (err) {
      next(err);
    }
  }

  return {
    heartbeat,
    sync,
    getStatus,
    acknowledge
  };
}

module.exports = { createDeviceController };
