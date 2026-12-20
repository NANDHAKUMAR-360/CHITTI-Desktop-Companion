const crypto = require('crypto');
const {
  AppError,
  isPlainObject,
  VALID_REMINDER_CATEGORIES,
  VALID_ANIMATION_PRESETS,
  resolveDefaultAnimationPreset
} = require('../utils/validators');

function validateOptionalInt(value, field, min, max, defaultValue) {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function validateOptionalBool(value, field, defaultValue) {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a boolean`);
  }
  return value;
}

function validateOptionalString(value, field, maxLen, defaultValue = undefined) {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must not exceed ${maxLen} characters`);
  }
  return trimmed;
}

const VALID_REMINDER_DISPLAY_STATES = ['IDLE', 'QUEUED', 'DISPLAYED', 'DISMISSED', 'SNOOZED', 'EXPIRED'];
const VALID_DISMISS_SOURCES = ['TOUCH', 'DASHBOARD', 'AUTO_EXPIRED'];
const MAX_ACTIVE_DEVICE_QUEUE = 8;
const ACTIVE_QUEUE_STATES = new Set(['QUEUED', 'DISPLAYED']);
const MAX_PERSISTED_WATER_OPS = 64;

const ALLOWED_DISPLAY_TRANSITIONS = Object.freeze({
  IDLE: new Set(['QUEUED', 'EXPIRED']),
  QUEUED: new Set(['IDLE', 'DISPLAYED', 'DISMISSED', 'SNOOZED', 'EXPIRED']),
  DISPLAYED: new Set(['DISMISSED', 'SNOOZED', 'EXPIRED', 'QUEUED']),
  SNOOZED: new Set(['QUEUED', 'DISMISSED', 'EXPIRED']),
  DISMISSED: new Set(['QUEUED']),
  EXPIRED: new Set(['QUEUED'])
});

const DEFAULT_HYDRATION_CONFIG = Object.freeze({
  waterGoal: 8,
  waterIntervalMinutes: 60,
  waterStartHour: 9,
  waterEndHour: 21,
  waterReminderEnabled: true,
  persistentUntilTouch: true
});

function validateReminderDisplayState(raw, defaultValue = 'IDLE') {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'displayState must be a string');
  }
  const normalized = raw.trim().toUpperCase();
  if (!VALID_REMINDER_DISPLAY_STATES.includes(normalized)) {
    throw new AppError(
      400,
      'INVALID_DISPLAY_STATE',
      `displayState must be one of: ${VALID_REMINDER_DISPLAY_STATES.join(', ')}`
    );
  }
  return normalized;
}

function validateDismissSource(raw, { required = true, defaultValue = null } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return defaultValue;
    throw new AppError(400, 'VALIDATION_ERROR', 'dismissSource is required');
  }
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'dismissSource must be a string');
  }
  const normalized = raw.trim().toUpperCase();
  if (!VALID_DISMISS_SOURCES.includes(normalized)) {
    throw new AppError(
      400,
      'INVALID_DISMISS_SOURCE',
      `dismissSource must be one of: ${VALID_DISMISS_SOURCES.join(', ')}`
    );
  }
  return normalized;
}

function validateReminderPriority(raw, defaultValue = 2) {
  return validateOptionalInt(raw, 'priority', 1, 4, defaultValue);
}

function validateReminderCategory(raw, defaultValue = 'CUSTOM') {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'reminderCategory must be a string');
  }
  const normalized = raw.trim().toUpperCase();
  if (!VALID_REMINDER_CATEGORIES.includes(normalized)) {
    throw new AppError(
      400,
      'INVALID_REMINDER_CATEGORY',
      `reminderCategory must be one of: ${VALID_REMINDER_CATEGORIES.join(', ')}`
    );
  }
  return normalized;
}

function validateIsoDateOnly(raw, field, required = false) {
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return null;
    throw new AppError(400, 'VALIDATION_ERROR', `${field} is required (YYYY-MM-DD)`);
  }
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must match YYYY-MM-DD`);
  }
  const str = raw.trim();
  const [y, m, d] = str.split('-').map((n) => Number.parseInt(n, 10));
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new AppError(400, 'INVALID_DATE', `${field} is not a valid calendar date`);
  }
  return str;
}

function validateOptionalIsoTimestamp(raw, field) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !Number.isFinite(Date.parse(raw))) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a valid ISO-8601 timestamp`);
  }
  return new Date(raw).toISOString();
}

