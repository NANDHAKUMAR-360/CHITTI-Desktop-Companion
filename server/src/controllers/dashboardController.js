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
      const light = req.query.light === '1' || req.query.includeSchedule === 'false';
      const forceRefresh = req.query.refresh === '1';
      const [device, pendingCommands, recentCommands, schedule] = await Promise.all([
        deviceService.getDeviceStatus(deviceId, { refresh: forceRefresh }),
        commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: forceRefresh }),
        commandService.getRecentCommands(deviceId, light ? 10 : 20, { refresh: forceRefresh }),
        light ? Promise.resolve(null) : scheduleService.getScheduleSnapshot(deviceId)
      ]);

      const payload = {
        ok: true,
        device,
        pendingCount: pendingCommands.length,
        recentCommands,
        capabilities: {
          ...FIRMWARE_CAPABILITIES,
          geminiAiEnabled: Boolean(config.geminiApiKey)
        },
        serverTime: new Date().toISOString()
      };
      if (schedule !== null) {
        payload.scheduleReserved = schedule;
      }

      res.json(payload);
    } catch (err) {
      next(err);
    }
  }

  async function getCommands(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const forceRefresh = req.query.refresh === '1';
      const [pending, recent] = await Promise.all([
        commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: forceRefresh }),
        commandService.getRecentCommands(deviceId, 30, { refresh: forceRefresh })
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
      const refresh = req.query.refresh === '1';
      const command = await commandService.getCommandById(deviceId, commandId, { refresh });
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
