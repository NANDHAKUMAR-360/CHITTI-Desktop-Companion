const crypto = require('crypto');
const {
  AppError,
  resolveReminderCategoryFromEvent,
  resolveDefaultAnimationPreset
} = require('../utils/validators');
const {
  enforceQueueCapacity,
  normalizeReminderPersistenceFields,
  validateOptionalIsoTimestamp
} = require('./reminderStorageHelpers');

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

function doesCalendarEventMatchDate(ev, dateStr) {
  if (!ev || !ev.date || !dateStr) return false;
  if (ev.date === dateStr) return true;
  if (dateStr < ev.date) return false;
  if (ev.repeat === 'DAILY') return true;
  if (ev.repeat === 'YEARLY') {
    if (ev.date.slice(5) === dateStr.slice(5)) return true;
    // Handle Feb 29 leap-day events gracefully on non-leap years (match Feb 28)
    if (ev.date.slice(5) === '02-29' && dateStr.slice(5) === '02-28') {
      const y = Number.parseInt(dateStr.slice(0, 4), 10);
      const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      return !isLeap;
    }
    return false;
  }
  if (ev.repeat === 'WEEKLY') {
    const [y1, m1, d1] = ev.date.split('-').map(Number);
    const [y2, m2, d2] = dateStr.split('-').map(Number);
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) return false;
    return new Date(Date.UTC(y1, m1 - 1, d1)).getUTCDay() === new Date(Date.UTC(y2, m2 - 1, d2)).getUTCDay();
  }
  return false;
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
    case 'ONE_TIME': {
      const startSlotKey = getZonedParts(new Date(startEpoch), tz).slotKey;
      const sameSlotAlreadyFired = reminder.lastSlotKey
        ? reminder.lastSlotKey === startSlotKey
        : (reminder.triggerCount || 0) > 0;
      if (!sameSlotAlreadyFired && startEpoch > threshold) {
        nextEpoch = startEpoch;
      }
      break;
    }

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

    case 'MONTHLY': {
      if (startEpoch > threshold) {
        nextEpoch = startEpoch;
      } else {
        const [, , origDayStr] = reminder.startDate.split('-');
        const origDay = Number.parseInt(origDayStr, 10);
        const nowParts = getZonedParts(new Date(afterEpochMs), tz);
        let yr = nowParts.year;
        let mo = nowParts.month;
        for (let i = 0; i < 24; i += 1) {
          const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
          const effDay = Math.min(origDay, daysInMonth);
          const candDate = `${yr}-${String(mo).padStart(2, '0')}-${String(effDay).padStart(2, '0')}`;
          const candEpoch = zonedDateTimeToEpochMs(candDate, reminder.startTime, tz);
          if (candEpoch > threshold && candEpoch >= startEpoch) {
            nextEpoch = candEpoch;
            break;
          }
          mo += 1;
          if (mo > 12) {
            mo = 1;
            yr += 1;
          }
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

function createScheduleService({
  storage,
  commandService,
  deviceService,
  reminderQueueService = null,
  config,
  logger,
  nowFn = () => Date.now()
}) {
  let schedulerTimer = null;
  let tickRunning = false;

  function resolveUserLifecycleStatus(rem) {
    if (!rem) return 'SCHEDULED';
    if (rem.displayState === 'DISMISSED') {
      if (rem.dismissSource === 'DASHBOARD') return 'DISMISSED_DASHBOARD';
      if (rem.dismissSource === 'AUTO_EXPIRED') return 'DISMISSED_AUTO_EXPIRED';
      return 'DISMISSED_TOUCH';
    }
    if (rem.displayState === 'DISPLAYED') return 'DISPLAYED';
    if (rem.displayState === 'SNOOZED') return 'SNOOZED';
    if (rem.displayState === 'EXPIRED') return 'EXPIRED';
    if (rem.displayState === 'QUEUED') return 'QUEUED';
    return 'SCHEDULED';
  }

  async function resolveLifecycle(deviceId, lastCommandId, deviceViewOverride = null, reminderRecord = null) {
    const deviceView = deviceViewOverride || await deviceService.getDeviceStatus(deviceId, { refresh: false });
    const userStatus = resolveUserLifecycleStatus(reminderRecord);
    if (!lastCommandId) {
      if (reminderRecord?.displayState === 'EXPIRED') {
        return { syncStatus: 'EXPIRED', transportStatus: 'EXPIRED', userStatus };
      }
      if (reminderRecord?.displayState === 'QUEUED') {
        const st = deviceView.online ? 'QUEUED' : 'DEVICE_OFFLINE';
        return { syncStatus: deviceView.online ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE', transportStatus: st, userStatus };
      }
      const base = deviceView.online ? 'SAVED_ONLY' : 'DEVICE_OFFLINE';
      return { syncStatus: base, transportStatus: base, userStatus };
    }
    const cmd = await commandService.getCommandById(deviceId, lastCommandId, { refresh: false });
    if (!cmd) {
      const base = deviceView.online ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE';
      return { syncStatus: base, transportStatus: deviceView.online ? 'PENDING' : 'DEVICE_OFFLINE', userStatus };
    }
    if (cmd.status === 'FAILED') {
      return { syncStatus: 'FAILED', transportStatus: 'FAILED', userStatus };
    }
    if (cmd.status === 'ACKNOWLEDGED') {
      return { syncStatus: 'ACKNOWLEDGED', transportStatus: 'ACKNOWLEDGED', userStatus };
    }
    if (cmd.status === 'DELIVERED') {
      const retrying = (cmd.deliveryCount || 0) > 1;
      const st = retrying ? 'RETRYING' : 'DELIVERED';
      return { syncStatus: st, transportStatus: st, userStatus };
    }
    if (reminderRecord?.displayState === 'EXPIRED') {
      return { syncStatus: 'EXPIRED', transportStatus: 'EXPIRED', userStatus };
    }
    return {
      syncStatus: deviceView.online ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE',
      transportStatus: deviceView.online ? 'PENDING' : 'DEVICE_OFFLINE',
      userStatus
    };
  }

  async function resolveSyncStatus(deviceId, lastCommandId, deviceViewOverride = null, reminderRecord = null) {
    const lifecycle = await resolveLifecycle(deviceId, lastCommandId, deviceViewOverride, reminderRecord);
    return lifecycle.syncStatus;
  }

  async function decorateEvent(ev, deviceViewOverride = null, remindersOverride = null) {
    const deviceView = deviceViewOverride && typeof deviceViewOverride === 'object'
      ? deviceViewOverride
      : { online: Boolean(deviceViewOverride) };
    const deviceOnline = Boolean(deviceView.online);
    let syncStatus = deviceOnline ? 'SAVED_ONLY' : 'DEVICE_OFFLINE';
    let transportStatus = syncStatus;
    let userStatus = 'SCHEDULED';
    if (ev.linkedReminderId) {
      const reminders = Array.isArray(remindersOverride)
        ? remindersOverride
        : await storage.getReminders(ev.deviceId);
      const linked = reminders.find((r) => r.id === ev.linkedReminderId);
      if (linked?.lastCommandId) {
        const lifecycle = await resolveLifecycle(ev.deviceId, linked.lastCommandId, deviceView, linked);
        syncStatus = lifecycle.syncStatus;
        transportStatus = lifecycle.transportStatus;
        userStatus = lifecycle.userStatus;
      } else if (linked) {
        syncStatus = deviceOnline ? 'WAITING_FOR_DEVICE' : 'DEVICE_OFFLINE';
        transportStatus = linked.displayState === 'QUEUED'
          ? (deviceOnline ? 'QUEUED' : 'DEVICE_OFFLINE')
          : (deviceOnline ? 'PENDING' : 'DEVICE_OFFLINE');
        userStatus = resolveUserLifecycleStatus(linked);
      }
    }
    return {
      ...ev,
      syncStatus,
      transportStatus,
      userStatus
    };
  }

  async function decorateReminder(rem, deviceViewOverride = null) {
    const lifecycle = await resolveLifecycle(rem.deviceId, rem.lastCommandId, deviceViewOverride, rem);
    return {
      ...rem,
      syncStatus: lifecycle.syncStatus,
      transportStatus: lifecycle.transportStatus,
      userStatus: lifecycle.userStatus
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
      const targetYear = filters.year ? Number.parseInt(filters.year, 10) : null;
      const endOfTargetMonth = Number.isFinite(targetYear) ? `${targetYear}-${mStr}-31` : null;
      filtered = filtered.filter((e) => {
        if (endOfTargetMonth && e.date > endOfTargetMonth) return false;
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
    const isAlarm = Boolean(input.isAlarm || input.type === 'ALARM');
    const reminderCategory = resolveReminderCategoryFromEvent({ type: input.type, isAlarm });
    const animationPreset = input.animationPreset || resolveDefaultAnimationPreset({
      category: reminderCategory,
      eventType: input.type,
      isAlarm
    });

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
      isAlarm,
      animationPreset,
      linkedReminderId: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await storage.mutateEvents(input.deviceId, (list) => {
      list.push(event);
      return { nextList: list, result: event };
    });

    let createdReminder = null;
    if (input.reminderEnabled) {
      try {
        const sched = computeEventReminderSchedule(event);
        const remMsg = isAlarm && input.description
          ? input.description
          : (input.personName ? `${input.title} (${input.personName})` : (input.description || input.title));
        createdReminder = await createReminder({
          deviceId: input.deviceId,
          title: isAlarm ? `ALARM: ${input.title}`.slice(0, 80) : input.title,
          message: remMsg.slice(0, 127),
          type: mapEventRepeatToReminderType(event),
          startDate: sched.startDate,
          startTime: sched.startTime,
          endDate: null,
          repeatIntervalHours: 1,
          repeatDaysOfWeek: [],
          enabled: true,
          timezone: sched.timezone,
          priority: isAlarm ? 4 : (event.type === 'BIRTHDAY' ? 3 : 2),
          reminderCategory,
          isAlarm,
          animationPreset,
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
          await deleteReminder(input.deviceId, createdReminder.id, { detachEvent: false }).catch((cleanupErr) => {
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
    return decorateEvent(event, deviceView, createdReminder ? [createdReminder] : []);
  }

  async function updateEvent(deviceId, eventId, patch) {
    const existingList = await storage.getEvents(deviceId);
    const current = existingList.find((e) => e.id === eventId);
    if (!current) {
      throw new AppError(404, 'EVENT_NOT_FOUND', `Event not found: ${eventId}`);
    }

    const nextType = patch.type !== undefined ? patch.type : current.type;
    const isAlarm = patch.isAlarm !== undefined ? Boolean(patch.isAlarm || nextType === 'ALARM') : (nextType === 'ALARM' || Boolean(current.isAlarm));
    const reminderCategory = resolveReminderCategoryFromEvent({ type: nextType, isAlarm });
    const animationPreset = patch.animationPreset !== undefined
      ? patch.animationPreset
      : (patch.type !== undefined || patch.isAlarm !== undefined
          ? resolveDefaultAnimationPreset({ category: reminderCategory, eventType: nextType, isAlarm })
          : (current.animationPreset || resolveDefaultAnimationPreset({ category: reminderCategory, eventType: nextType, isAlarm })));

    const merged = {
      ...current,
      ...patch,
      isAlarm,
      animationPreset,
      id: current.id,
      deviceId: current.deviceId,
      updatedAt: new Date().toISOString()
    };

    let createdNewReminder = null;
    if (merged.reminderEnabled) {
      const sched = computeEventReminderSchedule(merged);
      const remMsg = isAlarm && merged.description
        ? merged.description
        : (merged.personName ? `${merged.title} (${merged.personName})` : (merged.description || merged.title));
      const remTitle = isAlarm ? `ALARM: ${merged.title}`.slice(0, 80) : merged.title;
      const remPriority = isAlarm ? 4 : (merged.type === 'BIRTHDAY' ? 3 : 2);
      if (merged.linkedReminderId) {
        try {
          await updateReminder(deviceId, merged.linkedReminderId, {
            title: remTitle,
            message: remMsg.slice(0, 127),
            type: mapEventRepeatToReminderType(merged),
            startDate: sched.startDate,
            startTime: sched.startTime,
            timezone: sched.timezone,
            priority: remPriority,
            reminderCategory,
            isAlarm,
            animationPreset,
            enabled: true
          });
        } catch (err) {
          if (err?.code === 'REMINDER_NOT_FOUND') {
            merged.linkedReminderId = null;
          } else {
            throw err;
          }
        }
      }
      if (!merged.linkedReminderId) {
        createdNewReminder = await createReminder({
          deviceId,
          title: remTitle,
          message: remMsg.slice(0, 127),
          type: mapEventRepeatToReminderType(merged),
          startDate: sched.startDate,
          startTime: sched.startTime,
          endDate: null,
          repeatIntervalHours: 1,
          repeatDaysOfWeek: [],
          enabled: true,
          timezone: sched.timezone,
          priority: remPriority,
          reminderCategory,
          isAlarm,
          animationPreset,
          sourceEventId: merged.id
        });
        merged.linkedReminderId = createdNewReminder.id;
      }
    } else if (merged.linkedReminderId) {
      try {
        await deleteReminder(deviceId, merged.linkedReminderId, { detachEvent: false });
      } catch (err) {
        if (err?.code !== 'REMINDER_NOT_FOUND') {
          throw err;
        }
      }
      merged.linkedReminderId = null;
    }

    try {
      await storage.mutateEvents(deviceId, (list) => {
        const nextList = list.map((e) => (e.id === eventId ? merged : e));
        return { nextList, result: merged };
      });
    } catch (err) {
      if (createdNewReminder?.id) {
        await deleteReminder(deviceId, createdNewReminder.id, { detachEvent: false }).catch((cleanupErr) => {
          logger.warn('Failed to roll back new linked reminder after updateEvent failure', {
            eventId,
            reminderId: createdNewReminder.id,
            deviceId,
            error: cleanupErr.message
          });
        });
      }
      throw err;
    }

    const deviceView = await deviceService.getDeviceStatus(deviceId);
    return decorateEvent(merged, deviceView, createdNewReminder ? [createdNewReminder] : null);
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
      try {
        await deleteReminder(deviceId, removed.linkedReminderId, { detachEvent: false });
      } catch (err) {
        if (err?.code !== 'REMINDER_NOT_FOUND') {
          logger.warn('Failed to delete linked reminder during deleteEvent', {
            eventId,
            reminderId: removed.linkedReminderId,
            deviceId,
            error: err.message
          });
          throw err;
        }
      }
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
    const nowMs = nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const isAlarm = Boolean(input.isAlarm || input.reminderCategory === 'ALARM');
    const reminderCategory = input.reminderCategory || (isAlarm ? 'ALARM' : (input.type === 'YEARLY_BIRTHDAY' ? 'BIRTHDAY' : 'CUSTOM'));
    const animationPreset = input.animationPreset || resolveDefaultAnimationPreset({
      category: reminderCategory,
      isAlarm
    });
    const reminder = normalizeReminderPersistenceFields({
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
      persistentUntilTouch: input.persistentUntilTouch !== undefined ? Boolean(input.persistentUntilTouch) : true,
      priority: Number.isInteger(input.priority) ? input.priority : (isAlarm ? 4 : (input.type === 'YEARLY_BIRTHDAY' ? 3 : 2)),
      displayState: input.displayState || 'IDLE',
      expiresAt: validateOptionalIsoTimestamp(input.expiresAt, 'expiresAt'),
      reminderCategory,
      isAlarm,
      animationPreset,
      dedupeKey: input.dedupeKey || null,
      createdAt: nowIso,
      updatedAt: nowIso
    });

    const nextEpoch = computeNextRunEpochMs(reminder, nowMs, { allowCurrentMinute: true });
    reminder.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;

    await storage.mutateReminders(input.deviceId, (list) => {
      if (reminder.dedupeKey && list.some((r) => (r.dedupeKey || null) === reminder.dedupeKey)) {
        throw new AppError(409, 'DUPLICATE_REMINDER', `Reminder already exists for dedupeKey: ${reminder.dedupeKey}`);
      }
      list.push(reminder);
      return { nextList: list, result: reminder };
    });

    logger.info('Reminder created', {
      reminderId: reminder.id,
      deviceId: reminder.deviceId,
      type: reminder.type,
      priority: reminder.priority,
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

    const nowMs = nowFn();
    const nextCategory = patch.reminderCategory !== undefined
      ? patch.reminderCategory
      : (patch.isAlarm ? 'ALARM' : (current.reminderCategory || 'CUSTOM'));
    const nextIsAlarm = patch.isAlarm !== undefined ? Boolean(patch.isAlarm) : (nextCategory === 'ALARM' || Boolean(current.isAlarm));
    const nextAnim = patch.animationPreset !== undefined
      ? patch.animationPreset
      : (patch.reminderCategory !== undefined || patch.isAlarm !== undefined
          ? resolveDefaultAnimationPreset({ category: nextCategory, isAlarm: nextIsAlarm })
          : current.animationPreset);
    const updated = normalizeReminderPersistenceFields({
      ...current,
      ...patch,
      reminderCategory: nextCategory,
      isAlarm: nextIsAlarm,
      animationPreset: nextAnim,
      id: current.id,
      deviceId: current.deviceId,
      updatedAt: new Date(nowMs).toISOString()
    });

    if (updated.endDate && updated.endDate < updated.startDate) {
      throw new AppError(400, 'VALIDATION_ERROR', 'endDate cannot be earlier than startDate');
    }

    const nextEpoch = computeNextRunEpochMs(updated, nowMs, { allowCurrentMinute: true });
    updated.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;

    const scheduleChanged =
      (patch.startDate !== undefined && patch.startDate !== current.startDate) ||
      (patch.startTime !== undefined && patch.startTime !== current.startTime) ||
      (patch.type !== undefined && patch.type !== current.type);
    if (scheduleChanged && patch.displayState === undefined && ['DISMISSED', 'EXPIRED'].includes(updated.displayState)) {
      const nextSlotKey = nextEpoch !== null
        ? getZonedParts(new Date(nextEpoch), updated.timezone || config.defaultTimezone || 'Asia/Kolkata').slotKey
        : null;
      if (nextSlotKey && nextSlotKey !== updated.lastSlotKey) {
        updated.displayState = 'IDLE';
        updated.displayedAt = null;
        updated.dismissedAt = null;
        updated.dismissSource = null;
        updated.snoozeUntil = null;
      }
    }

    await storage.mutateReminders(deviceId, (list) => {
      const nextList = list.map((r) => (r.id === reminderId ? updated : r));
      return { nextList, result: updated };
    });

    return decorateReminder(updated);
  }

  async function deleteReminder(deviceId, reminderId, { detachEvent = true } = {}) {
    const removed = await storage.mutateReminders(deviceId, (list) => {
      const target = list.find((r) => r.id === reminderId) || null;
      const nextList = list.filter((r) => r.id !== reminderId);
      return { nextList, result: target };
    });

    if (!removed) {
      throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
    }

    if (detachEvent) {
      const detachedAt = new Date().toISOString();
      await storage.mutateEvents(deviceId, (list) => {
        let changed = false;
        const nextList = list.map((ev) => {
          if (ev.id === removed.sourceEventId || ev.linkedReminderId === reminderId) {
            changed = true;
            return {
              ...ev,
              linkedReminderId: null,
              reminderEnabled: false,
              updatedAt: detachedAt
            };
          }
          return ev;
        });
        return { nextList: changed ? nextList : list, result: null };
      }).catch((err) => {
        logger.warn('Failed to detach deleted reminder from parent calendar event', {
          reminderId,
          sourceEventId: removed.sourceEventId || null,
          deviceId,
          error: err.message
        });
      });
    }

    logger.info('Reminder deleted', { reminderId, deviceId });
    return removed;
  }

  async function runSchedulerTick(nowMs = Date.now()) {
    if (tickRunning) return { triggered: [] };
    tickRunning = true;
    const triggered = [];

    try {
      if (reminderQueueService && typeof reminderQueueService.processDueSnoozesAndExpiries === 'function') {
        await reminderQueueService.processDueSnoozesAndExpiries(nowMs);
      }

      const deviceIds = await storage.listReminderDeviceIds();
      for (const deviceId of deviceIds) {
        try {
          const dueEntries = await storage.mutateReminders(deviceId, (list) => {
            const fired = [];
            let workingList = list.map(normalizeReminderPersistenceFields);

            for (let i = 0; i < workingList.length; i += 1) {
              const rem = workingList[i];
              if (rem.expiresAt && Number.isFinite(Date.parse(rem.expiresAt)) && nowMs >= Date.parse(rem.expiresAt)) {
                if (rem.displayState !== 'EXPIRED' && rem.displayState !== 'DISMISSED') {
                  workingList[i] = {
                    ...rem,
                    displayState: 'EXPIRED',
                    enabled: false,
                    nextRunAt: null,
                    snoozeUntil: null,
                    updatedAt: new Date(nowMs).toISOString()
                  };
                }
                continue;
              }
              if (!rem.enabled || !rem.nextRunAt) continue;
              const dueEpoch = Date.parse(rem.nextRunAt);
              if (!Number.isFinite(dueEpoch) || nowMs < dueEpoch) continue;

              const tz = rem.timezone || config.defaultTimezone || 'Asia/Kolkata';
              const slotKey = getZonedParts(new Date(dueEpoch), tz).slotKey;
              if (rem.lastSlotKey === slotKey || rem.lastDismissedSlot === slotKey) {
                // Already triggered or dismissed for this exact slot (restart duplicate guard)
                const recEpoch = computeNextRunEpochMs(rem, dueEpoch + 1000, { allowCurrentMinute: false });
                workingList[i] = {
                  ...rem,
                  nextRunAt: recEpoch !== null ? new Date(recEpoch).toISOString() : null,
                  enabled: rem.type === 'ONE_TIME' ? false : (recEpoch !== null ? rem.enabled : false)
                };
                continue;
              }

              // Enforce bounded active device queue (max 8) before admitting persistent reminder
              if (rem.persistentUntilTouch !== false) {
                try {
                  const capRes = enforceQueueCapacity(workingList, rem.id, rem.priority ?? 2);
                  workingList = capRes.nextList;
                  if (capRes.demotedReminder) {
                    logger.warn('Demoted lower-priority QUEUED reminder to IDLE due to queue limit (8)', {
                      deviceId,
                      demotedReminderId: capRes.demotedReminder.id,
                      incomingReminderId: rem.id
                    });
                  }
                } catch (capErr) {
                  if (capErr?.code === 'REMINDER_QUEUE_FULL') {
                    logger.warn('Deferred due reminder; active device queue is full (max 8)', {
                      deviceId,
                      reminderId: rem.id,
                      priority: rem.priority ?? 2
                    });
                    continue;
                  }
                  throw capErr;
                }
              }

              const prevSnapshot = structuredClone(workingList[i]);
              const incremented = {
                ...workingList[i],
                triggerCount: (workingList[i].triggerCount || 0) + 1,
                lastTriggeredAt: new Date(nowMs).toISOString(),
                lastSlotKey: slotKey,
                displayState: 'QUEUED',
                displayedAt: null,
                dismissedAt: null,
                dismissSource: null,
                snoozeUntil: null,
                updatedAt: new Date(nowMs).toISOString()
              };

              const nextEpoch = computeNextRunEpochMs(incremented, Math.max(nowMs, dueEpoch), {
                allowCurrentMinute: false
              });
              incremented.nextRunAt = nextEpoch !== null ? new Date(nextEpoch).toISOString() : null;
              if (incremented.type === 'ONE_TIME' || nextEpoch === null) {
                incremented.enabled = false;
              }

              workingList[i] = incremented;
              fired.push({ prevSnapshot, reminder: incremented });
            }

            return { nextList: workingList, result: fired };
          });

          for (const { prevSnapshot, reminder: rem } of dueEntries) {
            let cmd = null;
            try {
              cmd = await commandService.createCommand({
                deviceId,
                type: 'CUSTOM_TEXT',
                payload: {
                  title: String(rem.title || '').trim().slice(0, 23) || 'CHITTI',
                  text: String(rem.message || '').trim().slice(0, 127) || String(rem.title || 'Reminder').trim().slice(0, 127),
                  durationMs: 8000,
                  wakeIfSleeping: true
                }
              });
            } catch (cmdErr) {
              logger.error('Failed to queue reminder command; rolling back trigger state', {
                reminderId: rem.id,
                deviceId,
                error: cmdErr.message
              });
              await storage.mutateReminders(deviceId, (list) => ({
                nextList: list.map((r) => (r.id === rem.id ? prevSnapshot : r)),
                result: null
              })).catch((rbErr) => {
                logger.warn('Failed to restore reminder state after command queue error', {
                  reminderId: rem.id,
                  deviceId,
                  error: rbErr.message
                });
              });
              continue;
            }

            try {
              await storage.mutateReminders(deviceId, (list) => ({
                nextList: list.map((r) => (r.id === rem.id ? { ...r, lastCommandId: cmd.id } : r)),
                result: null
              }));
            } catch (linkErr) {
              logger.warn('Reminder command queued, but failed updating lastCommandId', {
                reminderId: rem.id,
                commandId: cmd.id,
                deviceId,
                error: linkErr.message
              });
            }

            try {
              await storage.appendReminderLog(deviceId, {
                id: crypto.randomUUID(),
                reminderId: rem.id,
                title: rem.title,
                commandId: cmd.id,
                slotKey: rem.lastSlotKey,
                triggeredAt: rem.lastTriggeredAt
              });
            } catch (logErr) {
              logger.warn('Reminder command queued, but failed appending reminder log', {
                reminderId: rem.id,
                commandId: cmd.id,
                deviceId,
                error: logErr.message
              });
            }

            logger.info('Scheduled reminder queued for device', {
              reminderId: rem.id,
              commandId: cmd.id,
              deviceId,
              slotKey: rem.lastSlotKey
            });

            triggered.push({ reminderId: rem.id, commandId: cmd.id, deviceId });
          }
        } catch (devErr) {
          logger.error('Reminder scheduler failed for device', {
            deviceId,
            error: devErr.message
          });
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

  async function getCompactOccasionReminders(deviceId, { maxItems = 4, activeReminderIds = [] } = {}) {
    const tz = config.defaultTimezone || 'Asia/Kolkata';
    const todayStr = getZonedParts(new Date(nowFn()), tz).dateStr;
    const { calendarEvents = [], reminders = [] } = await storage.getSchedules(deviceId);
    const activeSet = new Set(Array.isArray(activeReminderIds) ? activeReminderIds : []);
    const remById = new Map(reminders.map((r) => [r.id, r]));

    const OCCASION_TYPES = new Set(['BIRTHDAY', 'ANNIVERSARY', 'WEDDING', 'FESTIVAL', 'SPECIAL_OCCASION']);
    const matching = [];

    for (const ev of calendarEvents) {
      if (!ev || ev.enabled === false || ev.reminderEnabled === false) continue;
      if (!OCCASION_TYPES.has(ev.type) && ev.repeat !== 'YEARLY') continue;
      if (!doesCalendarEventMatchDate(ev, todayStr)) continue;

      if (ev.linkedReminderId) {
        if (activeSet.has(ev.linkedReminderId)) continue;
        const linked = remById.get(ev.linkedReminderId);
        if (linked) {
          if (linked.type !== 'ONE_TIME' && linked.enabled === false) continue;
          if (linked.displayState === 'DISMISSED' && linked.lastDismissedSlot && linked.lastDismissedSlot.startsWith(todayStr)) {
            continue;
          }
        }
      }

      matching.push(ev);
    }

    matching.sort((a, b) => {
      const aBday = a.type === 'BIRTHDAY' ? 0 : 1;
      const bBday = b.type === 'BIRTHDAY' ? 0 : 1;
      if (aBday !== bBday) return aBday - bBday;
      const tCmp = String(a.time || '09:00').localeCompare(String(b.time || '09:00'));
      if (tCmp !== 0) return tCmp;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    const capped = matching.slice(0, Math.max(1, Math.min(8, maxItems)));
    return capped.map((ev) => {
      const isBday = ev.type === 'BIRTHDAY';
      const detailCat = resolveReminderCategoryFromEvent({ type: ev.type, isAlarm: Boolean(ev.isAlarm) });
      const anim = ev.animationPreset || resolveDefaultAnimationPreset({ category: detailCat, eventType: ev.type });
      const title = isBday
        ? 'Happy Birthday!'
        : (String(ev.title || 'Special Day').trim().slice(0, 23) || 'Special Day');
      let message;
      if (isBday) {
        const who = String(ev.personName || '').trim();
        message = who
          ? `Today is ${who}'s birthday!`
          : (String(ev.title || 'Happy Birthday!').trim());
      } else {
        const who = String(ev.personName || '').trim();
        const base = String(ev.title || 'Special Day').trim();
        message = who ? `${base} (${who})` : base;
      }

      return {
        id: String(ev.id).slice(0, 47),
        category: isBday ? 'BIRTHDAY' : 'OCCASION',
        eventType: ev.type,
        anim,
        time: ev.time || null,
        title,
        message: message.slice(0, 127),
        priority: isBday ? 3 : 2,
        slot: todayStr,
        persistent: true
      };
    });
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
    getScheduleSnapshot,
    getCompactOccasionReminders
  };
}

module.exports = {
  getZonedParts,
  zonedDateTimeToEpochMs,
  computeNextRunEpochMs,
  doesCalendarEventMatchDate,
  createScheduleService
};
