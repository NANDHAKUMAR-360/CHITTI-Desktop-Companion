const {
  AppError,
  isPlainObject,
  validateDeviceId,
  validateDeviceStatusPayload,
  validateAckIds
} = require('../utils/validators');

function createDeviceController({
  deviceService,
  commandService,
  scheduleService,
  reminderQueueService = null,
  hydrationService = null,
  config
}) {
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

      const optionalReminderFields = new Set([
        'acknowledgedIds',
        'ackIds',
        'activeReminderId',
        'dismissedReminderIds',
        'reminderDisplayEvents',
        'reminderProtocolVersion',
        'waterIntakeEvents'
      ]);

      const activeReminderId = req.body.activeReminderId !== undefined ? req.body.activeReminderId : undefined;
      if (activeReminderId !== undefined && activeReminderId !== null && typeof activeReminderId !== 'string') {
        throw new AppError(400, 'VALIDATION_ERROR', 'activeReminderId must be a string');
      }
      const dismissedReminderIds = req.body.dismissedReminderIds;
      if (dismissedReminderIds !== undefined && !Array.isArray(dismissedReminderIds)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'dismissedReminderIds must be an array');
      }
      const reminderDisplayEvents = req.body.reminderDisplayEvents;
      if (reminderDisplayEvents !== undefined && !Array.isArray(reminderDisplayEvents)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'reminderDisplayEvents must be an array');
      }
      const waterIntakeEvents = req.body.waterIntakeEvents;
      if (waterIntakeEvents !== undefined && !Array.isArray(waterIntakeEvents)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'waterIntakeEvents must be an array');
      }

      if (req.body.status !== undefined) {
        const nested = { deviceId, ...req.body.status };
        const validatedStatus = validateDeviceStatusPayload(nested, config.defaultDeviceId, {
          requireCoreFields: true
        });
        deviceId = validatedStatus.deviceId;
        device = await deviceService.recordHeartbeat(validatedStatus);
      } else {
        const statusCandidate = Object.fromEntries(
          Object.entries(req.body).filter(([k]) => !optionalReminderFields.has(k))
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

      const hasIncomingReminderEvents = Boolean(
        (typeof activeReminderId === 'string' && activeReminderId.trim()) ||
        (Array.isArray(dismissedReminderIds) && dismissedReminderIds.length > 0) ||
        (Array.isArray(reminderDisplayEvents) && reminderDisplayEvents.length > 0)
      );
      const wantsReminderQueueState = Boolean(
        req.query.includeReminders === '1' ||
        req.query.includeSchedule === '1' ||
        Number(req.body.reminderProtocolVersion) >= 2 ||
        hasIncomingReminderEvents
      );

      const hasIncomingWaterEvents = Array.isArray(waterIntakeEvents) && waterIntakeEvents.length > 0;
      const wantsHydrationSync = Boolean(
        req.query.includeHydration === '1' ||
        req.query.includeReminders === '1' ||
        Number(req.body.reminderProtocolVersion) >= 2 ||
        hasIncomingWaterEvents
      );

      let waterIntakeResult = null;
      let hydrationPayload = null;
      if (hydrationService && hasIncomingWaterEvents) {
        waterIntakeResult = await hydrationService.recordDeviceIntakeBatch(deviceId, waterIntakeEvents);
        hydrationPayload = waterIntakeResult.hydration;
      } else if (hydrationService && wantsHydrationSync) {
        hydrationPayload = await hydrationService.getHydration(deviceId, { refresh: false });
      }

      let reminderSyncResult = null;
      if (reminderQueueService && hasIncomingReminderEvents) {
        reminderSyncResult = await reminderQueueService.processDeviceSyncEvents(deviceId, {
          activeReminderId,
          dismissedReminderIds,
          reminderDisplayEvents
        });
      }

      let reminderQueueCompact = null;
      if (reminderQueueService && wantsReminderQueueState) {
        reminderQueueCompact = await reminderQueueService.getCompactDeviceQueueState(deviceId, {
          refresh: hasIncomingReminderEvents
        });
      }

      let occasionReminders = null;
      if (wantsReminderQueueState && scheduleService && typeof scheduleService.getCompactOccasionReminders === 'function') {
        const activeRemIds = [];
        if (reminderQueueCompact) {
          for (const r of reminderQueueCompact.activeReminders || []) activeRemIds.push(r.id);
          for (const r of reminderQueueCompact.queuedReminders || []) activeRemIds.push(r.id);
        }
        occasionReminders = await scheduleService.getCompactOccasionReminders(deviceId, {
          maxItems: 4,
          activeReminderIds: activeRemIds
        });
      }

      // Firmware v4.4.0 does not consume scheduleReserved; skip 3-table schedule reads on hot sync unless explicitly requested
      const schedule = req.query.includeSchedule === '1'
        ? await scheduleService.getScheduleSnapshot(deviceId)
        : { enabled: true, syncVersion: 0 };

      const responsePayload = {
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
      };

      if (reminderSyncResult) {
        responsePayload.reminderSyncResult = reminderSyncResult;
      }
      if (reminderQueueCompact) {
        responsePayload.activeReminders = reminderQueueCompact.activeReminders;
        responsePayload.queuedReminders = reminderQueueCompact.queuedReminders;
      }
      if (occasionReminders !== null) {
        responsePayload.occasionReminders = occasionReminders;
      }
      if (hydrationPayload) {
        responsePayload.hydrationConfig = {
          waterGoal: hydrationPayload.config.waterGoal,
          waterIntervalMinutes: hydrationPayload.config.waterIntervalMinutes,
          waterStartHour: hydrationPayload.config.waterStartHour,
          waterEndHour: hydrationPayload.config.waterEndHour,
          waterReminderEnabled: hydrationPayload.config.waterReminderEnabled,
          persistentUntilTouch: hydrationPayload.config.persistentUntilTouch
        };
        responsePayload.hydrationState = {
          waterCount: hydrationPayload.intake.waterCount,
          waterDate: hydrationPayload.intake.waterDate,
          lastLoggedAt: hydrationPayload.intake.lastLoggedAt
        };
      }
      if (waterIntakeResult) {
        responsePayload.waterIntakeResult = {
          appliedOpIds: waterIntakeResult.appliedOpIds,
          deduplicatedOpIds: waterIntakeResult.deduplicatedOpIds,
          staleDateOpIds: waterIntakeResult.staleDateOpIds,
          acknowledgedOpIds: waterIntakeResult.acknowledgedOpIds,
          rejectedOps: waterIntakeResult.rejectedOps
        };
      }

      res.json(responsePayload);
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

  function resolveDeviceScopeId(req) {
    const raw = (isPlainObject(req.body) ? req.body.deviceId : undefined) ?? req.query?.deviceId;
    const targetDeviceId = validateDeviceId(raw, config.defaultDeviceId);
    if (targetDeviceId !== config.defaultDeviceId) {
      throw new AppError(
        403,
        'DEVICE_ACCESS_FORBIDDEN',
        `Device token is not authorized for device ${targetDeviceId}`
      );
    }
    return targetDeviceId;
  }

  async function dismissReminder(req, res, next) {
    try {
      if (req.body !== undefined && !isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      if (!reminderQueueService) {
        throw new AppError(501, 'NOT_IMPLEMENTED', 'Reminder queue service unavailable');
      }
      const deviceId = resolveDeviceScopeId(req);
      const reminderId = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
      if (!reminderId || reminderId.length > 128) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Valid reminder ID is required');
      }
      const body = req.body || {};
      const { reminder, deduplicated } = await reminderQueueService.dismissReminder(deviceId, reminderId, {
        dismissSource: body.dismissSource !== undefined ? body.dismissSource : 'TOUCH',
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

  async function dismissRemindersBatch(req, res, next) {
    try {
      if (!isPlainObject(req.body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      if (!reminderQueueService) {
        throw new AppError(501, 'NOT_IMPLEMENTED', 'Reminder queue service unavailable');
      }
      const deviceId = resolveDeviceScopeId(req);
      const items = req.body.dismissals !== undefined
        ? req.body.dismissals
        : (req.body.dismissedReminderIds !== undefined ? req.body.dismissedReminderIds : req.body.reminderIds);
      if (items === undefined) {
        throw new AppError(400, 'VALIDATION_ERROR', 'dismissals or dismissedReminderIds array is required');
      }
      const result = await reminderQueueService.dismissBatch(deviceId, items, {
        defaultSource: req.body.dismissSource || 'TOUCH'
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

  return {
    heartbeat,
    sync,
    getStatus,
    acknowledge,
    dismissReminder,
    dismissRemindersBatch
  };
}

module.exports = { createDeviceController };