function normalizeReminderPersistenceFields(rem) {
  const reminderCategory = rem.reminderCategory || (rem.isAlarm ? 'ALARM' : 'CUSTOM');
  const isAlarm = rem.isAlarm !== undefined ? Boolean(rem.isAlarm) : reminderCategory === 'ALARM';
  const animationPreset = VALID_ANIMATION_PRESETS.includes(rem.animationPreset)
    ? rem.animationPreset
    : resolveDefaultAnimationPreset({ category: reminderCategory, isAlarm });
  return {
    ...rem,
    persistentUntilTouch: rem.persistentUntilTouch !== undefined ? Boolean(rem.persistentUntilTouch) : true,
    priority: Number.isInteger(rem.priority) ? rem.priority : 2,
    displayState: rem.displayState || 'IDLE',
    displayedAt: rem.displayedAt || null,
    dismissedAt: rem.dismissedAt || null,
    dismissSource: rem.dismissSource || null,
    lastDismissedSlot: rem.lastDismissedSlot || null,
    snoozeUntil: rem.snoozeUntil || null,
    expiresAt: rem.expiresAt || null,
    reminderCategory,
    isAlarm,
    animationPreset,
    dedupeKey: rem.dedupeKey || null
  };
}

function sortQueuedReminders(list) {
  return [...list]
    .map(normalizeReminderPersistenceFields)
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      const aRun = a.nextRunAt || a.displayedAt || a.createdAt || '9999';
      const bRun = b.nextRunAt || b.displayedAt || b.createdAt || '9999';
      const runCmp = aRun.localeCompare(bRun);
      if (runCmp !== 0) return runCmp;
      const createdCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (createdCmp !== 0) return createdCmp;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
}

function buildActiveReminderSummary(list) {
  const normalized = (Array.isArray(list) ? list : []).map(normalizeReminderPersistenceFields);
  const displayed = sortQueuedReminders(normalized.filter((r) => r.displayState === 'DISPLAYED'));
  const queued = sortQueuedReminders(normalized.filter((r) => r.displayState === 'QUEUED'));
  const snoozed = sortQueuedReminders(normalized.filter((r) => r.displayState === 'SNOOZED'));
  return {
    active: displayed[0] || null,
    displayed,
    queued,
    snoozed
  };
}

function enforceQueueCapacity(list, candidateId, incomingPriority, { excludeDisplayed = true } = {}) {
  const active = list
    .map(normalizeReminderPersistenceFields)
    .filter((r) => ACTIVE_QUEUE_STATES.has(r.displayState) && r.id !== candidateId);

  if (active.length < MAX_ACTIVE_DEVICE_QUEUE) {
    return { nextList: list, demotedReminder: null };
  }

  // Only consider lower-priority QUEUED reminders for safe demotion to IDLE (never delete, never preempt DISPLAYED)
  const demotable = active
    .filter((r) => (excludeDisplayed ? r.displayState === 'QUEUED' : true) && r.priority < incomingPriority)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  if (demotable.length === 0) {
    throw new AppError(
      409,
      'REMINDER_QUEUE_FULL',
      `Active reminder queue is full (max ${MAX_ACTIVE_DEVICE_QUEUE}); dismiss an active reminder first`
    );
  }

  const targetDemote = demotable[0];
  const nowIso = new Date().toISOString();
  const nextList = list.map((r) => {
    if (r.id !== targetDemote.id) return r;
    return {
      ...normalizeReminderPersistenceFields(r),
      displayState: 'IDLE',
      updatedAt: nowIso
    };
  });

  return {
    nextList,
    demotedReminder: { ...targetDemote, displayState: 'IDLE', updatedAt: nowIso }
  };
}

