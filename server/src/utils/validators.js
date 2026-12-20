const VALID_EMOTIONS = [
  'NEUTRAL',
  'HAPPY',
  'SAD',
  'ANGRY',
  'SLEEPY',
  'SURPRISED',
  'CURIOUS',
  'CONFUSED',
  'EXCITED',
  'LOVE',
  'DIZZY'
];

const VALID_PAGES = [
  'FACE',
  'CLOCK',
  'WEATHER',
  'TODAY',
  'WATER',
  'WATERLOG',
  'CUSTOM_TEXT'
];

const VALID_COMMAND_TYPES = [
  'EMOTION',
  'CUSTOM_TEXT',
  'WAKE',
  'SLEEP',
  'LOG_WATER',
  'PAGE',
  'WEATHER_REFRESH'
];

const VALID_EVENT_TYPES = [
  'BIRTHDAY',
  'ANNIVERSARY',
  'WEDDING',
  'FESTIVAL',
  'SPECIAL_OCCASION',
  'ALARM',
  'PERSONAL',
  'CUSTOM'
];

const VALID_EVENT_REPEATS = ['NONE', 'DAILY', 'WEEKLY', 'YEARLY'];

const VALID_REMINDER_TYPES = [
  'ONE_TIME',
  'HOURLY',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY_BIRTHDAY',
  'CUSTOM'
];

const VALID_REMINDER_CATEGORIES = [
  'WATER',
  'BIRTHDAY',
  'WEDDING',
  'FESTIVAL',
  'OCCASION',
  'ALARM',
  'CUSTOM'
];

const VALID_ANIMATION_PRESETS = [
  'DEFAULT',
  'BIRTHDAY_SPARK',
  'WEDDING_HEARTS',
  'FESTIVAL_LANTERN',
  'OCCASION_STAR',
  'ALARM_PULSE',
  'REMINDER_CARD',
  'WATER_DROP'
];

const VALID_TEXT_ALIGNS = ['LEFT', 'CENTER', 'RIGHT'];
const VALID_TEXT_SIZES = ['SMALL', 'MEDIUM', 'LARGE', 'XLARGE'];

function resolveReminderCategoryFromEvent({ type, isAlarm = false } = {}) {
  const norm = typeof type === 'string' ? type.trim().toUpperCase() : '';
  if (isAlarm || norm === 'ALARM') return 'ALARM';
  if (norm === 'BIRTHDAY') return 'BIRTHDAY';
  if (norm === 'WEDDING' || norm === 'ANNIVERSARY') return 'WEDDING';
  if (norm === 'FESTIVAL') return 'FESTIVAL';
  if (norm === 'SPECIAL_OCCASION') return 'OCCASION';
  return 'CUSTOM';
}

function resolveDefaultAnimationPreset({ category = null, eventType = null, isAlarm = false } = {}) {
  const effectiveCat = (category || resolveReminderCategoryFromEvent({ type: eventType, isAlarm })).toUpperCase();
  switch (effectiveCat) {
    case 'ALARM':
      return 'ALARM_PULSE';
    case 'BIRTHDAY':
      return 'BIRTHDAY_SPARK';
    case 'WEDDING':
      return 'WEDDING_HEARTS';
    case 'FESTIVAL':
      return 'FESTIVAL_LANTERN';
    case 'OCCASION':
      return 'OCCASION_STAR';
    case 'WATER':
      return 'WATER_DROP';
    default:
      return 'REMINDER_CARD';
  }
}

function validateOptionalTextAlign(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'align must be a string');
  }
  const upper = raw.trim().toUpperCase();
  if (!VALID_TEXT_ALIGNS.includes(upper)) {
    throw new AppError(400, 'VALIDATION_ERROR', `align must be one of: ${VALID_TEXT_ALIGNS.join(', ')}`);
  }
  return upper;
}

function validateOptionalTextSize(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'textSize must be a string');
  }
  const upper = raw.trim().toUpperCase();
  if (!VALID_TEXT_SIZES.includes(upper)) {
    throw new AppError(400, 'VALIDATION_ERROR', `textSize must be one of: ${VALID_TEXT_SIZES.join(', ')}`);
  }
  return upper;
}

