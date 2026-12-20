const {
  AppError,
  validateDeviceId,
  validateDashboardSettingsPatch,
  VALID_COMMAND_TYPES
} = require('../utils/validators');

const DEFAULT_DASHBOARD_SETTINGS = Object.freeze({
  moodSyncEnabled: true,
  displayTextAlign: 'LEFT',
  displayTextSize: 'MEDIUM'
});

function sanitizeDashboardPreferences(stored) {
  const src = stored && typeof stored === 'object' ? stored : {};
  return {
    moodSyncEnabled: typeof src.moodSyncEnabled === 'boolean' ? src.moodSyncEnabled : DEFAULT_DASHBOARD_SETTINGS.moodSyncEnabled,
    displayTextAlign: typeof src.displayTextAlign === 'string' ? src.displayTextAlign : DEFAULT_DASHBOARD_SETTINGS.displayTextAlign,
    displayTextSize: typeof src.displayTextSize === 'string' ? src.displayTextSize : DEFAULT_DASHBOARD_SETTINGS.displayTextSize
  };
}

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

function createDashboardController({
  deviceService,
  commandService,
  scheduleService,
  hydrationService = null,
  reminderQueueService = null,
  storage = null,
  config
}) {
  async function getStatus(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const light = req.query.light === '1' || req.query.includeSchedule === 'false';
      const includeHydration = req.query.includeHydration === '1' || !light;
      const forceRefresh = req.query.refresh === '1';
      const [device, pendingCommands, recentCommands, schedule, hydration, activeReminderState] = await Promise.all([
        deviceService.getDeviceStatus(deviceId, { refresh: forceRefresh }),
        commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: forceRefresh }),
        commandService.getRecentCommands(deviceId, light ? 10 : 20, { refresh: forceRefresh }),
        light ? Promise.resolve(null) : scheduleService.getScheduleSnapshot(deviceId),
        includeHydration && hydrationService
          ? hydrationService.getHydration(deviceId, { refresh: forceRefresh }).catch(() => null)
          : Promise.resolve(null),
        includeHydration && reminderQueueService
          ? reminderQueueService.getActiveState(deviceId, { refresh: forceRefresh }).catch(() => null)
          : Promise.resolve(null)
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
      if (hydration !== null) {
        payload.hydration = hydration;
      }
      if (activeReminderState !== null) {
        payload.activeReminderState = activeReminderState;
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

  async function getSettings(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const stored = storage && typeof storage.getSettings === 'function'
        ? await storage.getSettings(deviceId)
        : null;
      res.json({
        ok: true,
        deviceId,
        settings: sanitizeDashboardPreferences(stored),
        updatedAt: stored?.updatedAt || null
      });
    } catch (err) {
      next(err);
    }
  }

  async function updateSettings(req, res, next) {
    try {
      const { deviceId, patch } = validateDashboardSettingsPatch(req.body, config.defaultDeviceId);
      if (!storage || typeof storage.upsertSettings !== 'function') {
        throw new AppError(500, 'STORAGE_UNAVAILABLE', 'Settings storage is unavailable');
      }
      const saved = await storage.upsertSettings(deviceId, (current) => ({
        ...(current && typeof current === 'object' ? current : {}),
        ...sanitizeDashboardPreferences({ ...(current || {}), ...patch }),
        updatedAt: new Date().toISOString()
      }));
      res.json({
        ok: true,
        deviceId,
        settings: sanitizeDashboardPreferences(saved),
        updatedAt: saved?.updatedAt || new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  }

  return {
    getStatus,
    getCommands,
    getCommandById,
    getSettings,
    updateSettings
  };
}

module.exports = { createDashboardController, FIRMWARE_CAPABILITIES };