function applyCreatePersistentReminder(list, deviceId, input, { onDuplicate = 'reject', nowIso = new Date().toISOString() } = {}) {
  if (!isPlainObject(input)) {
    throw new AppError(400, 'INVALID_BODY', 'Reminder record must be an object');
  }
  const title = validateOptionalString(input.title, 'title', 80);
  const message = validateOptionalString(input.message, 'message', 127);
  if (!title) throw new AppError(400, 'VALIDATION_ERROR', 'title is required');
  if (!message) throw new AppError(400, 'VALIDATION_ERROR', 'message is required');

  const id = input.id ? String(input.id).trim() : crypto.randomUUID();
  const dedupeKey = input.dedupeKey ? validateOptionalString(input.dedupeKey, 'dedupeKey', 160) : null;

  const existingById = list.find((r) => r.id === id);
  if (existingById) {
    if (onDuplicate === 'return_existing') {
      return { nextList: list, result: normalizeReminderPersistenceFields(existingById) };
    }
    throw new AppError(409, 'DUPLICATE_REMINDER', `Reminder already exists with id: ${id}`);
  }

  if (dedupeKey) {
    const existingByDedupe = list.find((r) => (r.dedupeKey || null) === dedupeKey);
    if (existingByDedupe) {
      if (onDuplicate === 'return_existing') {
        return { nextList: list, result: normalizeReminderPersistenceFields(existingByDedupe) };
      }
      throw new AppError(409, 'DUPLICATE_REMINDER', `Reminder already exists for dedupeKey: ${dedupeKey}`);
    }
  }

  const record = normalizeReminderPersistenceFields({
    id,
    deviceId,
    title,
    message,
    type: input.type || 'ONE_TIME',
    startDate: validateIsoDateOnly(input.startDate, 'startDate', true),
    startTime: input.startTime || '09:00',
    endDate: input.endDate ? validateIsoDateOnly(input.endDate, 'endDate', false) : null,
    repeatIntervalHours: validateOptionalInt(input.repeatIntervalHours, 'repeatIntervalHours', 1, 168, 1),
    repeatDaysOfWeek: Array.isArray(input.repeatDaysOfWeek) ? [...new Set(input.repeatDaysOfWeek)] : [],
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : true,
    timezone: input.timezone || 'Asia/Kolkata',
    sourceEventId: input.sourceEventId || null,
    triggerCount: validateOptionalInt(input.triggerCount, 'triggerCount', 0, 1000000, 0),
    lastTriggeredAt: input.lastTriggeredAt || null,
    lastSlotKey: input.lastSlotKey || null,
    lastCommandId: input.lastCommandId || null,
    nextRunAt: input.nextRunAt || null,
    persistentUntilTouch: validateOptionalBool(input.persistentUntilTouch, 'persistentUntilTouch', true),
    priority: validateReminderPriority(input.priority, 2),
    displayState: validateReminderDisplayState(input.displayState, 'IDLE'),
    displayedAt: input.displayedAt || null,
    dismissedAt: input.dismissedAt || null,
    dismissSource: input.dismissSource ? validateDismissSource(input.dismissSource, { required: false }) : null,
    lastDismissedSlot: input.lastDismissedSlot || null,
    snoozeUntil: input.snoozeUntil || null,
    expiresAt: validateOptionalIsoTimestamp(input.expiresAt, 'expiresAt'),
    reminderCategory: validateReminderCategory(input.reminderCategory, input.isAlarm ? 'ALARM' : 'CUSTOM'),
    isAlarm: validateOptionalBool(input.isAlarm, 'isAlarm', input.reminderCategory === 'ALARM'),
    animationPreset: VALID_ANIMATION_PRESETS.includes(input.animationPreset)
      ? input.animationPreset
      : resolveDefaultAnimationPreset({ category: input.reminderCategory, isAlarm: Boolean(input.isAlarm) }),
    dedupeKey,
    createdAt: input.createdAt || nowIso,
    updatedAt: input.updatedAt || nowIso
  });

  if (record.endDate && record.endDate < record.startDate) {
    throw new AppError(400, 'VALIDATION_ERROR', 'endDate cannot be earlier than startDate');
  }

  let workingList = list;
  if (ACTIVE_QUEUE_STATES.has(record.displayState)) {
    const capRes = enforceQueueCapacity(workingList, record.id, record.priority);
    workingList = capRes.nextList;
  }

  return {
    nextList: [...workingList, record],
    result: record
  };
}