function validateOptionalAnimationPreset(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'animationPreset must be a string');
  }
  const upper = raw.trim().toUpperCase();
  if (!VALID_ANIMATION_PRESETS.includes(upper)) {
    throw new AppError(400, 'VALIDATION_ERROR', `animationPreset must be one of: ${VALID_ANIMATION_PRESETS.join(', ')}`);
  }
  return upper;
}

class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function validateDeviceId(raw, defaultDeviceId) {
  if (raw === undefined || raw === null || raw === '') {
    return defaultDeviceId;
  }
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(raw.trim())) {
    throw new AppError(400, 'INVALID_DEVICE_ID', 'deviceId must be 1-64 alphanumeric, underscore, or hyphen characters');
  }
  return raw.trim();
}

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

function normalizeEmotion(raw, required = true) {
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return undefined;
    throw new AppError(400, 'VALIDATION_ERROR', 'emotion is required');
  }
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'emotion must be a string');
  }
  const normalized = raw.trim().toUpperCase();
  if (!VALID_EMOTIONS.includes(normalized)) {
    throw new AppError(400, 'INVALID_EMOTION', `emotion must be one of: ${VALID_EMOTIONS.join(', ')}`);
  }
  return normalized;
}

function normalizePage(raw, required = true) {
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return undefined;
    throw new AppError(400, 'VALIDATION_ERROR', 'page is required');
  }
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'page must be a string');
  }
  const normalized = raw.trim().toUpperCase();
  if (!VALID_PAGES.includes(normalized)) {
    throw new AppError(400, 'INVALID_PAGE', `page must be one of: ${VALID_PAGES.join(', ')}`);
  }
  return normalized;
}

