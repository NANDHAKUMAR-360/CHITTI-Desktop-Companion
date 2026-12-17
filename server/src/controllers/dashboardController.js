const { AppError, validateDeviceId, VALID_COMMAND_TYPES } = require('../utils/validators');

const FIRMWARE_CAPABILITIES = {
  firmwareStage: '4.3',
  httpPollingEnabledInFirmware: true,
  rebootSupported: false,
  bootReplaySupported: false,
  autoAnimationToggleSupported: false,
  remoteSettingsToggleSupported: false,
  geminiAiEnabled: false,
  calendarSyncEnabled: true,
  firmwareAutonomousRemindersSupported: false,
  supportedCommands: VALID_COMMAND_TYPES
};

function createDashboardController({ deviceService, commandService, scheduleService, config }) {
  async function getStatus(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const [device, pendingCommands, recentCommands, schedule] = await Promise.all([
        deviceService.getDeviceStatus(deviceId, { refresh: true }),
        commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: true }),
        commandService.getRecentCommands(deviceId, 20, { refresh: true }),
        scheduleService.getScheduleSnapshot(deviceId)
      ]);

      res.json({
        ok: true,
        device,
        pendingCount: pendingCommands.length,
        recentCommands,
        scheduleReserved: schedule,
        capabilities: {
          ...FIRMWARE_CAPABILITIES,
          geminiAiEnabled: Boolean(config.geminiApiKey)
        },
        serverTime: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  }

  async function getCommands(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const [pending, recent] = await Promise.all([
        commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: true }),
        commandService.getRecentCommands(deviceId, 30, { refresh: true })
      ]);

      res.json({
        ok: true,
        deviceId,
        pendingCount: pending.length,
        pending,
        recent
      });
    } catch (err) {
      next(err);
    }
  }

  async function getCommandById(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const commandId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!commandId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'command id is required');
      }
      const command = await commandService.getCommandById(deviceId, commandId, { refresh: true });
      if (!command) {
        throw new AppError(404, 'COMMAND_NOT_FOUND', `Command not found: ${commandId}`);
      }
      res.json({ ok: true, command });
    } catch (err) {
      next(err);
    }
  }

  return {
    getStatus,
    getCommands,
    getCommandById
  };
}

module.exports = { createDashboardController, FIRMWARE_CAPABILITIES };