function applyUpdateReminderDisplayState(
  list,
  reminderId,
  {
    displayState,
    displayedAt = null,
    snoozeUntil = null,
    slotKey = null,
    forceRequeue = false,
    updatedAt = new Date().toISOString()
  }
) {
  const nextState = validateReminderDisplayState(displayState, null);
  if (!nextState) {
    throw new AppError(400, 'VALIDATION_ERROR', 'displayState is required');
  }

  const idx = list.findIndex((r) => r.id === reminderId);
  if (idx < 0) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
  }

  const current = normalizeReminderPersistenceFields(list[idx]);
  if (current.displayState === nextState) {
    if (nextState === 'DISPLAYED' || nextState === 'QUEUED' || nextState === 'SNOOZED') {
      return { nextList: list, result: current, deduplicated: true };
    }
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Reminder ${reminderId} is already in terminal state ${nextState}`
    );
  }

  const allowed = ALLOWED_DISPLAY_TRANSITIONS[current.displayState];
  if (!allowed || !allowed.has(nextState)) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Invalid displayState transition from ${current.displayState} to ${nextState}`
    );
  }

  if ((current.displayState === 'DISMISSED' || current.displayState === 'EXPIRED') && nextState === 'QUEUED') {
    const isNewSlot = Boolean(slotKey && slotKey !== current.lastDismissedSlot);
    if (!forceRequeue && !isNewSlot) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot requeue ${current.displayState} reminder without a newer recurrence slot`
      );
    }
  }

  let workingList = [...list];
  if (nextState === 'QUEUED' && !ACTIVE_QUEUE_STATES.has(current.displayState)) {
    const capRes = enforceQueueCapacity(workingList, current.id, current.priority);
    workingList = capRes.nextList;
  }

  const updated = {
    ...current,
    displayState: nextState,
    displayedAt: nextState === 'DISPLAYED' ? (displayedAt || current.displayedAt || updatedAt) : (nextState === 'QUEUED' ? null : current.displayedAt),
    snoozeUntil: nextState === 'SNOOZED' ? (snoozeUntil || current.snoozeUntil) : null,
    ...(nextState === 'QUEUED' ? { dismissedAt: null, dismissSource: null } : {}),
    updatedAt
  };

  const nextIdx = workingList.findIndex((r) => r.id === reminderId);
  workingList[nextIdx] = updated;
  return { nextList: workingList, result: updated, deduplicated: false };
}

function applyRecordReminderDismissal(
  list,
  reminderId,
  {
    dismissSource = 'TOUCH',
    dismissedAt = new Date().toISOString(),
    slotKey = null,
    allowStaleNoop = false
  } = {}
) {
  const normalizedSource = validateDismissSource(dismissSource, { required: true });
  const idx = list.findIndex((r) => r.id === reminderId);
  if (idx < 0) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
  }

  const current = normalizeReminderPersistenceFields(list[idx]);

  // Reject stale dismissal targeting an older slot than the currently active instance
  if (slotKey && current.lastSlotKey && slotKey !== current.lastSlotKey) {
    if (allowStaleNoop) {
      return { nextList: list, result: current, deduplicated: false, stale: true };
    }
    throw new AppError(
      409,
      'STALE_DISMISSAL_ACK',
      `Stale dismissal slot ${slotKey} does not match current active slot ${current.lastSlotKey}`
    );
  }

  if (current.displayState === 'DISMISSED') {
    if (slotKey && current.lastDismissedSlot && slotKey !== current.lastDismissedSlot) {
      if (allowStaleNoop) {
        return { nextList: list, result: current, deduplicated: false, stale: true };
      }
      throw new AppError(
        409,
        'STALE_DISMISSAL_ACK',
        `Stale dismissal slot ${slotKey} does not match dismissed slot ${current.lastDismissedSlot}`
      );
    }
    return { nextList: list, result: current, deduplicated: true, stale: false };
  }

  if (current.displayState === 'EXPIRED' || current.displayState === 'IDLE') {
    if (allowStaleNoop) {
      return { nextList: list, result: current, deduplicated: false, stale: true };
    }
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot dismiss reminder in ${current.displayState} state`
    );
  }

  const effectiveSlot = slotKey || current.lastSlotKey || null;
  const updated = {
    ...current,
    displayState: 'DISMISSED',
    dismissedAt,
    dismissSource: normalizedSource,
    lastDismissedSlot: effectiveSlot,
    snoozeUntil: null,
    enabled: current.type === 'ONE_TIME' ? false : current.enabled,
    updatedAt: dismissedAt
  };

  const nextList = [...list];
  nextList[idx] = updated;
  return { nextList, result: updated, deduplicated: false, stale: false };
}