function validateDeviceStatusPayload(body, defaultDeviceId, { requireCoreFields = true } = {}) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);

  if (requireCoreFields) {
    if (body.emotion === undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'emotion is required');
    }
    if (typeof body.sleeping !== 'boolean') {
      throw new AppError(400, 'VALIDATION_ERROR', 'sleeping must be a boolean');
    }
    if (typeof body.wifiConnected !== 'boolean') {
      throw new AppError(400, 'VALIDATION_ERROR', 'wifiConnected must be a boolean');
    }
  }

  const status = { deviceId };

  if (body.emotion !== undefined) status.emotion = normalizeEmotion(body.emotion, true);
  if (body.page !== undefined) status.page = normalizePage(body.page, true);
  if (body.sleeping !== undefined) status.sleeping = validateOptionalBool(body.sleeping, 'sleeping');
  if (body.nightNow !== undefined) status.nightNow = validateOptionalBool(body.nightNow, 'nightNow');
  if (body.lonelyMode !== undefined) status.lonelyMode = validateOptionalBool(body.lonelyMode, 'lonelyMode');
  if (body.charging !== undefined) status.charging = validateOptionalBool(body.charging, 'charging');
  if (body.batPct !== undefined) status.batPct = validateOptionalInt(body.batPct, 'batPct', -1, 100);
  if (body.waterCount !== undefined) status.waterCount = validateOptionalInt(body.waterCount, 'waterCount', 0, 100);
  if (body.waterGoal !== undefined) status.waterGoal = validateOptionalInt(body.waterGoal, 'waterGoal', 1, 50);
  if (body.weatherOK !== undefined) status.weatherOK = validateOptionalBool(body.weatherOK, 'weatherOK');

  if (body.wxTemp !== undefined) {
    if (typeof body.wxTemp !== 'number' || !Number.isFinite(body.wxTemp)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'wxTemp must be a finite number');
    }
    status.wxTemp = body.wxTemp;
  }
  if (body.wxHumidity !== undefined) status.wxHumidity = validateOptionalInt(body.wxHumidity, 'wxHumidity', 0, 100);
  if (body.wxCode !== undefined) status.wxCode = validateOptionalInt(body.wxCode, 'wxCode', 0, 999);
  if (body.wifiConnected !== undefined) status.wifiConnected = validateOptionalBool(body.wifiConnected, 'wifiConnected');
  if (body.wifiRssi !== undefined) status.wifiRssi = validateOptionalInt(body.wifiRssi, 'wifiRssi', -127, 0);
  if (body.mpuOK !== undefined) status.mpuOK = validateOptionalBool(body.mpuOK, 'mpuOK');
  if (body.todayHasOcc !== undefined) status.todayHasOcc = validateOptionalBool(body.todayHasOcc, 'todayHasOcc');
  if (body.occasion !== undefined) status.occasion = validateOptionalString(body.occasion, 'occasion', 64);
  if (body.activeMsg !== undefined) status.activeMsg = validateOptionalString(body.activeMsg, 'activeMsg', 32);
  if (body.uptimeSec !== undefined) status.uptimeSec = validateOptionalInt(body.uptimeSec, 'uptimeSec', 0, 4294967295);
  if (body.freeHeap !== undefined) status.freeHeap = validateOptionalInt(body.freeHeap, 'freeHeap', 0, 4294967295);
  if (body.minFreeHeap !== undefined) status.minFreeHeap = validateOptionalInt(body.minFreeHeap, 'minFreeHeap', 0, 4294967295);
  if (body.lastInteractionMs !== undefined) status.lastInteractionMs = validateOptionalInt(body.lastInteractionMs, 'lastInteractionMs', 0, 4294967295);
  if (body.weatherStackMinFree !== undefined) status.weatherStackMinFree = validateOptionalInt(body.weatherStackMinFree, 'weatherStackMinFree', 0, 1048576);
  if (body.loopStackMinFree !== undefined) status.loopStackMinFree = validateOptionalInt(body.loopStackMinFree, 'loopStackMinFree', 0, 1048576);
  if (body.firmwareVersion !== undefined) status.firmwareVersion = validateOptionalString(body.firmwareVersion, 'firmwareVersion', 24);
  if (body.touchActive !== undefined) status.touchActive = validateOptionalBool(body.touchActive, 'touchActive');

  if (body.tilt !== undefined) {
    if (typeof body.tilt !== 'number' || !Number.isFinite(body.tilt) || body.tilt < -10 || body.tilt > 10) {
      throw new AppError(400, 'VALIDATION_ERROR', 'tilt must be a finite number between -10 and 10');
    }
    status.tilt = Number(body.tilt.toFixed(3));
  }

  if (body.shakeEnergy !== undefined) {
    if (typeof body.shakeEnergy !== 'number' || !Number.isFinite(body.shakeEnergy) || body.shakeEnergy < 0 || body.shakeEnergy > 100) {
      throw new AppError(400, 'VALIDATION_ERROR', 'shakeEnergy must be a finite number between 0 and 100');
    }
    status.shakeEnergy = Number(body.shakeEnergy.toFixed(3));
  }

  return status;
}

