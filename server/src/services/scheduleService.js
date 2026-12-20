const crypto = require('crypto');
const { AppError } = require('../utils/validators');

function getZonedParts(dateObj, timeZone = 'Asia/Kolkata') {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23'
  });

  const parts = {};
  for (const part of fmt.formatToParts(dateObj)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }

  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const year = Number.parseInt(parts.year, 10);
  const month = Number.parseInt(parts.month, 10);
  const day = Number.parseInt(parts.day, 10);
  const hour = Number.parseInt(parts.hour, 10);
  const minute = Number.parseInt(parts.minute, 10);
  const second = Number.parseInt(parts.second, 10);
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${parts.hour}:${parts.minute}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: weekdayMap[parts.weekday] ?? 0,
    dateStr,
    timeStr,
    slotKey: `${dateStr}T${timeStr}`
  };
}

function zonedDateTimeToEpochMs(dateStr, timeStr, timeZone = 'Asia/Kolkata') {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const [hh, mm] = timeStr.split(':').map((n) => Number.parseInt(n, 10));
  const utcGuess = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const observed = getZonedParts(new Date(utcGuess), timeZone);
  const observedUtc = Date.UTC(observed.year, observed.month - 1, observed.day, observed.hour, observed.minute, 0, 0);
  const offsetMs = observedUtc - utcGuess;
  let adjusted = utcGuess - offsetMs;
  const verify = getZonedParts(new Date(adjusted), timeZone);
  if (verify.hour !== hh || verify.minute !== mm || verify.day !== d) {
    const verifyUtc = Date.UTC(verify.year, verify.month - 1, verify.day, verify.hour, verify.minute, 0, 0);
    adjusted += utcGuess - verifyUtc;
  }
  return adjusted;
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function computeNextRunEpochMs(reminder, afterEpochMs, { allowCurrentMinute = false } = {}) {
  if (!reminder.enabled) return null;

  const tz = reminder.timezone || 'Asia/Kolkata';
  const startEpoch = zonedDateTimeToEpochMs(reminder.startDate, reminder.startTime, tz);
  const endEpoch = reminder.endDate
    ? zonedDateTimeToEpochMs(reminder.endDate, '23:59', tz) + 59999
    : null;

  const threshold = allowCurrentMinute ? afterEpochMs - 60000 : afterEpochMs;
  let nextEpoch = null;

  switch (reminder.type) {
    case 'ONE_TIME':
      if ((reminder.triggerCount || 0) === 0 && startEpoch > threshold) {
        nextEpoch = startEpoch;
      }
      break;

    case 'HOURLY':
    case 'CUSTOM': {
      const stepMs = (reminder.repeatIntervalHours || 1) * 3600000;
      if (startEpoch > threshold) {
        nextEpoch = startEpoch;
      } else {
        const steps = Math.floor((threshold - startEpoch) / stepMs) + 1;
        nextEpoch = startEpoch + steps * stepMs;
      }
      break;
    }

    case 'DAILY': {
      if (startEpoch > threshold) {
        nextEpoch = startEpoch;
      } else {
        const nowParts = getZonedParts(new Date(afterEpochMs), tz);
        let candidateDate = nowParts.dateStr;
        let candidateEpoch = zonedDateTimeToEpochMs(candidateDate, reminder.startTime, tz);
        if (candidateEpoch <= threshold) {
          candidateDate = addDaysToDateStr(candidateDate, 1);
          candidateEpoch = zonedDateTimeToEpochMs(candidateDate, reminder.startTime, tz);
        }
        nextEpoch = candidateEpoch;
      }
      break;
    }

    case 'WEEKLY': {
      const startParts = getZonedParts(new Date(startEpoch), tz);
      const allowedDays = Array.isArray(reminder.repeatDaysOfWeek) && reminder.repeatDaysOfWeek.length > 0
        ? reminder.repeatDaysOfWeek
        : [startParts.weekday];

      const baseDate = startEpoch > threshold
        ? reminder.startDate
        : getZonedParts(new Date(afterEpochMs), tz).dateStr;

      for (let offset = 0; offset <= 14; offset += 1) {
        const candDate = addDaysToDateStr(baseDate, offset);
        const candEpoch = zonedDateTimeToEpochMs(candDate, reminder.startTime, tz);
        if (candEpoch < startEpoch || candEpoch <= threshold) continue;
        const candWeekday = getZonedParts(new Date(candEpoch), tz).weekday;
        if (allowedDays.includes(candWeekday)) {
          nextEpoch = candEpoch;
          break;
        }
      }
      break;
    }

    case 'YEARLY_BIRTHDAY': {
      if (startEpoch > threshold) {
        nextEpoch = startEpoch;
      } else {
        const [, mm, dd] = reminder.startDate.split('-');
        const nowYear = getZonedParts(new Date(afterEpochMs), tz).year;
        for (let yr = nowYear; yr <= nowYear + 8; yr += 1) {
          const candDate = `${yr}-${mm}-${dd}`;
          const [cy, cm, cd] = candDate.split('-').map((n) => Number.parseInt(n, 10));
          const validCheck = new Date(Date.UTC(cy, cm - 1, cd));
          if (validCheck.getUTCMonth() !== cm - 1 || validCheck.getUTCDate() !== cd) continue;
          const candEpoch = zonedDateTimeToEpochMs(candDate, reminder.startTime, tz);
          if (candEpoch > threshold && candEpoch >= startEpoch) {
            nextEpoch = candEpoch;
            break;
          }
        }
      }
      break;
    }

    default:
      break;
  }

  if (nextEpoch !== null && endEpoch !== null && nextEpoch > endEpoch) {
    return null;
  }
  return nextEpoch;
}

function createScheduleService({ storage, commandService, deviceService, config, logger }) {
  let schedulerTimer = null;
  let tickRunning = false;

  async function resolveSyncStatus(deviceId, lastCommandId, deviceViewOverride = null) {
    const deviceView = deviceViewOverride || await deviceService.getDeviceStatus(deviceId, { refresh: false });
    if (!lastCommandId) {
      return deviceView.online ? 'SAVED_ONLY' : 'DEVICE_OFFLINE';
    }
    const cmd = await commandService.getCommandById(deviceId, lastCommandId, { refresh: false });
    if (!cmd) {
      return deviceView.online ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE';
    }
    if (cmd.status === 'ACKNOWLEDGED') return 'ACKNOWLEDGED';
    if (cmd.status === 'DELIVERED') return 'DELIVERED';
    return deviceView.online ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE';
  }

  async function decorateEvent(ev, deviceViewOverride = null, remindersOverride = null) {
    const deviceView = deviceViewOverride && typeof deviceViewOverride === 'object'
      ? deviceViewOverride
      : { online: Boolean(deviceViewOverride) };
    const deviceOnline = Boolean(deviceView.online);
    let syncStatus = deviceOnline ? 'SAVED_ONLY' : 'DEVICE_OFFLINE';
    if (ev.linkedReminderId) {
      const reminders = Array.isArray(remindersOverride)
        ? remindersOverride
        : await storage.getReminders(ev.deviceId);
      const linked = reminders.find((r) => r.id === ev.linkedReminderId);
      if (linked?.lastCommandId) {
        syncStatus = await resolveSyncStatus(ev.deviceId, linked.lastCommandId, deviceView);
      } else if (linked) {
        syncStatus = deviceOnline ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE';
      }
    }
    return {
      ...ev,
      syncStatus
    };
  }

  async function decorateReminder(rem, deviceViewOverride = null) {
    const syncStatus = await resolveSyncStatus(rem.deviceId, rem.lastCommandId, deviceViewOverride);
    return {
      ...rem,
      syncStatus
    };
  }

  async function listEvents(deviceId, filters = {}) {
    const [events, reminders, deviceView] = await Promise.all([
      storage.getEvents(deviceId),
      storage.getReminders(deviceId),
      deviceService.getDeviceStatus(deviceId)
    ]);

    let filtered = events;
    if (filters.year) {
      const targetYear = Number.parseInt(filters.year, 10);
      const prefix = `${filters.year}-`;
      filtered = filtered.filter((e) => {
        if (e.date.startsWith(prefix)) return true;
        const startYear = Number.parseInt(e.date.slice(0, 4), 10);
        return startYear <= targetYear && (e.repeat === 'YEARLY' || e.repeat === 'DAILY' || e.repeat === 'WEEKLY');
      });
    }
    if (filters.month) {
      const mStr = String(filters.month).padStart(2, '0');
      filtered = filtered.filter((e) => {
        const [, em] = e.date.split('-');
        return em === mStr || e.repeat === 'DAILY' || e.repeat === 'WEEKLY';
      });
    }
    if (filters.q) {
      const q = filters.q.trim().toLowerCase();
      filtered = filtered.filter((e) =>
        e.title.toLowerCase().includes(q) ||
        (e.description && e.description.toLowerCase().includes(q)) ||
        (e.personName && e.personName.toLowerCase().includes(q)) ||
        e.type.toLowerCase().includes(q)
      );
    }

    const sorted = [...filtered].sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
    return Promise.all(sorted.map((ev) => decorateEvent(ev, deviceView, reminders)));
  }

  function mapEventRepeatToReminderType(ev) {
    if (ev.type === 'BIRTHDAY' || ev.repeat === 'YEARLY') return 'YEARLY_BIRTHDAY';
    if (ev.repeat === 'DAILY') return 'DAILY';
    if (ev.repeat === 'WEEKLY') return 'WEEKLY';
    return 'ONE_TIME';
  }

  function computeEventReminderSchedule(ev) {
    const tz = config.defaultTimezone || 'Asia/Kolkata';
    const eventEpoch = zonedDateTimeToEpochMs(ev.date, ev.time, tz);
    const remEpoch = eventEpoch - (ev.reminderMinutesBefore || 0) * 60000;
    const parts = getZonedParts(new Date(remEpoch), tz);
    return { startDate: parts.dateStr, startTime: parts.timeStr, timezone: tz };
  }

  async function createEvent(input) {
    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();

    let event = {
      id,
      deviceId: input.deviceId,
      title: input.title,
      type: input.type,
      date: input.date,
      time: input.time || '09:00',
      description: input.description || '',
      personName: input.personName || '',
      repeat: input.repeat || 'NONE',
      reminderEnabled: Boolean(input.reminderEnabled),
      reminderMinutesBefore: input.reminderMinutesBefore || 0,
      linkedReminderId: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await storage.mutateEvents(input.deviceId, (list) => {
      list.push(event);
      return { nextList: list, result: event };
    });

    if (input.reminderEnabled) {
      let createdReminder = null;
      try {
        const sched = computeEventReminderSchedule(input);
        createdReminder = await createReminder({
          deviceId: input.deviceId,
          title: input.title,
          message: input.personName ? `${input.title} (${input.personName})` : input.title,
          type: mapEventRepeatToReminderType(input),
          startDate: sched.startDate,
          startTime: sched.startTime,
          endDate: null,
          repeatIntervalHours: 1,
          repeatDaysOfWeek: [],
          enabled: true,
          timezone: sched.timezone,
          sourceEventId: id
        });

        const linkedUpdatedAt = new Date().toISOString();
        event = await storage.mutateEvents(input.deviceId, (list) => {
          let updatedEvent = null;
          const nextList = list.map((e) => {
            if (e.id !== id) return e;
            updatedEvent = {
              ...e,
              linkedReminderId: createdReminder.id,
              updatedAt: linkedUpdatedAt
            };
            return updatedEvent;
          });
          if (!updatedEvent) {
            updatedEvent = {
              ...event,
              linkedReminderId: createdReminder.id,
              updatedAt: linkedUpdatedAt
            };
            nextList.push(updatedEvent);
          }
          return { nextList, result: updatedEvent };
        });
      } catch (err) {
        if (createdReminder?.id) {
          await deleteReminder(input.deviceId, createdReminder.id).catch((cleanupErr) => {
            logger.warn('Failed to roll back linked reminder after event creation error', {
              eventId: id,
              reminderId: createdReminder.id,
              deviceId: input.deviceId,
              error: cleanupErr.message
            });
          });
        }
        await storage.mutateEvents(input.deviceId, (list) => ({
          nextList: list.filter((e) => e.id !== id),
          result: null
        })).catch((cleanupErr) => {
          logger.warn('Failed to roll back calendar event after reminder failure', {
            eventId: id,
            deviceId: input.deviceId,
            error: cleanupErr.message
          });
        });
        throw err;
      }
    }

    logger.info('Calendar event created', { eventId: id, deviceId: input.deviceId, date: event.date });
    const deviceView = await deviceService.getDeviceStatus(input.deviceId);
    return decorateEvent(event, deviceView.online);
  }

  async function updateEvent(deviceId, eventId, patch) {
    const existingList = await storage.getEvents(deviceId);
    const current = existingList.find((e) => e.id === eventId);
    if (!current) {
      throw new AppError(404, 'EVENT_NOT_FOUND', `Event not found: ${eventId}`);
    }

    const merged = {
      ...current,
      ...patch,
      id: current.id,
      deviceId: current.deviceId,
      updatedAt: new Date().toISOString()
    };

    if (merged.reminderEnabled) {
      const sched = computeEventReminderSchedule(merged);
      if (merged.linkedReminderId) {
        try {
          await updateReminder(deviceId, merged.linkedReminderId, {
            title: merged.title,
            message: merged.personName ? `${merged.title} (${merged.personName})` : merged.title,
            type: mapEventRepeatToReminderType(merged),
            startDate: sched.startDate,
            startTime: sched.startTime,
            enabled: true
          });
        } catch {
          merged.linkedReminderId = null;
        }
      }
      if (!merged.linkedReminderId) {
        const rem = await createReminder({
          deviceId,
          title: merged.title,
          message: merged.personName ? `${merged.title} (${merged.personName})` : merged.title,
          type: mapEventRepeatToReminderType(merged),
          startDate: sched.startDate,
          startTime: sched.startTime,
          endDate: null,
          repeatIntervalHours: 1,
          repeatDaysOfWeek: [],
          enabled: true,
          timezone: sched.timezone,
          sourceEventId: merged.id
        });
        merged.linkedReminderId = rem.id;
      }
    } else if (merged.linkedReminderId) {
      await deleteReminder(deviceId, merged.linkedReminderId).catch(() => {});
      merged.linkedReminderId = null;
    }

    await storage.mutateEvents(deviceId, (list) => {
      const nextList = list.map((e) => (e.id === eventId ? merged : e));
      return { nextList, result: merged };
    });

    const deviceView = await deviceService.getDeviceStatus(deviceId);
    return decorateEvent(merged, deviceView.online);
  }

  async function deleteEvent(deviceId, eventId) {
    const removed = await storage.mutateEvents(deviceId, (list) => {
      const target = list.find((e) => e.id === eventId) || null;
      const nextList = list.filter((e) => e.id !== eventId);
      return { nextList, result: target };
    });

    if (!removed) {
      throw new AppError(404, 'EVENT_NOT_FOUND', `Event not found: ${eventId}`);
    }

    if (removed.linkedReminderId) {
      await deleteReminder(deviceId, removed.linkedReminderId).catch(() => {});
    }

    logger.info('Calendar event deleted', { eventId, deviceId });
    return removed;
  }

  async function listReminders(deviceId) {
    const [reminders, deviceView] = await Promise.all([
      storage.getReminders(deviceId),
      deviceService.getDeviceStatus(deviceId)
    ]);
    const sorted = [...reminders].sort((a, b) => (a.nextRunAt || '9999').localeCompare(b.nextRunAt || '9999'));
    return Promise.all(sorted.map((rem) => decorateReminder(rem, deviceView)));
  }

  async function createReminder(input) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const reminder = {
      id: crypto.randomUUID(),
      deviceId: input.deviceId,
      title: input.title,
      message: input.message,
      type: input.type,
      startDate: input.startDate,
      startTime: input.startTime || '09:00',
      endDate: input.endDate || null,
      repeatIntervalHours: input.repeatIntervalHours || 1,
      repeatDaysOfWeek: input.repeatDaysOfWeek || [],
      enabled: input.enabled !== undefined ? input.enabled : true,
      timezone: input.timezone || config.defaultTimezone || 'Asia/Kolkata',
      sourceEventId: input.sourceEventId || null,
      triggerCount: 0,
      lastTriggeredAt: null,
      lastSlotKey: null,
      lastCommandId: null,
      nextRunAt: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const nextEpoch = computeNextRunEpochMs(reminder, nowMs, { allowCurrentMinute: true });
    reminder.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;

    await storage.mutateReminders(input.deviceId, (list) => {
      list.push(reminder);
      return { nextList: list, result: reminder };
    });

    logger.info('Reminder created', {
      reminderId: reminder.id,
      deviceId: reminder.deviceId,
      type: reminder.type,
      nextRunAt: reminder.nextRunAt
    });

    return decorateReminder(reminder);
  }

  async function updateReminder(deviceId, reminderId, patch) {
    const existingList = await storage.getReminders(deviceId);
    const current = existingList.find((r) => r.id === reminderId);
    if (!current) {
      throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
    }

    const nowMs = Date.now();
    const updated = {
      ...current,
      ...patch,
      id: current.id,
      deviceId: current.deviceId,
      updatedAt: new Date(nowMs).toISOString()
    };

    if (updated.endDate && updated.endDate < updated.startDate) {
      throw new AppError(400, 'VALIDATION_ERROR', 'endDate cannot be earlier than startDate');
    }

    const nextEpoch = computeNextRunEpochMs(updated, nowMs, { allowCurrentMinute: true });
    updated.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;

    await storage.mutateReminders(deviceId, (list) => {
      const nextList = list.map((r) => (r.id === reminderId ? updated : r));
      return { nextList, result: updated };
    });

    return decorateReminder(updated);
  }

  async function deleteReminder(deviceId, reminderId) {
    const removed = await storage.mutateReminders(deviceId, (list) => {
      const target = list.find((r) => r.id === reminderId) || null;
      const nextList = list.filter((r) => r.id !== reminderId);
      return { nextList, result: target };
    });

    if (!removed) {
      throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
    }

    logger.info('Reminder deleted', { reminderId, deviceId });
    return removed;
  }

  async function runSchedulerTick(nowMs = Date.now()) {
    if (tickRunning) return { triggered: [] };
    tickRunning = true;
    const triggered = [];

    try {
      const deviceIds = await storage.listReminderDeviceIds();
      for (const deviceId of deviceIds) {
        const dueReminders = await storage.mutateReminders(deviceId, (list) => {
          const fired = [];
          const nextList = list.map((rem) => {
            if (!rem.enabled || !rem.nextRunAt) return rem;
            const dueEpoch = Date.parse(rem.nextRunAt);
            if (!Number.isFinite(dueEpoch) || nowMs < dueEpoch) return rem;

            const tz = rem.timezone || config.defaultTimezone || 'Asia/Kolkata';
            const slotKey = getZonedParts(new Date(dueEpoch), tz).slotKey;
            if (rem.lastSlotKey === slotKey) {
              // Already triggered for this exact slot (restart duplicate guard)
              const recEpoch = computeNextRunEpochMs(rem, dueEpoch + 1000, { allowCurrentMinute: false });
              return {
                ...rem,
                nextRunAt: recEpoch !== null ? new Date(recEpoch).toISOString() : null,
                enabled: rem.type === 'ONE_TIME' ? false : (recEpoch !== null ? rem.enabled : false)
              };
            }

            const incremented = {
              ...rem,
              triggerCount: (rem.triggerCount || 0) + 1,
              lastTriggeredAt: new Date(nowMs).toISOString(),
              lastSlotKey: slotKey,
              updatedAt: new Date(nowMs).toISOString()
            };

            const nextEpoch = computeNextRunEpochMs(incremented, Math.max(nowMs, dueEpoch), {
              allowCurrentMinute: false
            });
            incremented.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;
            if (incremented.type === 'ONE_TIME' || nextEpoch === null) {
              incremented.enabled = false;
            }

            fired.push(incremented);
            return incremented;
          });
          return { nextList, result: fired };
        });

        for (const rem of dueReminders) {
          const cmd = await commandService.createCommand({
            deviceId,
            type: 'CUSTOM_TEXT',
            payload: {
              title: rem.title.slice(0, 23),
              text: rem.message.slice(0, 127),
              durationMs: 8000,
              wakeIfSleeping: true
            }
          });

          await storage.mutateReminders(deviceId, (list) => ({
            nextList: list.map((r) => (r.id === rem.id ? { ...r, lastCommandId: cmd.id } : r)),
            result: null
          }));

          await storage.appendReminderLog(deviceId, {
            id: crypto.randomUUID(),
            reminderId: rem.id,
            title: rem.title,
            commandId: cmd.id,
            slotKey: rem.lastSlotKey,
            triggeredAt: rem.lastTriggeredAt
          });

          logger.info('Scheduled reminder queued for device', {
            reminderId: rem.id,
            commandId: cmd.id,
            deviceId,
            slotKey: rem.lastSlotKey
          });

          triggered.push({ reminderId: rem.id, commandId: cmd.id, deviceId });
        }
      }
    } finally {
      tickRunning = false;
    }

    return { triggered };
  }

  function startScheduler() {
    if (schedulerTimer) return;
    const intervalMs = config.reminderCheckIntervalMs || 15000;
    schedulerTimer = setInterval(() => {
      runSchedulerTick().catch((err) => {
        logger.error('Reminder scheduler tick error', { error: err.message });
      });
    }, intervalMs);
    if (schedulerTimer.unref) schedulerTimer.unref();
  }

  function stopScheduler() {
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  async function getScheduleSnapshot(deviceId) {
    const stored = await storage.getSchedules(deviceId);
    const events = stored.calendarEvents || [];
    const reminders = stored.reminders || [];
    return {
      calendarEvents: events,
      reminders,
      reminderLogs: stored.reminderLogs || [],
      syncVersion: events.length + reminders.length,
      firmwareAutonomousSyncSupported: false,
      enabled: true
    };
  }

  return {
    listEvents,
    createEvent,
    updateEvent,
    deleteEvent,
    listReminders,
    createReminder,
    updateReminder,
    deleteReminder,
    runSchedulerTick,
    startScheduler,
    stopScheduler,
    getScheduleSnapshot
  };
}

module.exports = {
  getZonedParts,
  zonedDateTimeToEpochMs,
  computeNextRunEpochMs,
  createScheduleService
};