function applySnoozeReminder(
  list,
  reminderId,
  { snoozeUntil, updatedAt = new Date().toISOString() }
) {
  if (!snoozeUntil || typeof snoozeUntil !== 'string' || !Number.isFinite(Date.parse(snoozeUntil))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'snoozeUntil must be a valid ISO-8601 timestamp');
  }
  const idx = list.findIndex((r) => r.id === reminderId);
  if (idx < 0) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
  }

  const current = normalizeReminderPersistenceFields(list[idx]);
  if (!['QUEUED', 'DISPLAYED', 'SNOOZED'].includes(current.displayState)) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot snooze reminder in ${current.displayState} state`
    );
  }

  const updated = {
    ...current,
    displayState: 'SNOOZED',
    snoozeUntil: new Date(snoozeUntil).toISOString(),
    enabled: true,
    updatedAt
  };

  const nextList = [...list];
  nextList[idx] = updated;
  return { nextList, result: updated };
}

function applyExpireReminder(
  list,
  reminderId,
  { updatedAt = new Date().toISOString() } = {}
) {
  const idx = list.findIndex((r) => r.id === reminderId);
  if (idx < 0) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', `Reminder not found: ${reminderId}`);
  }

  const current = normalizeReminderPersistenceFields(list[idx]);
  if (current.displayState === 'EXPIRED') {
    return { nextList: list, result: current, deduplicated: true };
  }
  if (!['IDLE', 'QUEUED', 'DISPLAYED', 'SNOOZED'].includes(current.displayState)) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot expire reminder in ${current.displayState} state`
    );
  }

  const updated = {
    ...current,
    displayState: 'EXPIRED',
    snoozeUntil: null,
    enabled: current.type === 'ONE_TIME' ? false : current.enabled,
    updatedAt
  };

  const nextList = [...list];
  nextList[idx] = updated;
  return { nextList, result: updated, deduplicated: false };
}

function applyHydrationConfigUpdate(current, deviceId, patch, nowIso = new Date().toISOString()) {
  if (!isPlainObject(patch)) {
    throw new AppError(400, 'INVALID_BODY', 'Hydration configuration must be an object');
  }

  const base = current || {
    deviceId,
    ...DEFAULT_HYDRATION_CONFIG,
    waterCount: 0,
    waterDate: null,
    lastReminderSlot: null,
    lastLoggedAt: null,
    processedOpIds: []
  };

  const waterGoal = patch.waterGoal !== undefined
    ? validateOptionalInt(patch.waterGoal, 'waterGoal', 1, 50)
    : base.waterGoal;
  const waterIntervalMinutes = patch.waterIntervalMinutes !== undefined
    ? validateOptionalInt(patch.waterIntervalMinutes, 'waterIntervalMinutes', 15, 720)
    : base.waterIntervalMinutes;
  const waterStartHour = patch.waterStartHour !== undefined
    ? validateOptionalInt(patch.waterStartHour, 'waterStartHour', 0, 23)
    : base.waterStartHour;
  const waterEndHour = patch.waterEndHour !== undefined
    ? validateOptionalInt(patch.waterEndHour, 'waterEndHour', 0, 23)
    : base.waterEndHour;

  if (waterEndHour < waterStartHour) {
    throw new AppError(400, 'VALIDATION_ERROR', 'waterEndHour must be greater than or equal to waterStartHour');
  }

  const waterReminderEnabled = patch.waterReminderEnabled !== undefined
    ? validateOptionalBool(patch.waterReminderEnabled, 'waterReminderEnabled')
    : base.waterReminderEnabled;
  const persistentUntilTouch = patch.persistentUntilTouch !== undefined
    ? validateOptionalBool(patch.persistentUntilTouch, 'persistentUntilTouch')
    : base.persistentUntilTouch;
  const lastReminderSlot = patch.lastReminderSlot !== undefined
    ? validateOptionalString(patch.lastReminderSlot, 'lastReminderSlot', 64, null)
    : (base.lastReminderSlot || null);

  return {
    deviceId,
    waterGoal,
    waterIntervalMinutes,
    waterStartHour,
    waterEndHour,
    waterCount: base.waterCount ?? 0,
    waterDate: base.waterDate || null,
    waterReminderEnabled: Boolean(waterReminderEnabled),
    persistentUntilTouch: Boolean(persistentUntilTouch),
    lastReminderSlot,
    lastLoggedAt: base.lastLoggedAt || null,
    processedOpIds: Array.isArray(base.processedOpIds) ? base.processedOpIds.slice(-MAX_PERSISTED_WATER_OPS) : [],
    updatedAt: nowIso
  };
}

