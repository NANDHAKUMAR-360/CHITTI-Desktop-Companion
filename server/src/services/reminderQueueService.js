const { AppError, isPlainObject, resolveDefaultAnimationPreset } = require('../utils/validators');
const {
  MAX_ACTIVE_DEVICE_QUEUE,
  ACTIVE_QUEUE_STATES,
  applyUpdateReminderDisplayState,
  applyExpireReminder,
  enforceQueueCapacity,
  normalizeReminderPersistenceFields
} = require('./reminderStorageHelpers');

const MAX_SNOOZE_MINUTES = 24 * 60;
const MAX_SNOOZE_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

function toCompactDeviceItem(r) {
  const category = r.reminderCategory || (r.isAlarm ? 'ALARM' : 'CUSTOM');
  return {
    id: r.id,
    title: String(r.title || '').trim().slice(0, 23),
    message: String(r.message || '').trim().slice(0, 127),
    category,
    anim: r.animationPreset || resolveDefaultAnimationPreset({ category, isAlarm: Boolean(r.isAlarm) }),
    time: r.startTime || null,
    isAlarm: Boolean(r.isAlarm || category === 'ALARM'),
    priority: r.priority ?? 2,
    state: r.displayState,
    sticky: r.persistentUntilTouch !== undefined ? Boolean(r.persistentUntilTouch) : true,
    slot: r.lastSlotKey || null
  };
}