function validateCommandPayload(type, rawPayload = {}) {
  if (!isPlainObject(rawPayload)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'payload must be a JSON object');
  }

  switch (type) {
    case 'EMOTION': {
      const emotion = normalizeEmotion(rawPayload.emotion, true);
      const durationMs = validateOptionalInt(rawPayload.durationMs, 'durationMs', 100, 60000, 3000);
      const priority = validateOptionalInt(rawPayload.priority, 'priority', 1, 4, 2);
      const wakeIfSleeping = validateOptionalBool(rawPayload.wakeIfSleeping, 'wakeIfSleeping', false);
      const text = validateOptionalString(rawPayload.text, 'text', 127);
      const payload = { emotion, durationMs, priority, wakeIfSleeping };
      if (text !== undefined && text.length > 0) payload.text = text;
      return payload;
    }
    case 'CUSTOM_TEXT': {
      const text = validateOptionalString(rawPayload.text, 'text', 127);
      if (!text || text.length === 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'text is required and cannot be empty');
      }
      const title = validateOptionalString(rawPayload.title, 'title', 23, 'CHITTI');
      const durationMs = validateOptionalInt(rawPayload.durationMs, 'durationMs', 500, 60000, 6000);
      const wakeIfSleeping = validateOptionalBool(rawPayload.wakeIfSleeping, 'wakeIfSleeping', true);
      const align = validateOptionalTextAlign(rawPayload.align);
      const textSize = validateOptionalTextSize(rawPayload.textSize ?? rawPayload.fontSize);
      const payload = { title, text, durationMs, wakeIfSleeping };
      if (align) payload.align = align;
      if (textSize) payload.textSize = textSize;
      return payload;
    }
    case 'WAKE':
      return {};
    case 'SLEEP':
      return {};
    case 'LOG_WATER':
      return {
        wakeIfSleeping: validateOptionalBool(rawPayload.wakeIfSleeping, 'wakeIfSleeping', true)
      };
    case 'PAGE': {
      const page = normalizePage(rawPayload.page, true);
      const durationMs = validateOptionalInt(rawPayload.durationMs, 'durationMs', 500, 60000, 8000);
      const wakeIfSleeping = validateOptionalBool(rawPayload.wakeIfSleeping, 'wakeIfSleeping', true);
      const payload = { page, durationMs, wakeIfSleeping };
      if (page === 'CUSTOM_TEXT') {
        const text = validateOptionalString(rawPayload.text, 'text', 127);
        if (!text) {
          throw new AppError(400, 'VALIDATION_ERROR', 'text is required when page is CUSTOM_TEXT');
        }
        payload.title = validateOptionalString(rawPayload.title, 'title', 23, 'CHITTI');
        payload.text = text;
        const align = validateOptionalTextAlign(rawPayload.align);
        const textSize = validateOptionalTextSize(rawPayload.textSize ?? rawPayload.fontSize);
        if (align) payload.align = align;
        if (textSize) payload.textSize = textSize;
      }
      return payload;
    }
    case 'WEATHER_REFRESH':
      return {};
    default:
      throw new AppError(400, 'INVALID_COMMAND_TYPE', `type must be one of: ${VALID_COMMAND_TYPES.join(', ')}`);
  }
}

function validateCreateCommandRequest(body, defaultDeviceId, forcedType = null) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);

  let type = forcedType;
  if (!type) {
    if (typeof body.type !== 'string' || !body.type.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'type is required');
    }
    type = body.type.trim().toUpperCase();
  }
  if (!VALID_COMMAND_TYPES.includes(type)) {
    throw new AppError(400, 'INVALID_COMMAND_TYPE', `type must be one of: ${VALID_COMMAND_TYPES.join(', ')}`);
  }

  // Allow either nested { payload: {...} } or flat fields on dedicated command routes
  const rawPayload = isPlainObject(body.payload)
    ? body.payload
    : Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'deviceId' && k !== 'type'));

  const payload = validateCommandPayload(type, rawPayload);
  return { deviceId, type, payload };
}

function validateAckIds(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'acknowledgedIds must be an array of command IDs');
  }
  if (raw.length > 100) {
    throw new AppError(400, 'VALIDATION_ERROR', 'acknowledgedIds cannot contain more than 100 items');
  }
  return raw.map((id, idx) => {
    if (typeof id !== 'string' || id.trim().length === 0 || id.trim().length > 128) {
      throw new AppError(400, 'VALIDATION_ERROR', `acknowledgedIds[${idx}] must be a non-empty string`);
    }
    return id.trim();
  });
}

function validateDateString(raw, field, required = true) {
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
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new AppError(400, 'INVALID_DATE', `${field} is not a valid calendar date`);
  }
  return str;
}

function validateTimeString(raw, field, defaultValue = '09:00') {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw !== 'string' || !/^\d{2}:\d{2}$/.test(raw.trim())) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must match HH:mm (24-hour)`);
  }
  const str = raw.trim();
  const [h, m] = str.split(':').map((n) => Number.parseInt(n, 10));
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} has out-of-range hours or minutes`);
  }
  return str;
}