function applyDailyWaterIntakeUpdate(current, deviceId, patch, nowIso = new Date().toISOString()) {
  if (!isPlainObject(patch)) {
    throw new AppError(400, 'INVALID_BODY', 'Water intake update must be an object');
  }

  const base = current || {
    deviceId,
    ...DEFAULT_HYDRATION_CONFIG,
    waterCount: 0,
    waterDate: null,
    lastReminderSlot: null,
    lastLoggedAt: null,
    processedOpIds: []
  };

  const existingOps = Array.isArray(base.processedOpIds)
    ? base.processedOpIds.filter((e) => e && typeof e.opId === 'string' && e.opId)
    : [];
  const targetDate = validateIsoDateOnly(patch.waterDate, 'waterDate', true);
  const opId = typeof patch.opId === 'string' && patch.opId.trim() ? patch.opId.trim() : null;

  if (opId && existingOps.some((e) => e.opId === opId)) {
    return {
      ...base,
      deviceId,
      processedOpIds: existingOps.slice(-MAX_PERSISTED_WATER_OPS),
      _deduplicatedOp: true
    };
  }

  const sameDay = base.waterDate === targetDate;
  const startingCount = sameDay ? (base.waterCount || 0) : 0;

  let nextCount;
  if (patch.waterCount !== undefined) {
    nextCount = validateOptionalInt(patch.waterCount, 'waterCount', 0, 100);
  } else if (patch.incrementBy !== undefined) {
    const delta = validateOptionalInt(patch.incrementBy, 'incrementBy', -20, 20);
    nextCount = Math.max(0, Math.min(100, startingCount + delta));
  } else {
    nextCount = Math.min(100, startingCount + 1);
  }

  const waterGoal = patch.waterGoal !== undefined
    ? validateOptionalInt(patch.waterGoal, 'waterGoal', 1, 50)
    : base.waterGoal;

  const nextOps = opId
    ? [...existingOps, { opId, waterDate: targetDate, recordedAt: nowIso }].slice(-MAX_PERSISTED_WATER_OPS)
    : existingOps.slice(-MAX_PERSISTED_WATER_OPS);

  return {
    ...base,
    deviceId,
    waterGoal,
    waterCount: nextCount,
    waterDate: targetDate,
    lastLoggedAt: patch.lastLoggedAt || nowIso,
    processedOpIds: nextOps,
    updatedAt: nowIso,
    _deduplicatedOp: false
  };
}

module.exports = {
  VALID_REMINDER_DISPLAY_STATES,
  VALID_DISMISS_SOURCES,
  VALID_REMINDER_CATEGORIES,
  MAX_ACTIVE_DEVICE_QUEUE,
  ACTIVE_QUEUE_STATES,
  MAX_PERSISTED_WATER_OPS,
  DEFAULT_HYDRATION_CONFIG,
  validateReminderDisplayState,
  validateDismissSource,
  validateReminderPriority,
  validateReminderCategory,
  validateIsoDateOnly,
  validateOptionalIsoTimestamp,
  normalizeReminderPersistenceFields,
  sortQueuedReminders,
  buildActiveReminderSummary,
  enforceQueueCapacity,
  applyCreatePersistentReminder,
  applyUpdateReminderDisplayState,
  applyRecordReminderDismissal,
  applySnoozeReminder,
  applyExpireReminder,
  applyHydrationConfigUpdate,
  applyDailyWaterIntakeUpdate
};