function createReminderQueueService({ storage, commandService, config, logger, nowFn = () => Date.now() }) {
  async function createPersistentReminder(deviceId, input, options = {}) {
    const created = await storage.createPersistentReminder(deviceId, input, options);
    logger.info('Persistent reminder record created', {
      deviceId,
      reminderId: created.id,
      category: created.reminderCategory,
      priority: created.priority,
      displayState: created.displayState
    });
    return created;
  }

  async function getActiveState(deviceId, { refresh = false } = {}) {
    return storage.getActiveReminderState(deviceId, { refresh });
  }

  async function getQueueOverview(deviceId, { refresh = false } = {}) {
    const summary = await storage.getActiveReminderState(deviceId, { refresh });
    const used = summary.displayed.length + summary.queued.length;
    return {
      deviceId,
      maxActive: MAX_ACTIVE_DEVICE_QUEUE,
      used,
      remaining: Math.max(0, MAX_ACTIVE_DEVICE_QUEUE - used),
      ...summary
    };
  }

  async function getCompactDeviceQueueState(deviceId, { refresh = false } = {}) {
    const summary = await storage.getActiveReminderState(deviceId, { refresh });
    const activeReminders = summary.displayed.slice(0, MAX_ACTIVE_DEVICE_QUEUE).map(toCompactDeviceItem);
    const remainingSlots = Math.max(0, MAX_ACTIVE_DEVICE_QUEUE - activeReminders.length);
    const queuedReminders = summary.queued.slice(0, remainingSlots).map(toCompactDeviceItem);
    return {
      activeReminders,
      queuedReminders,
      totalQueued: summary.queued.length
    };
  }

  async function confirmDisplayed(deviceId, reminderId, { displayedAt = null, slotKey = null } = {}) {
    if (!reminderId || typeof reminderId !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'reminderId is required');
    }
    const existingList = await storage.getReminders(deviceId, { refresh: true });
    const current = existingList.find((r) => r.id === reminderId);
    if (!current) {
      throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
    }
    if (slotKey && current.lastSlotKey && slotKey !== current.lastSlotKey) {
      throw new AppError(409, 'STALE_DISPLAY_CONFIRMATION', `Slot ${slotKey} does not match current active slot`);
    }

    const updated = await storage.updateReminderDisplayState(deviceId, reminderId, {
      displayState: 'DISPLAYED',
      displayedAt: displayedAt || new Date(nowFn()).toISOString(),
      updatedAt: new Date(nowFn()).toISOString()
    });
    logger.info('Reminder confirmed displayed on device', {
      deviceId,
      reminderId,
      displayedAt: updated.displayedAt
    });
    return updated;
  }

  async function dismissReminder(
    deviceId,
    reminderId,
    { dismissSource = 'DASHBOARD', dismissedAt = null, slotKey = null } = {}
  ) {
    if (!reminderId || typeof reminderId !== 'string' || !reminderId.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'reminderId is required');
    }
    const id = reminderId.trim();
    const effectiveDismissedAt = dismissedAt
      ? (() => {
          if (typeof dismissedAt !== 'string' || !Number.isFinite(Date.parse(dismissedAt))) {
            throw new AppError(400, 'VALIDATION_ERROR', 'dismissedAt must be a valid ISO-8601 timestamp');
          }
          return new Date(dismissedAt).toISOString();
        })()
      : new Date(nowFn()).toISOString();

    const cleanSlot = slotKey ? String(slotKey).trim() : null;
    const { reminder, deduplicated } = await storage.recordReminderDismissal(deviceId, id, {
      dismissSource,
      dismissedAt: effectiveDismissedAt,
      slotKey: cleanSlot,
      returnMeta: true
    });

    logger.info('Reminder dismissal processed', {
      deviceId,
      reminderId: id,
      dismissSource: reminder.dismissSource,
      deduplicated,
      lastDismissedSlot: reminder.lastDismissedSlot
    });

    return { reminder, deduplicated };
  }

  async function dismissBatch(deviceId, rawItems, { defaultSource = 'TOUCH' } = {}) {
    if (!Array.isArray(rawItems)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'dismissals must be an array');
    }
    if (rawItems.length > 50) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Cannot dismiss more than 50 reminders in one batch');
    }

    const dismissed = [];
    const alreadyDismissed = [];
    const stale = [];
    const notFound = [];
    const invalidState = [];

    for (const raw of rawItems) {
      const item = typeof raw === 'string'
        ? { reminderId: raw }
        : (isPlainObject(raw) ? raw : null);

      const id = item ? (item.reminderId || item.id) : null;
      if (!id || typeof id !== 'string' || !id.trim()) {
        invalidState.push({ id: null, reason: 'Invalid reminderId entry' });
        continue;
      }

      const source = item.dismissSource || defaultSource;
      const slotKey = item.slotKey ? String(item.slotKey).trim() : null;
      const ts = item.dismissedAt && typeof item.dismissedAt === 'string' && Number.isFinite(Date.parse(item.dismissedAt))
        ? new Date(item.dismissedAt).toISOString()
        : new Date(nowFn()).toISOString();

      try {
        const res = await storage.recordReminderDismissal(deviceId, id.trim(), {
          dismissSource: source,
          dismissedAt: ts,
          slotKey,
          allowStaleNoop: true,
          returnMeta: true
        });
        if (res.stale) {
          stale.push(id.trim());
        } else if (res.deduplicated) {
          alreadyDismissed.push(id.trim());
        } else {
          dismissed.push(id.trim());
        }
      } catch (err) {
        if (err?.code === 'REMINDER_NOT_FOUND') {
          notFound.push(id.trim());
        } else if (err?.code === 'INVALID_DISMISS_SOURCE' || err?.code === 'VALIDATION_ERROR') {
          throw err;
        } else {
          invalidState.push({ id: id.trim(), code: err?.code || 'DISMISS_ERROR', message: err.message });
        }
      }
    }

    return { dismissed, alreadyDismissed, stale, notFound, invalidState };
  }

  async function snoozeReminder(deviceId, reminderId, rawInput = {}) {
    if (!reminderId || typeof reminderId !== 'string' || !reminderId.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'reminderId is required');
    }
    if (rawInput !== undefined && !isPlainObject(rawInput)) {
      throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
    }

    const body = rawInput || {};
    const nowMs = nowFn();
    let targetMs;

    if (body.snoozeUntil !== undefined) {
      if (typeof body.snoozeUntil !== 'string' || !Number.isFinite(Date.parse(body.snoozeUntil))) {
        throw new AppError(400, 'VALIDATION_ERROR', 'snoozeUntil must be a valid ISO-8601 timestamp');
      }
      targetMs = Date.parse(body.snoozeUntil);
      if (targetMs <= nowMs) {
        throw new AppError(400, 'VALIDATION_ERROR', 'snoozeUntil must be in the future');
      }
      if (targetMs > nowMs + MAX_SNOOZE_AHEAD_MS) {
        throw new AppError(400, 'VALIDATION_ERROR', 'snoozeUntil cannot be more than 7 days in the future');
      }
    } else {
      const mins = body.snoozeMinutes !== undefined ? body.snoozeMinutes : 10;
      if (typeof mins !== 'number' || !Number.isInteger(mins) || mins < 1 || mins > MAX_SNOOZE_MINUTES) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `snoozeMinutes must be an integer between 1 and ${MAX_SNOOZE_MINUTES}`
        );
      }
      targetMs = nowMs + mins * 60000;
    }

    const snoozeUntilIso = new Date(targetMs).toISOString();
    const updated = await storage.snoozeReminder(deviceId, reminderId.trim(), {
      snoozeUntil: snoozeUntilIso,
      updatedAt: new Date(nowMs).toISOString()
    });
    logger.info('Reminder snoozed', {
      deviceId,
      reminderId: updated.id,
      snoozeUntil: updated.snoozeUntil
    });
    return updated;
  }

  async function expireReminder(deviceId, reminderId) {
    if (!reminderId || typeof reminderId !== 'string' || !reminderId.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'reminderId is required');
    }
    const nowIso = new Date(nowFn()).toISOString();
    const updated = await storage.expireReminder(deviceId, reminderId.trim(), { updatedAt: nowIso });
    logger.info('Reminder marked EXPIRED', {
      deviceId,
      reminderId: updated.id
    });
    return updated;
  }

  async function processDeviceSyncEvents(deviceId, { activeReminderId, dismissedReminderIds, reminderDisplayEvents } = {}) {
    const syncOutcome = {
      activeUpdated: null,
      dismissResult: null,
      eventsProcessed: 0
    };

    if (activeReminderId !== undefined && activeReminderId !== null && activeReminderId !== '') {
      try {
        syncOutcome.activeUpdated = await confirmDisplayed(deviceId, String(activeReminderId).trim());
      } catch (err) {
        if (err?.code === 'REMINDER_NOT_FOUND' || err?.code === 'INVALID_STATE_TRANSITION') {
          logger.warn('Ignoring invalid/stale activeReminderId during device sync', {
            deviceId,
            activeReminderId,
            error: err.message
          });
        } else {
          throw err;
        }
      }
    }

    if (Array.isArray(reminderDisplayEvents) && reminderDisplayEvents.length > 0) {
      const batchDismissals = [];
      for (const ev of reminderDisplayEvents) {
        if (!isPlainObject(ev) || !ev.reminderId || typeof ev.reminderId !== 'string') continue;
        const kind = typeof ev.event === 'string' ? ev.event.trim().toUpperCase() : '';
        if (kind === 'DISPLAYED') {
          await confirmDisplayed(deviceId, ev.reminderId.trim(), {
            displayedAt: ev.timestamp || null,
            slotKey: ev.slotKey || null
          }).catch((err) => {
            logger.warn('Ignoring stale/invalid reminder DISPLAYED sync event', {
              deviceId,
              reminderId: ev.reminderId,
              error: err.message
            });
          });
          syncOutcome.eventsProcessed += 1;
        } else if (kind === 'DISMISSED') {
          batchDismissals.push({
            reminderId: ev.reminderId.trim(),
            dismissSource: ev.dismissSource || 'TOUCH',
            dismissedAt: ev.timestamp,
            slotKey: ev.slotKey
          });
          syncOutcome.eventsProcessed += 1;
        }
      }
      if (batchDismissals.length > 0) {
        syncOutcome.dismissResult = await dismissBatch(deviceId, batchDismissals, { defaultSource: 'TOUCH' });
      }
    }

    if (Array.isArray(dismissedReminderIds) && dismissedReminderIds.length > 0) {
      const batchRes = await dismissBatch(deviceId, dismissedReminderIds, { defaultSource: 'TOUCH' });
      syncOutcome.dismissResult = syncOutcome.dismissResult
        ? {
            dismissed: [...syncOutcome.dismissResult.dismissed, ...batchRes.dismissed],
            alreadyDismissed: [...syncOutcome.dismissResult.alreadyDismissed, ...batchRes.alreadyDismissed],
            stale: [...syncOutcome.dismissResult.stale, ...batchRes.stale],
            notFound: [...syncOutcome.dismissResult.notFound, ...batchRes.notFound],
            invalidState: [...syncOutcome.dismissResult.invalidState, ...batchRes.invalidState]
          }
        : batchRes;
    }

    return syncOutcome;
  }

  async function processDueSnoozesAndExpiries(nowMs = nowFn()) {
    const nowIso = new Date(nowMs).toISOString();
    const deviceIds = await storage.listReminderDeviceIds();
    const restored = [];
    const expired = [];

    for (const deviceId of deviceIds) {
      try {
        const result = await storage.mutateReminders(deviceId, (list) => {
          let nextList = list.map(normalizeReminderPersistenceFields);
          const restoredSnapshots = [];
          const expiredIds = [];

          for (const rem of [...nextList]) {
            if (rem.displayState === 'SNOOZED' && rem.snoozeUntil) {
              const snoozeMs = Date.parse(rem.snoozeUntil);
              if (Number.isFinite(snoozeMs) && nowMs >= snoozeMs) {
                try {
                  const prevSnapshot = structuredClone(rem);
                  const upd = applyUpdateReminderDisplayState(nextList, rem.id, {
                    displayState: 'QUEUED',
                    forceRequeue: true,
                    updatedAt: nowIso
                  });
                  nextList = upd.nextList;
                  restoredSnapshots.push({ prevSnapshot, reminder: upd.result });
                } catch (capErr) {
                  if (capErr?.code === 'REMINDER_QUEUE_FULL') {
                    logger.warn('Deferring snooze restore while device queue is full', {
                      deviceId,
                      reminderId: rem.id
                    });
                  } else {
                    throw capErr;
                  }
                }
              }
            } else if (
              ACTIVE_QUEUE_STATES.has(rem.displayState) &&
              rem.expiresAt &&
              Number.isFinite(Date.parse(rem.expiresAt)) &&
              nowMs >= Date.parse(rem.expiresAt)
            ) {
              const exp = applyExpireReminder(nextList, rem.id, { updatedAt: nowIso });
              nextList = exp.nextList;
              expiredIds.push(rem.id);
            }
          }

          return {
            nextList,
            result: { restoredSnapshots, expiredIds }
          };
        });

        for (const id of result.expiredIds) {
          expired.push({ deviceId, reminderId: id });
        }

        for (const { prevSnapshot, reminder } of result.restoredSnapshots) {
          if (commandService) {
            try {
              const cmd = await commandService.createCommand({
                deviceId,
                type: 'CUSTOM_TEXT',
                payload: {
                  title: String(reminder.title || '').trim().slice(0, 23) || 'CHITTI',
                  text: String(reminder.message || '').trim().slice(0, 127) || String(reminder.title || 'Reminder').trim().slice(0, 127),
                  durationMs: 8000,
                  wakeIfSleeping: true
                }
              });
              await storage.mutateReminders(deviceId, (list) => ({
                nextList: list.map((r) => (r.id === reminder.id ? { ...r, lastCommandId: cmd.id } : r)),
                result: null
              })).catch(() => {});
              restored.push({ deviceId, reminderId: reminder.id, commandId: cmd.id });
            } catch (cmdErr) {
              logger.error('Failed to queue unsnoozed reminder command; rolling back SNOOZED state', {
                deviceId,
                reminderId: reminder.id,
                error: cmdErr.message
              });
              await storage.mutateReminders(deviceId, (list) => ({
                nextList: list.map((r) => (r.id === reminder.id ? prevSnapshot : r)),
                result: null
              })).catch(() => {});
            }
          } else {
            restored.push({ deviceId, reminderId: reminder.id, commandId: null });
          }
        }
      } catch (err) {
        logger.error('Failed processing snoozes/expiries for device', {
          deviceId,
          error: err.message
        });
      }
    }

    return { restored, expired };
  }

  return {
    createPersistentReminder,
    getActiveState,
    getQueueOverview,
    getCompactDeviceQueueState,
    confirmDisplayed,
    dismissReminder,
    dismissBatch,
    snoozeReminder,
    expireReminder,
    processDeviceSyncEvents,
    processDueSnoozesAndExpiries,
    enforceQueueCapacity
  };
}

module.exports = {
  createReminderQueueService,
  toCompactDeviceItem
};