function validateTimezone(raw, defaultTimezone = 'Asia/Kolkata') {
  if (raw === undefined || raw === null || raw === '') return defaultTimezone;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'timezone must be an IANA timezone string');
  }
  const tz = raw.trim();
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    throw new AppError(400, 'INVALID_TIMEZONE', `Unsupported timezone: ${tz}`);
  }
}

function validateEventInput(body, defaultDeviceId, { partial = false } = {}) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);
  const out = { deviceId };

  if (!partial || body.title !== undefined) {
    const title = validateOptionalString(body.title, 'title', 80);
    if (!title) throw new AppError(400, 'VALIDATION_ERROR', 'title is required');
    out.title = title;
  }

  if (!partial || body.type !== undefined) {
    const rawType = typeof body.type === 'string' ? body.type.trim().toUpperCase() : '';
    if (!VALID_EVENT_TYPES.includes(rawType)) {
      throw new AppError(400, 'INVALID_EVENT_TYPE', `type must be one of: ${VALID_EVENT_TYPES.join(', ')}`);
    }
    out.type = rawType;
  }

  if (!partial || body.date !== undefined) {
    out.date = validateDateString(body.date, 'date', true);
  }

  if (!partial || body.time !== undefined) {
    out.time = validateTimeString(body.time, 'time', '09:00');
  }

  if (!partial || body.description !== undefined) {
    out.description = validateOptionalString(body.description, 'description', 300, '') || '';
  }

  if (!partial || body.personName !== undefined) {
    out.personName = validateOptionalString(body.personName, 'personName', 60, '') || '';
  }

  if (!partial || body.repeat !== undefined) {
    const rawRepeat = body.repeat !== undefined ? String(body.repeat).trim().toUpperCase() : 'NONE';
    if (!VALID_EVENT_REPEATS.includes(rawRepeat)) {
      throw new AppError(400, 'VALIDATION_ERROR', `repeat must be one of: ${VALID_EVENT_REPEATS.join(', ')}`);
    }
    out.repeat = rawRepeat;
  }

  if (!partial || body.reminderEnabled !== undefined) {
    out.reminderEnabled = validateOptionalBool(body.reminderEnabled, 'reminderEnabled', false);
  }

  if (!partial || body.reminderMinutesBefore !== undefined) {
    out.reminderMinutesBefore = validateOptionalInt(body.reminderMinutesBefore, 'reminderMinutesBefore', 0, 10080, 0);
  }

  if (!partial || body.isAlarm !== undefined) {
    out.isAlarm = validateOptionalBool(body.isAlarm, 'isAlarm', out.type === 'ALARM');
  } else if (out.type === 'ALARM') {
    out.isAlarm = true;
  }

  if (body.animationPreset !== undefined) {
    const preset = validateOptionalAnimationPreset(body.animationPreset);
    if (preset) out.animationPreset = preset;
  } else if (!partial) {
    out.animationPreset = resolveDefaultAnimationPreset({ eventType: out.type, isAlarm: Boolean(out.isAlarm) });
  }

  return out;
}

