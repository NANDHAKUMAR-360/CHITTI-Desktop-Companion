const {
  AppError,
  isPlainObject,
  validateDeviceId,
  validateCreateCommandRequest,
  validateAckIds
} = require('../utils/validators');

function createCommandController({ commandService, config }) {
  async function createGeneric(req, res, next) {
    try {
      const parsed = validateCreateCommandRequest(req.body, config.defaultDeviceId);
      const command = await commandService.createCommand(parsed);
      res.status(201).json({ ok: true, command });
    } catch (err) {
      next(err);
    }
  }

  function createTypedHandler(forcedType) {
    return async function handleTypedCommand(req, res, next) {
      try {
        const parsed = validateCreateCommandRequest(req.body, config.defaultDeviceId, forcedType);
        const command = await commandService.createCommand(parsed);
        res.status(201).json({ ok: true, command });
      } catch (err) {
        next(err);
      }
    };
  }

  async function getPending(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const commands = await commandService.getPendingCommands(deviceId, { markDelivered: false });
      res.json({
        ok: true,
        deviceId,
        count: commands.length,
        commands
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
    createGeneric,
    createEmotion: createTypedHandler('EMOTION'),
    createDisplay: createTypedHandler('CUSTOM_TEXT'),
    createWake: createTypedHandler('WAKE'),
    createSleep: createTypedHandler('SLEEP'),
    getPending,
    acknowledge
  };
}

module.exports = { createCommandController };