function validateReminderInput(body, defaultDeviceId, defaultTimezone = 'Asia/Kolkata', { partial = false } = {}) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);
  const out = { deviceId };

  if (!partial || body.title !== undefined) {
    const title = validateOptionalString(body.title, 'title', 80);
    if (!title) throw new AppError(400, 'VALIDATION_ERROR', 'title is required');
    out.title = title;
  }

  if (!partial || body.message !== undefined) {
    const message = validateOptionalString(body.message, 'message', 127);
    if (!message) throw new AppError(400, 'VALIDATION_ERROR', 'message is required');
    out.message = message;
  }

  if (!partial || body.type !== undefined) {
    const rawType = typeof body.type === 'string' ? body.type.trim().toUpperCase() : '';
    if (!VALID_REMINDER_TYPES.includes(rawType)) {
      throw new AppError(400, 'INVALID_REMINDER_TYPE', `type must be one of: ${VALID_REMINDER_TYPES.join(', ')}`);
    }
    out.type = rawType;
  }

  if (!partial || body.startDate !== undefined) {
    out.startDate = validateDateString(body.startDate, 'startDate', true);
  }

  if (!partial || body.startTime !== undefined) {
    out.startTime = validateTimeString(body.startTime, 'startTime', '09:00');
  }

  if (!partial || body.endDate !== undefined) {
    out.endDate = validateDateString(body.endDate, 'endDate', false);
  }

  if (out.startDate && out.endDate && out.endDate < out.startDate) {
    throw new AppError(400, 'VALIDATION_ERROR', 'endDate cannot be earlier than startDate');
  }

  if (!partial || body.repeatIntervalHours !== undefined) {
    out.repeatIntervalHours = validateOptionalInt(body.repeatIntervalHours, 'repeatIntervalHours', 1, 168, 1);
  }

  if (!partial || body.repeatDaysOfWeek !== undefined) {
    if (body.repeatDaysOfWeek === undefined || body.repeatDaysOfWeek === null) {
      if (!partial) out.repeatDaysOfWeek = [];
    } else {
      if (!Array.isArray(body.repeatDaysOfWeek)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'repeatDaysOfWeek must be an array of integers (0-6)');
      }
      const cleaned = [...new Set(body.repeatDaysOfWeek)].map((d) => {
        if (!Number.isInteger(d) || d < 0 || d > 6) {
          throw new AppError(400, 'VALIDATION_ERROR', 'repeatDaysOfWeek entries must be 0 (Sun) through 6 (Sat)');
        }
        return d;
      });
      out.repeatDaysOfWeek = cleaned;
    }
  }

  if (!partial || body.enabled !== undefined) {
    out.enabled = validateOptionalBool(body.enabled, 'enabled', true);
  }

  if (!partial || body.timezone !== undefined) {
    out.timezone = validateTimezone(body.timezone, defaultTimezone);
  }

  if (body.priority !== undefined) {
    out.priority = validateOptionalInt(body.priority, 'priority', 1, 4, 2);
  }

  if (body.persistentUntilTouch !== undefined) {
    out.persistentUntilTouch = validateOptionalBool(body.persistentUntilTouch, 'persistentUntilTouch', true);
  }

  if (body.reminderCategory !== undefined) {
    const cat = typeof body.reminderCategory === 'string' ? body.reminderCategory.trim().toUpperCase() : '';
    if (!VALID_REMINDER_CATEGORIES.includes(cat)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `reminderCategory must be one of: ${VALID_REMINDER_CATEGORIES.join(', ')}`
      );
    }
    out.reminderCategory = cat;
  }

  if (body.isAlarm !== undefined) {
    out.isAlarm = validateOptionalBool(body.isAlarm, 'isAlarm', out.reminderCategory === 'ALARM');
  } else if (out.reminderCategory === 'ALARM') {
    out.isAlarm = true;
  }

  if (body.animationPreset !== undefined) {
    const preset = validateOptionalAnimationPreset(body.animationPreset);
    if (preset) out.animationPreset = preset;
  } else if (!partial && (out.reminderCategory || out.isAlarm)) {
    out.animationPreset = resolveDefaultAnimationPreset({
      category: out.reminderCategory,
      isAlarm: Boolean(out.isAlarm)
    });
  }

  if (body.dedupeKey !== undefined && body.dedupeKey !== null) {
    out.dedupeKey = validateOptionalString(body.dedupeKey, 'dedupeKey', 160);
  }

  if (body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === '') {
      out.expiresAt = null;
    } else if (typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))) {
      out.expiresAt = new Date(Date.parse(body.expiresAt)).toISOString();
    } else {
      throw new AppError(400, 'VALIDATION_ERROR', 'expiresAt must be a valid ISO-8601 timestamp or null');
    }
  }

  return out;
}

function validateAiSessionId(raw) {
  if (raw === undefined || raw === null || raw === '') return 'default';
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'sessionId must be a string');
  }
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trimmed)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'sessionId must be 1-64 alphanumeric, underscore, or hyphen characters');
  }
  return trimmed;
}

const VALID_AI_LANGUAGES = ['en-US', 'en-IN', 'ta-IN', 'hi-IN'];

const VALID_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/opus'
];

function validateAiChatRequest(body, defaultDeviceId) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  if (typeof body.message !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'message is required and must be a string');
  }
  const message = body.message.replace(/\r\n/g, '\n').trim();
  if (!message) {
    throw new AppError(400, 'VALIDATION_ERROR', 'message cannot be empty');
  }
  if (message.length > 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'message must not exceed 1000 characters');
  }

  const hasExecuteActions = body.executeActions !== undefined;
  const executeActions = validateOptionalBool(body.executeActions, 'executeActions', false);
  const rawPrefLang = typeof body.preferredLanguage === 'string' ? body.preferredLanguage.trim().toUpperCase() : '';
  const preferredLanguage = ['ENGLISH', 'TAMIL', 'TANGLISH', 'MIXED'].includes(rawPrefLang) ? rawPrefLang : null;
  const pendingIntentId = body.pendingIntentId !== undefined && body.pendingIntentId !== null
    ? validateOptionalString(body.pendingIntentId, 'pendingIntentId', 100)
    : null;

  return {
    deviceId: validateDeviceId(body.deviceId, defaultDeviceId),
    sessionId: validateAiSessionId(body.sessionId),
    message,
    dispatchEmotion: validateOptionalBool(body.dispatchEmotion, 'dispatchEmotion', false),
    executeActions,
    hasExecuteActions,
    preferredLanguage,
    pendingIntentId
  };
}

function normalizeAudioMimeType(raw) {
  if (typeof raw !== 'string') return 'audio/webm';
  const base = raw.split(';')[0].trim().toLowerCase();
  if (!VALID_AUDIO_MIME_TYPES.includes(base)) {
    throw new AppError(
      400,
      'INVALID_AUDIO_FORMAT',
      `mimeType must be one of: ${VALID_AUDIO_MIME_TYPES.join(', ')}`
    );
  }
  return base;
}

function validateAiTranscribeRequest(body) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  if (typeof body.audioBase64 !== 'string' || !body.audioBase64.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'audioBase64 is required and must be a non-empty base64 string');
  }
  const cleanedB64 = body.audioBase64.trim().replace(/^data:[^;]+;base64,/, '');
  if (cleanedB64.length > 1400000) {
    throw new AppError(413, 'AUDIO_TOO_LARGE', 'Audio recording exceeds the maximum size (~1 MB / ~45s)');
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanedB64)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'audioBase64 must be valid base64 data');
  }

  const mimeType = normalizeAudioMimeType(body.mimeType || 'audio/webm');
  const rawLang = typeof body.language === 'string' ? body.language.trim() : 'en-US';
  const language = VALID_AI_LANGUAGES.includes(rawLang) ? rawLang : 'en-US';

  return {
    audioBase64: cleanedB64,
    mimeType,
    language
  };
}

function validateProactiveSettingsPatch(body, defaultDeviceId, defaultTimezone = 'Asia/Kolkata') {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);
  const patch = {};

  if (body.enabled !== undefined) patch.enabled = validateOptionalBool(body.enabled, 'enabled');
  if (body.paused !== undefined) patch.paused = validateOptionalBool(body.paused, 'paused');
  if (body.greetingsEnabled !== undefined) {
    patch.greetingsEnabled = validateOptionalBool(body.greetingsEnabled, 'greetingsEnabled');
  }
  if (body.contextCheckInsEnabled !== undefined) {
    patch.contextCheckInsEnabled = validateOptionalBool(body.contextCheckInsEnabled, 'contextCheckInsEnabled');
  }
  if (body.inactivityCheckInsEnabled !== undefined) {
    patch.inactivityCheckInsEnabled = validateOptionalBool(body.inactivityCheckInsEnabled, 'inactivityCheckInsEnabled');
  }
  if (body.webNotificationsEnabled !== undefined) {
    patch.webNotificationsEnabled = validateOptionalBool(body.webNotificationsEnabled, 'webNotificationsEnabled');
  }
  if (body.inactivityMinutes !== undefined) {
    patch.inactivityMinutes = validateOptionalInt(body.inactivityMinutes, 'inactivityMinutes', 5, 240);
  }
  if (body.minIntervalMinutes !== undefined) {
    patch.minIntervalMinutes = validateOptionalInt(body.minIntervalMinutes, 'minIntervalMinutes', 5, 480);
  }
  if (body.maxPerDay !== undefined) {
    patch.maxPerDay = validateOptionalInt(body.maxPerDay, 'maxPerDay', 1, 20);
  }
  if (body.timezone !== undefined) {
    patch.timezone = validateTimezone(body.timezone, defaultTimezone);
  }
  if (body.language !== undefined) {
    if (typeof body.language !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'language must be a string');
    }
    const lang = body.language.trim().toUpperCase();
    if (!['AUTO', 'ENGLISH', 'TANGLISH', 'TAMIL'].includes(lang)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'language must be AUTO, ENGLISH, TANGLISH, or TAMIL');
    }
    patch.language = lang;
  }
  if (body.quietHours !== undefined) {
    if (!isPlainObject(body.quietHours)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'quietHours must be an object');
    }
    const qh = {};
    if (body.quietHours.enabled !== undefined) {
      qh.enabled = validateOptionalBool(body.quietHours.enabled, 'quietHours.enabled');
    }
    if (body.quietHours.startHour !== undefined) {
      qh.startHour = validateOptionalInt(body.quietHours.startHour, 'quietHours.startHour', 0, 23);
    }
    if (body.quietHours.endHour !== undefined) {
      qh.endHour = validateOptionalInt(body.quietHours.endHour, 'quietHours.endHour', 0, 23);
    }
    patch.quietHours = qh;
  }

  return { deviceId, patch };
}

function validateProactiveCheckRequest(body, defaultDeviceId) {
  if (body !== undefined && !isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const src = body || {};
  const deviceId = validateDeviceId(src.deviceId, defaultDeviceId);
  const clientActive = validateOptionalBool(src.clientActive, 'clientActive', true);
  const rawLang = typeof src.language === 'string' ? src.language.trim().toUpperCase() : null;
  const preferredLanguage = ['ENGLISH', 'TAMIL', 'TANGLISH', 'MIXED'].includes(rawLang) ? rawLang : null;
  return { deviceId, clientActive, preferredLanguage };
}

function validateDashboardSettingsPatch(body, defaultDeviceId) {
  if (!isPlainObject(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const deviceId = validateDeviceId(body.deviceId, defaultDeviceId);
  const patch = {};

  if (body.moodSyncEnabled !== undefined) {
    patch.moodSyncEnabled = validateOptionalBool(body.moodSyncEnabled, 'moodSyncEnabled');
  }
  if (body.displayTextAlign !== undefined) {
    const align = validateOptionalTextAlign(body.displayTextAlign);
    if (align) patch.displayTextAlign = align;
  }
  if (body.displayTextSize !== undefined) {
    const size = validateOptionalTextSize(body.displayTextSize);
    if (size) patch.displayTextSize = size;
  }

  return { deviceId, patch };
}

module.exports = {
  VALID_EMOTIONS,
  VALID_PAGES,
  VALID_COMMAND_TYPES,
  VALID_EVENT_TYPES,
  VALID_EVENT_REPEATS,
  VALID_REMINDER_TYPES,
  VALID_REMINDER_CATEGORIES,
  VALID_ANIMATION_PRESETS,
  VALID_TEXT_ALIGNS,
  VALID_TEXT_SIZES,
  VALID_AI_LANGUAGES,
  VALID_AUDIO_MIME_TYPES,
  AppError,
  isPlainObject,
  validateOptionalString,
  validateDeviceId,
  validateDeviceStatusPayload,
  validateCreateCommandRequest,
  validateAckIds,
  validateEventInput,
  validateReminderInput,
  validateAiSessionId,
  validateAiChatRequest,
  validateAiTranscribeRequest,
  validateProactiveSettingsPatch,
  validateProactiveCheckRequest,
  validateDashboardSettingsPatch,
  resolveReminderCategoryFromEvent,
  resolveDefaultAnimationPreset
};
